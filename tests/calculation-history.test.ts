import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { createProject,saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const position={kind:'buy',name:'Montagematerial',quantity:2,unit_cents:12995} as const;
type Line={
  id:string;kind:'buy'|'sell';name:string;quantity:number;unit_cents:number;
};
type Activity={id:string;kind:string;status:string;actor_id:string;calculation_change?:{
  line_id:string;before:Omit<Line,'id'>|null;after:Omit<Line,'id'>|null;
}};

async function account(){
  const profile=required(await createAccount({role:'admin',name:'Muster Kalkulation',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const {token}=await createToken(profile,{label:'Kalkulation schreiben',scope:'write'});
  return {profile,token};
}

async function fixture() {
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const source=await createProject({name:'Veranstaltungsbetreuung',contact_id:contact.id});
  const project=await createProject({name:'Büroinstallation',contact_id:contact.id});
  return {source,project,owner:await account()};
}

function request(path:string,token:string,method='GET',data?:object,key?:string) {
  const origin=process.env.DESK_ORIGIN || 'http://desk.local';
  const headers=new Headers({Origin:origin,Authorization:`Bearer ${token}`,'Content-Type':'application/json'});
  if(key) headers.set('Idempotency-Key',key);
  return handle(new Request(`${origin}/api/v1/${path}`,{headers,method,...(data && {body:JSON.stringify(data)})}));
}

const endpoint=(project:string)=>`projects/${project}/activity`;

async function activity(project:string,token:string,query='') {
  const response=await request(endpoint(project)+query,token);
  expect(response.status,await response.clone().text()).toBe(200);
  return await response.json() as Activity[];
}

async function addLine(project:string,token:string) {
  const response=await request('lines',token,'POST',{project_id:project,...position});
  expect(response.status).toBe(201);
  return await response.json() as Line & {project_id:string};
}

test('Der Projektverlauf hält nur gespeicherte Kalkulationsänderungen mit Person und Werten fest',async()=>{
  const {project,source,owner}=await fixture();
  const editor=await account();
  const legacy=await request(`projects/${project.id}/timeline`,owner.token);
  const oldTimeline=await legacy.json();
  const line=await addLine(project.id,owner.token);
  const updated={kind:'sell',name:'Montage und Abnahme',quantity:3,unit_cents:12495};
  expect((await request(`lines/${line.id}`,editor.token,'PATCH',position)).status).toBe(200);
  expect((await request(`lines/${line.id}`,editor.token,'PATCH',{project_id:source.id})).status).toBe(400);
  expect((await request(`lines/${line.id}`,editor.token,'PATCH',{quantity:-1})).status).toBe(400);
  expect((await request(`lines/${line.id}`,editor.token,'PATCH',updated)).status).toBe(200);
  expect((await request(`lines/${line.id}`,owner.token,'DELETE')).status).toBe(200);
  const events=await activity(project.id,owner.token);
  expect(events).toHaveLength(3);
  expect(events[0]).toMatchObject({kind:'calculation',status:'deleted',actor_id:owner.profile.id,
    calculation_change:{line_id:line.id,before:updated,after:null}});
  expect(events[1]).toMatchObject({kind:'calculation',status:'updated',actor_id:editor.profile.id,
    calculation_change:{line_id:line.id,before:position,after:updated}});
  expect(events[2]).toMatchObject({kind:'calculation',status:'created',actor_id:owner.profile.id,
    calculation_change:{line_id:line.id,before:null,after:position}});
  expect(await (await request(`projects/${project.id}/timeline`,owner.token)).json()).toEqual(oldTimeline);
  expect(await (await request(`projects/${project.id}/history`,owner.token)).json()).toEqual([]);
  expect(await activity(source.id,owner.token)).toEqual([]);
});

test('Übernahme protokolliert Zielpositionen nur einmal je Vorgangsschlüssel',async()=>{
  const {source,project,owner}=await fixture();
  const line=await addLine(source.id,owner.token);
  const input={source_project_id:source.id,lines:[{id:line.id,...position}]};
  const copy=`projects/${project.id}/calculation/copy`;
  const key=crypto.randomUUID();
  const responses=await Promise.all([
    request(copy,owner.token,'POST',input,key),request(copy,owner.token,'POST',input,key),
  ]);
  expect(responses.map(response=>response.status)).toEqual([201,201]);
  const [first,retry]=await Promise.all(responses.map(response=>response.json()));
  expect(retry).toEqual(first);
  expect(await activity(project.id,owner.token)).toEqual([expect.objectContaining({status:'copied',actor_id:owner.profile.id,
    calculation_change:{line_id:first.lines[0].id,before:null,after:position}})]);
  expect((await request(copy,owner.token,'POST',input)).status).toBe(201);
  expect((await activity(project.id,owner.token)).map(event=>event.status)).toEqual(['copied','copied']);
  expect((await activity(source.id,owner.token)).map(event=>event.status)).toEqual(['created']);
});

test('Konkurrierende Bearbeitung und Löschung behalten die zusammenhängende Wertekette',async()=>{
  const {project,owner}=await fixture();
  const line=await addLine(project.id,owner.token);
  const next={...position,unit_cents:4599};
  const [update,remove]=await Promise.all([
    request(`lines/${line.id}`,owner.token,'PATCH',{unit_cents:next.unit_cents}),
    request(`lines/${line.id}`,owner.token,'DELETE'),
  ]);
  expect(remove.status).toBe(200);
  expect([200,404]).toContain(update.status);
  const events=await activity(project.id,owner.token);
  expect(events[0].calculation_change).toMatchObject({before:update.status===200?next:position,after:null});
  expect(events.map(event=>event.status)).toEqual(update.status===200?['deleted','updated','created']:['deleted','created']);
  expect(await rows(db,'SELECT id FROM lines WHERE id=$1',[line.id])).toEqual([]);
});

test('Verlauf setzt gemischte Einträge mit gleichem Zeitpunkt ohne Auslassungen fort',async()=>{
  const {source,project,owner}=await fixture();
  const stage=await request(`projects/${project.id}/stage`,owner.token,'PATCH',{stage:'planning'});
  expect(stage.status).toBe(200);
  await addLine(project.id,owner.token);
  await addLine(project.id,owner.token);
  await db.unsafe(`
    UPDATE calculation_line_history SET created_at=(SELECT created_at FROM project_history WHERE project_id=$1)
    WHERE project_id=$1
  `,[project.id]);
  const full=await activity(project.id,owner.token);
  expect(full.map(event=>event.kind)).toEqual(['calculation','calculation','stage']);
  let cursor='start';
  const paged:Activity[]=[];
  for(const _ of full) {
    const page=await activity(project.id,owner.token,'?limit=1&cursor='+encodeURIComponent(cursor));
    expect(page).toHaveLength(1);
    paged.push(page[0]);
    cursor=`${page[0].kind}:${page[0].id}`;
  }
  expect(paged).toEqual(full);
  expect(await activity(project.id,owner.token,'?limit=1&cursor='+encodeURIComponent(cursor))).toEqual([]);
  expect((await request(endpoint(source.id)+'?cursor='+encodeURIComponent('calculation:'+full[0].id),owner.token)).status).toBe(400);
  expect((await request(`projects/${project.id}/timeline?cursor=`+encodeURIComponent('calculation:'+full[0].id),owner.token)).status).toBe(400);
});

test('Fehler beim Verlaufseintrag rollen Anlage, Änderung und Löschung zurück',async()=>{
  const {project,owner}=await fixture();
  const {saveCalculationLine,deleteCalculationLine}=await import('../src/server/calculation-line-history');
  const unknownActor=crypto.randomUUID();
  await expect(saveCalculationLine(unknownActor,{project_id:project.id,...position})).rejects.toThrow();
  expect(await rows(db,'SELECT id FROM lines WHERE project_id=$1',[project.id])).toEqual([]);
  const line=await addLine(project.id,owner.token);
  await expect(saveCalculationLine(unknownActor,{quantity:9},line.id)).rejects.toThrow();
  await expect(deleteCalculationLine(line.id,unknownActor)).rejects.toThrow();
  expect(await rows(db,'SELECT quantity,unit_cents FROM lines WHERE project_id=$1',[project.id])).toEqual([
    {quantity:position.quantity,unit_cents:position.unit_cents},
  ]);
  expect((await activity(project.id,owner.token)).map(event=>event.status)).toEqual(['created']);
});
