import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { kanbanChecklistResponse } from '../src/server/kanban-checklist';
import { createProject,createTask,saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

async function account(){
  const actor=required(await createAccount({role:'admin',name:'Muster Checkliste',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const write=await createToken(actor,{label:'Checkliste schreiben',scope:'write'});
  const read=await createToken(actor,{label:'Checkliste lesen',scope:'read'});
  return {actor,write:write.token,read:read.token};
}

async function fixture() {
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const source=await createProject({name:'Vorheriger Auftrag',contact_id:contact.id});
  const target=await createProject({name:'Büroinstallation',contact_id:contact.id});
  const first=await createTask({project_id:source.id,name:'Zugang abstimmen',status:'done',due:'2028-05-17',description:'Alte Notiz'});
  const second=await createTask({project_id:source.id,name:'Zugang abstimmen',status:'review'});
  const last=await createTask({project_id:source.id,name:'Abnahme vereinbaren',status:'done'});
  const existing=await createTask({project_id:target.id,name:'Vorhandener Schritt'});
  return {source,target,existing,first,second,last};
}

function send(project:string,input:object,token?:string,key?:string,expectedAccount?:string) {
  const origin=process.env.DESK_ORIGIN || 'http://desk.local';
  const headers=new Headers({Origin:origin,'Content-Type':'application/json'});
  if(token) headers.set('Authorization',`Bearer ${token}`);
  if(key) headers.set('Idempotency-Key',key);
  if(expectedAccount) headers.set('Desk-Expected-Account',expectedAccount);
  return handle(new Request(`${origin}/api/v1/projects/${project}/kanban/checklist`,{
    method:'POST',headers,body:JSON.stringify(input),
  }));
}

function targetTasks(project:string) {
  return rows<{id:string;name:string;status:string;assignee_id:string|null;due:string|null;description:string;position:number}>(
    db,`SELECT t.id,t.name,t.status,t.assignee_id,t.due,t.description,p.position
        FROM tasks t JOIN kanban_positions p ON p.task_id=t.id WHERE t.project_id=$1 ORDER BY p.position`,[project],
  );
}

test('Kanban-Checkliste kopiert nur ausgewählte Titel und bestätigt dieselben IDs nach Änderungen an der Quelle',async()=>{
  const {source,target,existing,first,second,last}=await fixture();
  const owner=await account();
  const input={source_project_id:source.id,cards:[
    {id:second.id,name:'Zugang abstimmen'},{id:first.id,name:'Zugang abstimmen'},{id:last.id,name:'Abnahme vereinbaren'},
  ]};
  const key=crypto.randomUUID();
  const [initial,concurrent]=await Promise.all([
    send(target.id,input,owner.write,key,owner.actor.id),
    send(target.id,input,owner.write,key,owner.actor.id),
  ]);
  expect(initial.status).toBe(201);
  expect(concurrent.status).toBe(201);
  const saved=kanbanChecklistResponse.parse(await initial.json());
  expect(await concurrent.json()).toEqual(saved);
  expect(saved.tasks.map(task=>[task.name,task.kanban_position])).toEqual([
    ['Zugang abstimmen',2],['Zugang abstimmen',3],['Abnahme vereinbaren',4],
  ]);
  const targetRows=await targetTasks(target.id);
  expect(targetRows[0].id).toBe(existing.id);
  expect(targetRows.slice(1)).toEqual(saved.tasks.map(task=>({
    id:task.id,name:task.name,position:task.kanban_position,status:'todo',assignee_id:null,due:null,description:'',
  })));
  expect((await targetTasks(source.id)).map(task=>task.id).sort()).toEqual([first.id,second.id,last.id].sort());

  await saveCore('tasks',{name:'Geänderter Titel'},first.id);
  await db.unsafe('DELETE FROM tasks WHERE id=$1',[last.id]);
  const replay=await send(target.id,input,owner.write,key,owner.actor.id);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(saved);
  expect(await targetTasks(target.id)).toEqual(targetRows);
  expect((await send(target.id,{...input,cards:input.cards.slice(0,1)},owner.write,key,owner.actor.id)).status).toBe(409);
});

test('Kanban-Checkliste schreibt bei veralteter Vorschau oder ungültigen Quellkarten nichts',async()=>{
  const {source,target,existing,first,second}=await fixture();
  const owner=await account();
  const valid={id:first.id,name:'Zugang abstimmen'};
  const key=crypto.randomUUID();
  const stale=await send(target.id,{source_project_id:source.id,cards:[
    valid,{id:second.id,name:'Ein früherer Titel'},
  ]},owner.write,key);
  expect(stale.status).toBe(409);
  expect((await stale.json()).code).toBe('kanban_checklist_source_changed');
  for(const [input,status] of [
    [{source_project_id:source.id,cards:[valid,{id:existing.id,name:'Vorhandener Schritt'}]},409],
    [{source_project_id:source.id,cards:[valid,{...valid,id:valid.id.toUpperCase()}]},400],
    [{source_project_id:target.id,cards:[{id:existing.id,name:'Vorhandener Schritt'}]},400],
    [{source_project_id:source.id,cards:[]},400],
  ] as const) {
    expect((await send(target.id,input,owner.write)).status).toBe(status);
  }
  expect((await targetTasks(target.id)).map(task=>task.id)).toEqual([existing.id]);
  expect((await send(target.id,{source_project_id:source.id,cards:[valid]},owner.write,key)).status).toBe(201);
});

test('Kanban-Checkliste lehnt fehlenden Schreibzugriff und ein gewechseltes Konto ab',async()=>{
  const {source,target,existing,first}=await fixture();
  const owner=await account();
  const other=await account();
  const input={source_project_id:source.id,cards:[{id:first.id,name:'Zugang abstimmen'}]};
  expect((await send(target.id,input)).status).toBe(401);
  expect((await send(target.id,input,owner.read)).status).toBe(403);
  expect((await send(target.id,input,other.write,crypto.randomUUID(),owner.actor.id)).status).toBe(403);
  expect((await targetTasks(target.id)).map(task=>task.id)).toEqual([existing.id]);
});
