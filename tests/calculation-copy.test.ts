import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { createProject,saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

type Snapshot={id:string;kind:'buy'|'sell';name:string;quantity:number;unit_cents:number};
type CopyInput={source_project_id:string;lines:Snapshot[]};

async function account(){
  const actor=required(await createAccount({role:'admin',name:'Muster Kalkulation',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const write=await createToken(actor,{label:'Kalkulation schreiben',scope:'write'});
  const read=await createToken(actor,{label:'Kalkulation lesen',scope:'read'});
  return {actor,write:write.token,read:read.token};
}

async function fixture() {
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const source=await createProject({name:'Veranstaltungsbetreuung',contact_id:contact.id});
  const target=await createProject({name:'Büroinstallation',contact_id:contact.id});
  async function line(project:string,kind:Snapshot['kind'],name:string,quantity:number,unit_cents:number) {
    const fields={kind,name,quantity,unit_cents};
    const {id}=await saveCore('lines',{project_id:project,...fields});
    return {id,...fields} satisfies Snapshot;
  }
  const first=await line(source.id,'buy','Montagematerial',3,725);
  const second=await line(source.id,'sell','Anfahrt',1,0);
  const ignored=await line(source.id,'sell','Aufbau',5,8900);
  const existing=await line(target.id,'sell','Einweisung',2,3700);
  return {source,target,existing,first,second,ignored};
}

function request(path:string,token?:string,key?:string,expectedAccount?:string,input?:object) {
  const origin=process.env.DESK_ORIGIN || 'http://desk.local';
  const headers=new Headers({Origin:origin,'Content-Type':'application/json'});
  if(token) headers.set('Authorization',`Bearer ${token}`);
  if(key) headers.set('Idempotency-Key',key);
  if(expectedAccount) headers.set('Desk-Expected-Account',expectedAccount);
  return handle(new Request(`${origin}/api/v1/${path}`,{headers,
    ...(input && {method:'POST',body:JSON.stringify(input)}),
  }));
}

function send(project:string,input:CopyInput,token?:string,key?:string,accountId?:string) {
  return request(`projects/${project}/calculation/copy`,token,key,accountId,input);
}

function lines(project:string) {
  return rows<Snapshot>(db,'SELECT id,kind,name,quantity,unit_cents FROM lines WHERE project_id=$1 ORDER BY kind,name,id',[project]);
}

test('Übernahme verbindet vorhandene Zielzeilen mit unabhängigen Kopien und bestätigt den Vorgang nach Quelländerungen',async()=>{
  const {source,target,existing,first,second,ignored}=await fixture();
  const owner=await account();
  const input={source_project_id:source.id,lines:[first,second]};
  const key=crypto.randomUUID();
  const [initial,concurrent]=await Promise.all([
    send(target.id,input,owner.write,key,owner.actor.id),send(target.id,input,owner.write,key,owner.actor.id),
  ]);
  expect(initial.status).toBe(201);
  expect(concurrent.status).toBe(201);
  const result=await initial.json() as {lines:Snapshot[]};
  expect(await concurrent.json()).toEqual(result);
  expect(result.lines).toHaveLength(2);
  expect(result.lines[0]).toMatchObject({...first,id:expect.any(String),project_id:target.id});
  expect(result.lines[1]).toMatchObject({...second,id:expect.any(String),project_id:target.id});
  expect(result.lines[0].id).not.toBe(first.id);
  expect(result.lines[1].id).not.toBe(second.id);
  expect(await lines(source.id)).toEqual([first,second,ignored]);
  const targetRows=await lines(target.id);
  expect(targetRows.map(row=>row.id)).toEqual([result.lines[0].id,result.lines[1].id,existing.id]);
  const offer=await request(`projects/${target.id}/offer-positions`,owner.read);
  expect(offer.status).toBe(200);
  expect(await offer.json()).toEqual(expect.arrayContaining([
    {name:second.name,quantity:second.quantity,unit_cents:0},
    {name:existing.name,quantity:existing.quantity,unit_cents:existing.unit_cents},
  ]));
  const totals=await request(`projects/${target.id}/controlling`,owner.read);
  expect(totals.status).toBe(200);
  expect(await totals.json()).toMatchObject({planned_buy:2175,planned_sell:7400,actual:0});

  await saveCore('lines',{unit_cents:1550},first.id);
  await db.unsafe('DELETE FROM lines WHERE id=$1',[second.id]);
  const replay=await send(target.id,input,owner.write,key,owner.actor.id);
  expect(replay.status).toBe(201);
  expect(await replay.json()).toEqual(result);
  expect(await lines(target.id)).toEqual(targetRows);
  expect((await send(target.id,{...input,lines:[first]},owner.write,key,owner.actor.id)).status).toBe(409);
  expect(await lines(target.id)).toEqual(targetRows);
});

for (const change of ['Preis ändern','Zeile löschen'] as const) {
  test(`Eine Quelländerung (${change}) an einer gewählten Zeile lässt beide Zielzeilen aus`,async()=>{
    const {source,target,existing,first,second}=await fixture();
    const owner=await account();
    const input={source_project_id:source.id,lines:[first,second]};
    const key=crypto.randomUUID();
    if(change==='Preis ändern') await saveCore('lines',{unit_cents:9900},second.id);
    else await db.unsafe('DELETE FROM lines WHERE id=$1',[second.id]);
    const conflict=await send(target.id,input,owner.write,key);
    expect(conflict.status).toBe(409);
    expect((await conflict.json()).code).toBe('calculation_copy_source_changed');
    expect(await lines(target.id)).toEqual([existing]);
    const refreshed=await send(target.id,{source_project_id:source.id,lines:await lines(source.id)},owner.write,key);
    expect(refreshed.status).toBe(201);
  });
}

test('Übernahme wartet auf eine konkurrierend geänderte gewählte Quellzeile',async()=>{
  const {source,target,existing,first,second}=await fixture();
  const owner=await account();
  const updateApplied=Promise.withResolvers<void>();
  const finishUpdate=Promise.withResolvers<void>();
  const update=db.begin(async transaction=>{
    await transaction.unsafe('UPDATE lines SET unit_cents=$1 WHERE id=$2',[8900,second.id]);
    updateApplied.resolve();
    await finishUpdate.promise;
  });
  const waitForUpdate=Promise.race([updateApplied.promise,update]);
  await waitForUpdate;
  const copy=send(target.id,{source_project_id:source.id,lines:[first,second]},owner.write);
  try {
    let blocked=false;
    for(let attempt=0;attempt<80 && !blocked;attempt++){
      const waiting=await rows(db,`SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock'
        AND query LIKE '%SELECT id,kind,name,quantity,unit_cents FROM lines%FOR SHARE%'`);
      blocked=waiting.length>0;
      if(!blocked) await Bun.sleep(15);
    }
    expect(blocked).toBe(true);
    expect(await lines(target.id)).toEqual([existing]);
  } finally {
    finishUpdate.resolve();
    await update;
  }
  const response=await copy;
  expect(response.status).toBe(409);
  expect(await lines(target.id)).toEqual([existing]);
});
test('Eine Änderung an einer ungewählten Position blockiert die Kopie nicht',async()=>{
  const {source,target,first,second,ignored}=await fixture();
  const owner=await account();
  await saveCore('lines',{quantity:42},ignored.id);
  const response=await send(target.id,{source_project_id:source.id,lines:[first,second]},owner.write);
  expect(response.status).toBe(201);
  expect((await response.json()).lines).toHaveLength(2);
  expect(await lines(target.id)).toHaveLength(3);
});

test('Übernahme prüft Schreibrechte, erwartetes Konto, Quelle und Auswahl',async()=>{
  const {source,target,existing,first}=await fixture();
  const owner=await account();
  const other=await account();
  const input={source_project_id:source.id,lines:[first]};
  expect((await send(target.id,input)).status).toBe(401);
  expect((await send(target.id,input,owner.read)).status).toBe(403);
  expect((await send(target.id,input,other.write,crypto.randomUUID(),owner.actor.id)).status).toBe(403);
  expect((await send(target.id,{...input,lines:[]},owner.write)).status).toBe(400);
  expect((await send(target.id,{...input,lines:[first,{...first,id:first.id.toUpperCase()}]},owner.write)).status).toBe(400);
  expect((await send(target.id,{source_project_id:target.id,lines:[existing]},owner.write)).status).toBe(400);
  expect((await send(target.id,{...input,lines:[existing]},owner.write)).status).toBe(409);
  expect((await send(target.id,{...input,source_project_id:crypto.randomUUID()},owner.write)).status).toBe(404);
  expect(await lines(target.id)).toEqual([existing]);
});
