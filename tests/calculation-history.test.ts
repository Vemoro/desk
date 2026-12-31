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

test('Gleichzeitige Eingaben prüfen nur betroffene Felder und schreiben Konflikte nicht in den Verlauf',async()=>{
  const {project,owner}=await fixture();
  const coworker=await account();
  const line=await addLine(project.id,owner.token);
  const patch=(token:string,input:object)=>request(`lines/${line.id}`,token,'PATCH',input);
  const name='Montagekoffer';
  const price=(unit_cents:number)=>({unit_cents,expected_fields:{unit_cents:position.unit_cents}});
  const outcomes=await Promise.all([patch(owner.token,price(15000)),patch(coworker.token,price(18000))]);
  const winner=outcomes.findIndex(response=>response.status===200);
  expect(outcomes.map(response=>response.status).sort()).toEqual([200,409]);
  const {unit_cents}=await outcomes[winner].json() as Line;
  expect(await outcomes[1-winner].json()).toMatchObject({code:'calculation_fields_conflict',current_fields:{unit_cents}});
  expect((await patch(coworker.token,{...price(12000),quantity:3,
    expected_fields:{quantity:position.quantity,unit_cents:position.unit_cents}})).status).toBe(409);
  expect((await patch(coworker.token,price(unit_cents))).status).toBe(200);
  expect(await activity(project.id,owner.token)).toHaveLength(2);
  expect((await patch(coworker.token,{quantity:3,expected_fields:{}})).status).toBe(400);
  expect((await patch(coworker.token,{quantity:3,expected_fields:{quantity:2,kind:'buy'}})).status).toBe(400);
  const other=await patch(coworker.token,{quantity:3,kind:'sell',expected_fields:{quantity:2,kind:'buy'}});
  expect(await other.json()).toMatchObject({quantity:3,kind:'sell',unit_cents});
  expect((await patch(owner.token,{name,expected_fields:{name:position.name}})).status).toBe(200);
  expect(await activity(project.id,owner.token)).toHaveLength(4);
  expect(await (await request(`projects/${project.id}/offer-positions`,owner.token)).json()).toEqual([{name,quantity:3,unit_cents}]);
});

test('Bedingte Positionsänderungen akzeptieren lesbare Legacy-Werte als Grundlage',async()=>{
  const {project,owner}=await fixture();
  const line=await addLine(project.id,owner.token);
  await db.unsafe('UPDATE lines SET name=$2,unit_cents=100000001 WHERE id=$1',[line.id,'  Ursprünglich  ']);
  const updated=await request(`lines/${line.id}`,owner.token,'PATCH',{
    name:'Aktuell',unit_cents:100000000,expected_fields:{name:'  Ursprünglich  ',unit_cents:100000001},
  });
  expect(updated.status).toBe(200);
  expect(await updated.json()).toMatchObject({name:'Aktuell',unit_cents:100000000});
});

