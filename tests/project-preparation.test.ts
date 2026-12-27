import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { recordCalculationChanges } from '../src/server/calculation-line-history';
import { projectResponse } from '../src/server/contracts';
import { createProject,createTask,saveCore } from '../src/server/core';
import { db,first,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

async function account(){
  const actor=required(await createAccount({role:'admin',name:'Muster Projektvorbereitung',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const {token}=await createToken(actor,{label:'Projektvorbereitung schreiben',scope:'write'});
  return {actor,token};
}

function request(path:string,token:string,input?:object,key?:string,expectedAccount?:string) {
  const origin=process.env.DESK_ORIGIN || 'http://desk.local';
  const headers=new Headers({Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'});
  if(key) headers.set('Idempotency-Key',key);
  if(expectedAccount) headers.set('Desk-Expected-Account',expectedAccount);
  return handle(new Request(`${origin}/api/v1/${path}`,{
    headers,...(input && {method:'POST',body:JSON.stringify(input)}),
  }));
}

async function fixture() {
  const owner=await account();
  const sourceContact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const contact=await saveCore('contacts',{name:'Muster Folgeauftrag'});
  const source=await createProject({name:'Büroinstallation Westflügel',contact_id:sourceContact.id,
    due:'2028-05-01',notes:'Alte Notiz',offer_ref:'MUSTER-ANGEBOT',invoice_ref:'MUSTER-RECHNUNG',
    external_link:'https://example.test/auftrag',communication_note:'Alte Kommunikation'});
  const first=await createTask({project_id:source.id,name:'Zugang abstimmen',description:'Alte Beschreibung',
    due:'2028-05-01',status:'done',assignee_id:owner.actor.id});
  const second=await createTask({project_id:source.id,name:'Abnahme planen',status:'doing'});
  await createTask({project_id:source.id,name:'Einmaliger Quellschritt'});
  const material={kind:'buy',name:'Montagematerial',quantity:3,unit_cents:725} as const;
  const installation={kind:'sell',name:'Installation',quantity:4,unit_cents:17995} as const;
  const buy=await saveCore('lines',{project_id:source.id,...material});
  const sell=await saveCore('lines',{project_id:source.id,...installation});
  await saveCore('lines',{project_id:source.id,kind:'sell',name:'Einweisung',quantity:1,unit_cents:9930});
  const preparation={
    source_project_id:source.id,cards:[{id:second.id,name:'Abnahme planen'},{id:first.id,name:'Zugang abstimmen'}],
    lines:[{id:buy.id,...material},{id:sell.id,...installation}],
  };
  const input={name:'Büroinstallation Ostflügel',contact_id:contact.id,notes:'Neu bestätigt',preparation};
  return {owner,source,sourceContact,contact,first,second,buy,sell,preparation,input};
}

async function created(response:Response) {
  expect(response.status,await response.clone().text()).toBe(201);
  return projectResponse.parse(await response.json());
}

function tasks(projectId:string) {
  return rows<{id:string;name:string;status:string;assignee_id:string|null;due:string|null;description:string;position:number}>(
    db,`SELECT t.id,t.name,t.status,t.assignee_id,t.due,t.description,p.position
        FROM tasks t JOIN kanban_positions p ON p.task_id=t.id WHERE t.project_id=$1
        ORDER BY p.position,t.id`,[projectId],
  );
}

function lines(projectId:string) {
  return rows<{id:string;kind:string;name:string;quantity:number;unit_cents:number}>(
    db,'SELECT id,kind,name,quantity,unit_cents FROM lines WHERE project_id=$1 ORDER BY kind,name,id',[projectId],
  );
}

function projectsFor(contactId:string) {
  return rows<{id:string}>(db,'SELECT id FROM projects WHERE contact_id=$1 ORDER BY id',[contactId]);
}

test('Projektvorbereitung speichert die bestätigte Auswahl zusammen und erkennt Wiederholungen',async()=>{
  const {owner,source,sourceContact,contact,buy,sell,first,preparation,input}=await fixture();
  const key=crypto.randomUUID();
  await db.unsafe(`UPDATE projects SET stage='complete',cost_center=$2,haben_offer_id=$3,
    zammad_ticket_id=42001,zammad_ticket_origin=$4,zammad_ticket_revision=$5 WHERE id=$1`,
    [source.id,'MUSTER-'+crypto.randomUUID(),crypto.randomUUID(),'https://'+crypto.randomUUID()+'.example.test',crypto.randomUUID()]);
  await db.unsafe(`INSERT INTO costs(project_id,source,reference,name,cents)
    VALUES ($1,'manual',$2,'Alter Beleg',3300)`,[source.id,crypto.randomUUID()]);
  await db.unsafe(`INSERT INTO reservations(project_id,user_id,quantity,starts_at,ends_at)
    VALUES ($1,$2,1,'2028-05-01T10:00:00Z','2028-05-01T12:00:00Z')`,[source.id,owner.actor.id]);
  await db.unsafe(`INSERT INTO project_history(project_id,actor_id,kind,source,previous_status,status)
    VALUES ($1,$2,'stage','desk','running','complete')`,[source.id,owner.actor.id]);
  const sourceTasks=await tasks(source.id);
  const sourceLines=await lines(source.id);
  const sourceData=await rows(db,'SELECT * FROM projects WHERE id=$1',[source.id]);

  const [saved,concurrent]=await Promise.all([
    request('projects',owner.token,input,key,owner.actor.id).then(created),
    request('projects',owner.token,input,key,owner.actor.id).then(created),
  ]);
  expect(concurrent).toEqual(saved);
  expect(saved).toMatchObject({
    name:input.name,stage:'inquiry',contact_id:contact.id,notes:input.notes,due:null,cost_center:'',
    external_link:'',communication_note:'',offer_ref:'',invoice_ref:'',haben_offer_id:null,haben_offer:null,
    zammad_ticket_id:null,zammad_ticket_origin:null,zammad_ticket_revision:null,
  });
  expect(await projectsFor(contact.id)).toEqual([{id:saved.id}]);
  expect(await projectsFor(sourceContact.id)).toEqual([{id:source.id}]);
  expect(await tasks(source.id)).toEqual(sourceTasks);
  expect(await lines(source.id)).toEqual(sourceLines);
  expect(await rows(db,'SELECT * FROM projects WHERE id=$1',[source.id])).toEqual(sourceData);
  expect(await rows(db,'SELECT id FROM costs WHERE project_id=$1',[saved.id])).toEqual([]);
  expect(await rows(db,'SELECT id FROM reservations WHERE project_id=$1',[saved.id])).toEqual([]);

  const expectedTasks=preparation.cards.map((card,index)=>({
    id:expect.any(String),name:card.name,status:'todo',assignee_id:null,due:null,description:'',position:index+1,
  }));
  const copiedTasks=await tasks(saved.id);
  const copiedLines=await lines(saved.id);
  expect(copiedTasks).toEqual(expectedTasks);
  expect(copiedTasks.every(task=>!sourceTasks.some(original=>original.id===task.id))).toBe(true);
  expect(copiedLines).toEqual(preparation.lines.map(line=>({...line,id:expect.any(String)})));
  expect(copiedLines.map(line=>line.id)).not.toContain(buy.id);
  expect(copiedLines.map(line=>line.id)).not.toContain(sell.id);
  const activity=await request(`projects/${saved.id}/activity`,owner.token);
  expect(activity.status).toBe(200);
  const history=await activity.json();
  expect(history).toHaveLength(2);
  for(const {id,...current} of copiedLines) {
    expect(history).toContainEqual(expect.objectContaining({kind:'calculation',status:'copied',actor_id:owner.actor.id,
      calculation_change:{line_id:id,before:null,after:current}}));
  }

  await saveCore('tasks',{name:'Geänderter Quelltitel'},first.id);
  await db.unsafe('DELETE FROM lines WHERE id=$1',[sell.id]);
  const replays=await Promise.all([
    request('projects',owner.token,input,key,owner.actor.id).then(created),
    request('projects',owner.token,input,key,owner.actor.id).then(created),
  ]);
  expect(replays).toEqual([saved,saved]);
  const conflict=await request('projects',owner.token,{...input,preparation:{...preparation,cards:[]}},key,owner.actor.id);
  expect(conflict.status).toBe(409);
  expect(await projectsFor(contact.id)).toEqual([{id:saved.id}]);
  expect(await tasks(saved.id)).toEqual(copiedTasks);
  expect(await lines(saved.id)).toEqual(copiedLines);
  expect(await (await request(`projects/${saved.id}/activity`,owner.token)).json()).toEqual(history);
});

for(const change of ['Aufgabe','Kalkulationsposition'] as const) {
  test(`Eine geänderte ${change} lässt kein vorbereitetes Projekt zurück`,async()=>{
    const {owner,contact,first,sell,preparation,input}=await fixture();
    const key=crypto.randomUUID();
    const cards=preparation.cards.map(card=>card.id===first.id?{...card,name:'Neuer Quelltitel'}:card);
    const linesForRetry=preparation.lines.filter(line=>line.id!==sell.id);
    if(change==='Aufgabe') await saveCore('tasks',{name:'Neuer Quelltitel'},first.id);
    else await db.unsafe('DELETE FROM lines WHERE id=$1',[sell.id]);
    const conflict=await request('projects',owner.token,input,key);
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe(change==='Aufgabe'
      ? 'kanban_checklist_source_changed' : 'calculation_copy_source_changed');
    expect(await projectsFor(contact.id)).toEqual([]);

    const refreshed={...preparation,...(change==='Aufgabe'?{cards}:{lines:linesForRetry})};
    const saved=await request('projects',owner.token,{...input,preparation:refreshed},key).then(created);
    expect(await projectsFor(contact.id)).toEqual([{id:saved.id}]);
    expect(await tasks(saved.id)).toHaveLength(refreshed.cards.length);
    expect(await lines(saved.id)).toHaveLength(refreshed.lines.length);
  });
}

test('Ein Fehler beim Schreiben des Kalkulationsverlaufs rollt auch Projekt und Karten zurück',async()=>{
  const {createProjectWithPreparation}=await import('../src/server/project-preparation');
  const {owner,contact,input}=await fixture();
  await expect(createProjectWithPreparation(input,crypto.randomUUID()))
    .rejects.toThrow('calculation_line_history_actor_id_fkey');
  expect(await projectsFor(contact.id)).toEqual([]);
  const saved=await request('projects',owner.token,input).then(created);
  expect(await projectsFor(contact.id)).toEqual([{id:saved.id}]);
  expect(await tasks(saved.id)).toHaveLength(input.preparation.cards.length);
  expect(await lines(saved.id)).toHaveLength(input.preparation.lines.length);
});

test('Projektvorbereitung und gleichzeitige Kalkulationsbearbeitung enden mit Quellkonflikt statt Deadlock',async()=>{
  const {owner,source,contact,preparation,input}=await fixture();
  const {id:line_id,...previous_state}=preparation.lines[0];
  const current_state={...previous_state,unit_cents:previous_state.unit_cents+100};
  const locked=Promise.withResolvers<number>();
  const finishEdit=Promise.withResolvers<void>();
  const edit=db.begin(async transaction=>{
    await transaction.unsafe("SET LOCAL lock_timeout='3s'");
    const {pid}=required(await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid'));
    // Dieselbe Sperre und dieselbe Verlaufsbuchung wie beim Ändern der Kalkulationsposition.
    await transaction.unsafe('SELECT id FROM lines WHERE id=$1 FOR UPDATE',[line_id]);
    await transaction.unsafe('UPDATE lines SET unit_cents=$2 WHERE id=$1',[line_id,current_state.unit_cents]);
    locked.resolve(pid);
    await finishEdit.promise;
    await recordCalculationChanges(transaction,source.id,owner.actor.id,'updated',[{line_id,previous_state,current_state}]);
  });
  void edit.catch(error=>locked.reject(error));
  const pid=await locked.promise;
  const prepared=request('projects',owner.token,input,crypto.randomUUID());
  try {
    let waiting=false;
    const deadline=Date.now()+2500;
    while(!waiting && Date.now()<deadline) {
      waiting=Boolean(await first(db,`
        SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'
        AND $1::integer=ANY(pg_blocking_pids(pid)) AND query LIKE '%FROM lines WHERE project_id=%'
      `,[pid]));
      if(!waiting) await Bun.sleep(20);
    }
    expect(waiting).toBe(true);
  } finally {
    finishEdit.resolve();
    await Promise.allSettled([edit,prepared]);
  }
  await edit;
  const conflict=await prepared;
  expect(conflict.status,await conflict.clone().text()).toBe(409);
  expect(await conflict.json()).toMatchObject({code:'calculation_copy_source_changed'});
  expect(await projectsFor(contact.id)).toEqual([]);
  expect(await lines(source.id)).toContainEqual({id:line_id,...current_state});
});

test('Projektvorbereitung erlaubt Teilauswahlen und weist ungültige Vorgänge ab',async()=>{
  const {owner,contact,sourceContact,preparation,input}=await fixture();
  const other=await account();
  const key=crypto.randomUUID();
  const emptySource=await createProject({name:'Leeres Quellprojekt',contact_id:sourceContact.id});
  expect((await request('projects',other.token,input,key,owner.actor.id)).status).toBe(403);
  expect((await request('projects',owner.token,{...input,preparation:{...preparation,source_project_id:crypto.randomUUID()}},key)).status).toBe(404);
  for(const invalid of [
    {source_project_id:emptySource.id,cards:[],lines:[]},
    {...preparation,cards:[preparation.cards[0],{...preparation.cards[0],id:preparation.cards[0].id.toUpperCase()}]},
  ]) {
    expect((await request('projects',owner.token,{...input,preparation:invalid},key)).status).toBe(400);
  }
  expect(await projectsFor(contact.id)).toEqual([]);

  const source_project_id=preparation.source_project_id;
  const [cardsOnly,linesOnly]=await Promise.all([
    request('projects',owner.token,{...input,preparation:{source_project_id,cards:preparation.cards}},key).then(created),
    request('projects',owner.token,{...input,preparation:{source_project_id,lines:preparation.lines}}).then(created),
  ]);
  expect((await tasks(cardsOnly.id)).map(task=>task.name)).toEqual(preparation.cards.map(card=>card.name));
  expect(await lines(cardsOnly.id)).toEqual([]);
  expect(await tasks(linesOnly.id)).toEqual([]);
  expect(await lines(linesOnly.id)).toEqual(preparation.lines.map(line=>({...line,id:expect.any(String)})));
  expect((await request('projects',other.token,input,key,owner.actor.id)).status).toBe(403);
  expect((await projectsFor(contact.id)).map(project=>project.id)).toEqual([cardsOnly.id,linesOnly.id].sort());
});
