import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { changeStage,saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { createMovement,createReservation,readReservationPeriod,rescheduleReservation,setReservation } from '../src/server/stock';
import { expectedAccountHeader,requestKeyHeader } from '../src/write-headers';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4291';
const endpoint=origin+'/api/v1';
const start='2088-07-12T10:00:00Z';
const end='2088-07-12T11:00:00Z';
const later='2088-07-12T12:00:00Z';
const getId=(row:unknown)=>(row as {id:string}).id;
type Selection={id:string;revision:string}[];
type RequestOptions={project?:string;token?:string|null;key?:string;expected?:string};

async function batchFixture() {
  const account=required(await createAccount({role:'admin',name:'Muster Disposition',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(account,{label:'Lesen',scope:'read'});
  const writer=await createToken(account,{label:'Buchen',scope:'write'});
  const contact=getId(await saveCore('contacts',{name:'Muster Auftragsservice'}));
  async function createProject() {
    const project=getId(await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact,offer_ref:'ANG-MUSTER'}));
    for(const stage of ['planning','offered','confirmed'] as const) await changeStage(project,stage,account.id);
    return project;
  }
  const project=await createProject();
  const item=getId(await saveCore('items',{name:'Muster Montageband',code:crypto.randomUUID(),kind:'consumable'}));
  const location=getId(await saveCore('locations',{name:`Musterlager ${crypto.randomUUID()}`}));
  await createMovement({action:'receive',item_id:item,location_id:location,quantity:4},account.id);
  async function book(input:{quantity?:number;person?:boolean;start?:string;end?:string;project?:string}={}) {
    const id=getId(await createReservation({
      project_id:input.project ?? project,starts_at:input.start ?? start,ends_at:input.end ?? end,quantity:input.quantity ?? 1,
      ...(input.person ? {user_id:account.id} : {item_id:item,location_id:location}),
    }));
    return {id,revision:(await readReservationPeriod(id)).revision};
  }
  function send(action:'confirm'|'preview',selection:Selection,options:RequestOptions={}) {
    const headers=new Headers({'Content-Type':'application/json',Origin:origin});
    const token=options.token===undefined ? writer.token : options.token;
    if(token) headers.set('Authorization',`Bearer ${token}`);
    if(options.key) headers.set(requestKeyHeader,options.key);
    if(options.expected) headers.set(expectedAccountHeader,options.expected);
    return handle(new Request(`${endpoint}/projects/${options.project ?? project}/reservations/${action}`,{
      method:'POST',headers,body:JSON.stringify({reservations:selection}),
    }));
  }
  const firmHistory=()=>rows<{reservation_id:string}>(db,
    "SELECT reservation_id FROM project_history WHERE project_id=$1 AND kind='reservation' AND status='firm'",[project]);
  async function statuses(selection:{id:string}[]) {
    const records=await rows<{id:string;status:string}>(db,'SELECT id,status FROM reservations WHERE id=ANY($1::uuid[])',
      [selection.map(row=>row.id)]);
    return selection.map(row=>records.find(record=>record.id===row.id)?.status);
  }
  const apply=(selection:Selection,options?:RequestOptions)=>send('confirm',selection,options);
  const preview=(selection:Selection,options?:RequestOptions)=>send('preview',selection,options);
  return {account,reader,writer,project,item,location,createProject,book,apply,preview,firmHistory,statuses};
}

test('Einzelaktionen prüfen Zeitraum und Status unter der Planungssperre',async()=>{
  const setup=await batchFixture();
  const material=await setup.book({quantity:1});
  const person=await setup.book({person:true});
  const headers={Origin:origin,Authorization:`Bearer ${setup.writer.token}`,'Content-Type':'application/json'};
  const patch=(id:string,data:object)=>handle(new Request(`${endpoint}/reservations/${id}`,{
    method:'PATCH',headers,body:JSON.stringify(data),
  }));
  const snapshot=()=>Promise.all([
    rows(db,'SELECT * FROM reservations WHERE project_id=$1 ORDER BY id',[setup.project]),
    rows(db,'SELECT * FROM project_history WHERE project_id=$1 ORDER BY id',[setup.project]),
    rows(db,'SELECT * FROM reservation_period_history WHERE project_id=$1 ORDER BY id',[setup.project]),
  ]);
  const expectConflict=async(id:string,data:object)=>{
    const before=await snapshot();
    const response=await patch(id,data);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({code:'reservation_status_conflict'});
    expect(await snapshot()).toEqual(before);
  };
  const oldMaterial={status:'tentative',period_revision:material.revision};
  const shifted=await rescheduleReservation(material.id,{starts_at:end,ends_at:later,revision:material.revision},setup.account.id);
  await expectConflict(material.id,{status:'firm',expected:oldMaterial});
  expect((await patch(material.id,{status:'firm',expected:{status:'tentative'}})).status).toBe(400);
  const currentMaterial={status:'tentative',period_revision:shifted.revision};
  const booked=await patch(material.id,{status:'firm',expected:currentMaterial});
  expect(booked.status).toBe(200);
  expect(await booked.json()).not.toHaveProperty('period_revision');
  await expectConflict(material.id,{status:'firm',expected:oldMaterial});
  const beforeRetry=await snapshot();
  expect((await patch(material.id,{status:'firm',expected:currentMaterial})).status).toBe(200);
  expect(await snapshot()).toEqual(beforeRetry);

  const movedAgain=await rescheduleReservation(material.id,{starts_at:start,ends_at:end,revision:shifted.revision},setup.account.id);
  const stock=async()=>((await (await handle(new Request(endpoint+'/stock',{headers}))).json()) as {item_id:string}[])
    .find(row=>row.item_id===setup.item);
  const reserved=await stock();
  expect(reserved).toMatchObject({location_id:setup.location,reserved:1,free:3});
  await expectConflict(material.id,{status:'released',expected:{status:'firm',period_revision:shifted.revision}});
  expect(await stock()).toEqual(reserved);
  expect((await patch(material.id,{status:'released',expected:{status:'firm',period_revision:movedAgain.revision}})).status).toBe(200);
  expect(await stock()).toMatchObject({reserved:0,free:4});
  expect((await patch(material.id,{status:'firm'})).status).toBe(409);

  const oldPerson={status:'tentative',period_revision:person.revision};
  expect((await patch(person.id,{status:'firm'})).status).toBe(200);
  await expectConflict(person.id,{status:'released',expected:oldPerson});
  const release=await patch(person.id,{status:'released'});
  expect(release.status).toBe(200);
  const result=await release.json();
  expect(await (await patch(person.id,{status:'released'})).json()).toEqual(result);
});

test('Vorabprüfung kann eine Auswahl prüfen, ohne ihre Vormerkungen fest zu buchen',async()=>{
  const setup=await batchFixture();
  const firm=await setup.book({quantity:3});
  const tentative=await setup.book({quantity:1,start:end,end:later});
  await setReservation(firm.id,'firm',setup.account.id);
  const snapshot=()=>Promise.all([
    rows(db,'SELECT * FROM reservations WHERE project_id=$1 ORDER BY id',[setup.project]),
    rows(db,'SELECT * FROM project_history WHERE project_id=$1 ORDER BY id',[setup.project]),
    rows(db,'SELECT * FROM movements WHERE actor_id=$1 ORDER BY id',[setup.account.id]),
    rows(db,'SELECT * FROM stock_write_requests WHERE actor_id=$1 ORDER BY operation,request_key',[setup.account.id]),
  ]);
  const before=await snapshot();
  const options={expected:setup.account.id,key:crypto.randomUUID()};
  const response=await setup.preview([tentative,firm],options);
  expect(response.status,await response.clone().text()).toBe(200);
  expect(await response.json()).toEqual({available:[tentative.id],already_firm:[firm.id]});
  expect(await snapshot()).toEqual(before);
  const overflow=await setup.book({quantity:2,start:end,end:later});
  const beforeConflict=await snapshot();
  const conflict=await setup.preview([overflow,firm],options);
  expect(conflict.status,await conflict.clone().text()).toBe(409);
  expect(await conflict.json()).toMatchObject({reason:'capacity',reservation_id:overflow.id});
  expect(await snapshot()).toEqual(beforeConflict);
  const confirmed=await setup.apply([tentative,firm],options);
  expect(confirmed.status,await confirmed.clone().text()).toBe(200);
  expect(await confirmed.json()).toEqual({confirmed:[tentative.id],already_firm:[firm.id]});
  expect(await setup.statuses([tentative,firm])).toEqual(['firm','firm']);
});

for(const person of [true,false]) {
  test(`Vorabprüfung erkennt gemeinsam zu hohe ${person?'Personalkapazität':'Verbrauchsmengen über getrennte Termine'}`,async()=>{
    const setup=await batchFixture();
    const first=await setup.book({person,quantity:person?1:3});
    const second=await setup.book({person,quantity:person?1:3,start:person?start:end,end:later});
    for(const entry of [first,second]) {
      const single=await setup.preview([entry]);
      expect(single.status,await single.clone().text()).toBe(200);
      expect(await single.json()).toEqual({available:[entry.id],already_firm:[]});
    }
    const planned=await setup.preview([second,first]);
    expect(planned.status,await planned.clone().text()).toBe(409);
    const conflict=await planned.json();
    const blockingRow=[first,second].sort((a,b)=>a.id.localeCompare(b.id,'en'))[1];
    expect(conflict).toMatchObject({
      code:'reservation_batch_conflict',reservation_id:blockingRow.id,reason:'capacity',
      error:expect.stringContaining(person?'bereits fest eingeplant':'1 Stück verfügbar, 3 Stück benötigt'),
    });
    const booked=await setup.apply([first,second]);
    expect(booked.status).toBe(409);
    expect(await booked.json()).toEqual(conflict);
    expect(await setup.statuses([first,second])).toEqual(['tentative','tentative']);
    expect(await setup.firmHistory()).toEqual([]);
  });
}

test('Vorabprüfung unterscheidet beim selben Gerät eine genaue Anschlussbuchung und eine Überlappung um eine Mikrosekunde',async()=>{
  const setup=await batchFixture();
  const location=getId(await saveCore('locations',{name:`Muster Gerätelager ${crypto.randomUUID()}`}));
  const item=getId(await saveCore('items',{name:'Muster Einzelgerät',code:crypto.randomUUID(),kind:'equipment',
    inventory_number:crypto.randomUUID()}));
  await createMovement({action:'receive',item_id:item,location_id:location,quantity:1},setup.account.id);
  async function equipment(starts_at:string,ends_at:string) {
    const id=getId(await createReservation({project_id:setup.project,item_id:item,location_id:location,quantity:1,starts_at,ends_at}));
    return {id,revision:(await readReservationPeriod(id)).revision};
  }
  const boundary='2088-07-12T11:00:00.000001Z';
  const first=await equipment(start,boundary);
  const adjacent=await equipment(boundary,later);
  const overlapping=await equipment(end,later);
  const success=await setup.preview([adjacent,first]);
  expect(success.status,await success.clone().text()).toBe(200);
  expect(await success.json()).toEqual({available:[first.id,adjacent.id].sort(),already_firm:[]});
  const conflict=await setup.preview([overlapping,first]);
  expect(conflict.status,await conflict.clone().text()).toBe(409);
  expect(await conflict.json()).toMatchObject({reason:'capacity',error:expect.stringContaining('0 Stück verfügbar, 1 Stück benötigt')});
  expect(await setup.statuses([first,adjacent,overlapping])).toEqual(['tentative','tentative','tentative']);
  const confirmed=await setup.apply([first,adjacent]);
  expect(confirmed.status,await confirmed.clone().text()).toBe(200);
  expect(await setup.statuses([first,adjacent,overlapping])).toEqual(['firm','firm','tentative']);
});

test('Vorabprüfung achtet auf Projekt, Revision, Buchungsstatus und Konto',async()=>{
  const setup=await batchFixture();
  const item=await setup.book();
  const other=await setup.book({project:await setup.createProject()});
  const missing={id:crypto.randomUUID(),revision:crypto.randomUUID()};
  expect((await setup.preview([item],{token:null})).status).toBe(401);
  expect((await setup.preview([item],{token:setup.reader.token})).status).toBe(403);
  expect((await setup.preview([item],{expected:crypto.randomUUID()})).status).toBe(403);
  for(const selection of [[],[item,item],[item,{...item,id:item.id.toUpperCase()}],Array.from({length:51},()=>missing)]) {
    expect((await setup.preview(selection)).status).toBe(400);
  }
  for(const invalid of [other,missing]) {
    const result=await setup.preview([item,invalid]);
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({reservation_id:invalid.id,reason:'unavailable'});
  }
  const shifted=await rescheduleReservation(item.id,{revision:item.revision,starts_at:end,ends_at:later},setup.account.id);
  const stale=await setup.preview([item]);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({reservation_id:item.id,reason:'changed_period'});
  expect(await setup.statuses([item])).toEqual(['tentative']);
  const current={id:item.id,revision:shifted.revision};
  await setReservation(item.id,'released',setup.account.id);
  const released=await setup.preview([current]);
  expect(released.status).toBe(409);
  expect(await released.json()).toMatchObject({reservation_id:item.id,reason:'released'});
  await changeStage(setup.project,'cancelled',setup.account.id);
  const cancelled=await setup.preview([current]);
  expect(cancelled.status).toBe(409);
  const result=await cancelled.json();
  expect(result).toMatchObject({code:'reservation_batch_project_status'});
  expect(result).not.toHaveProperty('reservation_id');
  expect(await setup.firmHistory()).toEqual([]);
});

test('Festbuchung prüft die gesamte Auswahl nach einer konkurrierenden Buchung erneut',async()=>{
  const setup=await batchFixture();
  const first=await setup.book({quantity:2});
  const second=await setup.book({quantity:2});
  const competing=await setup.book({quantity:4,project:await setup.createProject()});
  const planned=await setup.preview([first,second]);
  expect(planned.status,await planned.clone().text()).toBe(200);
  expect(await planned.json()).toEqual({available:[first.id,second.id].sort(),already_firm:[]});
  await setReservation(competing.id,'firm',setup.account.id);
  const booking=await setup.apply([first,second],{key:crypto.randomUUID()});
  expect(booking.status).toBe(409);
  expect(await booking.json()).toMatchObject({
    reason:'capacity',reservation_id:[first.id,second.id].sort()[0],
    error:expect.stringContaining('0 Stück verfügbar, 2 Stück benötigt'),
  });
  expect(await setup.statuses([first,second,competing])).toEqual(['tentative','tentative','firm']);
  expect(await setup.firmHistory()).toEqual([]);
});

test('Sammelbuchung prüft die gemeinsame Menge und rollt Status und Verlauf zurück',async()=>{
  const setup=await batchFixture();
  const first=await setup.book({quantity:3});
  const second=await setup.book({quantity:3,start:end,end:later});
  const response=await setup.apply([first,second]);
  expect(response.status).toBe(409);
  const conflict=[first,second].sort((left,right)=>left.id.localeCompare(right.id,'en'))[1];
  expect(await response.json()).toMatchObject({
    error:expect.stringContaining('1 Stück verfügbar, 3 Stück benötigt'),
    code:'reservation_batch_conflict',reservation_id:conflict.id,reason:'capacity',
  });
  expect(await setup.statuses([first,second])).toEqual(['tentative','tentative']);
  expect(await setup.firmHistory()).toEqual([]);
});

test('Sammelbuchung speichert die ursprüngliche Antwort und akzeptiert angrenzende Personalzeiträume',async()=>{
  const setup=await batchFixture();
  const first=await setup.book({person:true});
  const second=await setup.book({person:true,start:end,end:later});
  await setReservation(first.id,'firm',setup.account.id);
  const key=crypto.randomUUID();
  const response=await setup.apply([first,second],{key,expected:setup.account.id});
  expect(response.status).toBe(200);
  const body=await response.json();
  expect(body).toEqual({confirmed:[second.id],already_firm:[first.id]});
  expect(await setup.statuses([first,second])).toEqual(['firm','firm']);
  await changeStage(setup.project,'cancelled',setup.account.id);
  expect(await setup.statuses([first,second])).toEqual(['released','released']);
  const replay=await setup.apply([second,first],{key});
  expect(replay.status).toBe(200);
  expect(await replay.json()).toEqual(body);
  expect((await setup.apply([first],{key})).status).toBe(409);
  expect((await setup.apply([first,second],{key,project:await setup.createProject()})).status).toBe(409);
  expect((await setup.apply([first,second])).status).toBe(409);
  expect(await setup.firmHistory()).toHaveLength(2);
});

test('Sammelbuchung lehnt falsche Revisionen, fremde Zeilen, sonstige Konten und ungültige Auswahlen ab',async()=>{
  const setup=await batchFixture();
  const row=await setup.book();
  const other=await setup.book({project:await setup.createProject()});
  const missing={id:crypto.randomUUID(),revision:crypto.randomUUID()};
  expect((await setup.apply([row],{token:null})).status).toBe(401);
  expect((await setup.apply([row],{token:setup.reader.token})).status).toBe(403);
  expect((await setup.apply([row],{expected:crypto.randomUUID()})).status).toBe(403);
  for(const selection of [[],[row,row],[row,{...row,id:row.id.toUpperCase()}],Array.from({length:51},()=>missing)]) {
    expect((await setup.apply(selection)).status).toBe(400);
  }
  for(const invalid of [other,missing]) {
    const response=await setup.apply([row,invalid]);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({reservation_id:invalid.id});
  }
  const shifted=await rescheduleReservation(row.id,{revision:row.revision,starts_at:end,ends_at:later},setup.account.id);
  const stale=await setup.apply([row]);
  expect(stale.status).toBe(409);
  expect(await stale.json()).toMatchObject({reservation_id:row.id,reason:'changed_period'});
  expect(await setup.statuses([row])).toEqual(['tentative']);
  expect(await setup.firmHistory()).toEqual([]);

  await db.unsafe('UPDATE users SET blocked=true WHERE id=$1',[setup.account.id]);
  expect((await setup.apply([{id:row.id,revision:shifted.revision}])).status).toBe(401);
});

test('Sammelbuchung und Einzelbuchung können denselben Lagerbestand nicht doppelt binden',async()=>{
  const setup=await batchFixture();
  const first=await setup.book({quantity:2});
  const second=await setup.book({quantity:2});
  const competing=await setup.book({quantity:4});
  const [batch,single]=await Promise.allSettled([setup.apply([first,second]),setReservation(competing.id,'firm',setup.account.id)]);
  expect(batch.status).toBe('fulfilled');
  const statuses=await setup.statuses([first,second,competing]);
  if(single.status==='fulfilled') {
    expect(statuses).toEqual(['tentative','tentative','firm']);
    if(batch.status==='fulfilled') expect(batch.value.status).toBe(409);
    expect(await setup.firmHistory()).toHaveLength(1);
  } else {
    expect(statuses).toEqual(['firm','firm','tentative']);
    if(batch.status==='fulfilled') expect(batch.value.status).toBe(200);
    expect(await setup.firmHistory()).toHaveLength(2);
  }
});

test('Sammelbuchung und Projektabsage behalten in beiden Ergebnissen einen konsistenten Verlauf',async()=>{
  const setup=await batchFixture();
  const first=await setup.book();
  const second=await setup.book();
  const [booked]=await Promise.all([setup.apply([first,second]),changeStage(setup.project,'cancelled',setup.account.id)]);
  expect([200,409]).toContain(booked.status);
  expect(await setup.statuses([first,second])).toEqual(['released','released']);
  expect(await setup.firmHistory()).toHaveLength(booked.status===200 ? 2 : 0);
  const releases=await rows(db,
    "SELECT reservation_id FROM project_history WHERE project_id=$1 AND kind='reservation' AND status='released'",[setup.project]);
  expect(releases).toHaveLength(2);
});

test('Sammelbuchung bindet Einzelgeräte nur einmal und weist eine inzwischen gesperrte Person zurück',async()=>{
  const setup=await batchFixture();
  const location=getId(await saveCore('locations',{name:`Gerätelager ${crypto.randomUUID()}`}));
  const item=getId(await saveCore('items',{name:'Muster Einzelgerät',code:crypto.randomUUID(),kind:'equipment',
    inventory_number:crypto.randomUUID()}));
  await createMovement({action:'receive',item_id:item,location_id:location,quantity:1},setup.account.id);
  const deviceEntries=[];
  for(const _ of [1,2]) {
    const id=getId(await createReservation({project_id:setup.project,item_id:item,location_id:location,quantity:1,
      starts_at:start,ends_at:end}));
    deviceEntries.push({id,revision:(await readReservationPeriod(id)).revision});
  }
  const devices=await setup.apply(deviceEntries);
  expect(devices.status).toBe(409);
  expect(await devices.json()).toMatchObject({reason:'capacity'});
  expect(await setup.statuses(deviceEntries)).toEqual(['tentative','tentative']);

  const person=required(await createAccount({role:'member',name:'Muster Einsatzkraft',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const personId=getId(await createReservation({project_id:setup.project,user_id:person.id,quantity:1,
    starts_at:start,ends_at:end}));
  const entry={id:personId,revision:(await readReservationPeriod(personId)).revision};
  await db.unsafe('UPDATE users SET blocked=true WHERE id=$1',[person.id]);
  const blocked=await setup.apply([deviceEntries[0],entry]);
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toMatchObject({reservation_id:entry.id,reason:'capacity'});
  expect(await setup.statuses([deviceEntries[0],entry])).toEqual(['tentative','tentative']);
  expect(await setup.firmHistory()).toHaveLength(0);
});