test('Entfernung verlangt den bestätigten Stand und protokolliert nur eine erfolgreiche Löschung',async()=>{
  const {project,owner}=await fixture();
  const coworker=await account();
  const {token:readToken}=await createToken(owner.profile,{label:'Kalkulation lesen',scope:'read'});
  const line=await addLine(project.id,owner.token);
  const path=`lines/${line.id}/remove`;
  const remove=(expected_fields:object,token=owner.token)=>request(path,token,'POST',{expected_fields});
  const current={kind:'sell',name:'Montage und Abnahme',quantity:3,unit_cents:12500};
  expect((await request(`lines/${line.id}`,coworker.token,'PATCH',current)).status).toBe(200);
  for(const field of Object.keys(position) as (keyof typeof position)[]) {
    const conflict=await remove({...current,[field]:position[field]});
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({code:'calculation_fields_conflict',current_fields:current});
  }
  expect((await request(path,owner.token,'POST',{})).status).toBe(400);
  expect((await remove({kind:'sell'})).status).toBe(400);
  expect((await remove({...current,quantity:0})).status).toBe(400);
  expect((await remove({...current,id:line.id})).status).toBe(400);
  expect((await remove(current,readToken)).status).toBe(403);
  expect((await activity(project.id,owner.token)).map(event=>event.status)).toEqual(['updated','created']);
  expect(await (await request(`projects/${project.id}/offer-positions`,owner.token)).json())
    .toEqual([{name:current.name,quantity:current.quantity,unit_cents:current.unit_cents}]);
  const attempts=await Promise.all([remove(current),remove(current,coworker.token)]);
  expect(attempts.map(result=>result.status).sort()).toEqual([200,404]);
  expect(await attempts.find(result=>result.ok)?.json()).toEqual({id:line.id});
  const history=await activity(project.id,owner.token);
  expect(history.map(event=>event.status)).toEqual(['deleted','updated','created']);
  expect(history[0].calculation_change).toMatchObject({before:current,after:null});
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

test('Aktivitätskategorien filtern vor Seitengrenze und Cursor',async()=>{
  const {source,project,owner}=await fixture();
  const {token,profile}=owner;
  const item=await saveCore('items',{name:'Mustergerät',code:crypto.randomUUID(),kind:'equipment'});
  const location=await saveCore('locations',{name:'Musterlager '+crypto.randomUUID()});
  const addMovements=(projectId:string,when:string,count:number)=>rows<{id:string}>(db,`
    INSERT INTO movements(project_id,item_id,location_id,actor_id,action,quantity,created_at)
    SELECT $1,$2,$3,$4,'return',1,$5::timestamptz FROM generate_series(1,$6::int)
    RETURNING id
  `,[projectId,item.id,location.id,profile.id,when,count]);
  const expectedMovements=(await addMovements(project.id,'2025-05-01T10:00:00.000001Z',51))
    .map(event=>event.id).sort();
  await addMovements(source.id,'2025-05-01T10:00:00.000001Z',1);
  const positionRow=await addLine(project.id,token);
  await db.unsafe(`
    INSERT INTO calculation_line_history(project_id,line_id,actor_id,action,current_state)
    SELECT project_id,line_id,actor_id,action,current_state
    FROM calculation_line_history CROSS JOIN generate_series(1,51) WHERE line_id=$1
  `,[positionRow.id]);
  const all=await activity(project.id,token,'?limit=50');
  expect(all.map(event=>event.kind)).toEqual(Array(50).fill('calculation'));
  const query='?category=warehouse&limit=50';
  const first=await activity(project.id,token,query+'&cursor=start');
  expect(first.map(event=>event.kind)).toEqual(Array(50).fill('movement'));
  const next=encodeURIComponent('movement:'+first[49].id);
  const legacyQuery='?limit=50';
  expect(await activity(project.id,token,query)).toEqual(first);
  expect((await activity(project.id,token,'?category=warehouse&limit=1&offset=49'))[0]).toEqual(first[49]);
  expect(await activity(project.id,token,'?category=stage')).toEqual([]);
  expect((await activity(project.id,token,'?category=calculation')).map(event=>event.kind)).toEqual(Array(52).fill('calculation'));

  await addMovements(project.id,'2025-05-01T10:00:00.000002Z',1);
  const second=await activity(project.id,token,query+'&cursor='+next);
  expect([...first,...second].map(event=>event.id)).toEqual(expectedMovements);
  expect(second.map(event=>event.kind)).toEqual(['movement']);
  expect((await request(endpoint(project.id)+query+'&cursor='+next+'&offset=1',token)).status).toBe(400);
  expect((await request(endpoint(project.id)+'?category=stage&cursor='+next,token)).status).toBe(400);
  expect((await request(endpoint(source.id)+query+'&cursor='+next,token)).status).toBe(400);
  expect((await request(endpoint(project.id)+'?category=unbekannt',token)).status).toBe(400);
  expect((await request(endpoint(project.id)+'?category=',token)).status).toBe(400);
  expect(await activity(project.id,token,legacyQuery)).toEqual(all);

  const stagePath=`projects/${project.id}/stage`;
  expect((await request(stagePath,token,'PATCH',{stage:'planning'})).status).toBe(200);
  await db.unsafe(`
    INSERT INTO project_history(project_id,actor_id,kind,source,status)
    VALUES ($1,$2,'reservation','desk','firm')
  `,[project.id,profile.id]);
  await db.unsafe(`
    INSERT INTO reservation_period_history(project_id,actor_id,previous_starts_at,previous_ends_at,starts_at,ends_at)
    VALUES ($1,$2,'2025-05-01T10:00:00Z','2025-05-01T11:00:00Z','2025-05-01T10:00:00Z','2025-05-01T12:00:00Z')
  `,[project.id,profile.id]);
  expect((await activity(project.id,token,'?category=planning')).map(event=>event.kind)).toEqual(['reservation_period','reservation']);
  expect((await activity(project.id,token,'?category=stage')).map(event=>event.kind)).toEqual(['stage']);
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
