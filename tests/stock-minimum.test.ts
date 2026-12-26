import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { createMovement,createReservation,setReservation } from '../src/server/stock';
import type { StockBalance } from '../src/server/stock-minimum-contracts';
import { expectedAccountHeader } from '../src/write-headers';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4294';
const endpoint=origin+'/api/v1';
const password='muster-lager-passwort';
const getId=(row:unknown)=>(row as {id:string}).id;

async function exampleWarehouse() {
  const account=required(await createAccount({role:'admin',name:'Muster Disposition',
    email:crypto.randomUUID()+'@example.test',password}));
  const writer=await createToken(account,{label:'Mindestbestand planen',scope:'write'});
  const reader=await createToken(account,{label:'Mindestbestand lesen',scope:'read'});
  const source=getId(await saveCore('locations',{name:'Hauptlager '+crypto.randomUUID()}));
  const destination=getId(await saveCore('locations',{name:'Werkstatt '+crypto.randomUUID()}));
  const material=getId(await saveCore('items',{name:'Muster Kabelbinder',kind:'consumable',code:crypto.randomUUID()}));
  const kit=getId(await saveCore('items',{name:'Muster Werkzeug',kind:'equipment',code:crypto.randomUUID()}));
  const asset=getId(await saveCore('items',{name:'Muster Einzelgerät',kind:'equipment',
    code:crypto.randomUUID(),inventory_number:crypto.randomUUID()}));
  const path=(location:string,item=material)=>'stock/minimums/'+item+'/'+location;
  function request(route:string,body?:object,method='GET',headers?:Record<string,string>) {
    return handle(new Request(endpoint+'/'+route,{method,headers:{Origin:origin,
      ...(!headers?.Cookie && {Authorization:'Bearer '+writer.token}),
      ...(body && {'Content-Type':'application/json'}),...headers},body:body && JSON.stringify(body)}));
  }
  async function stock() {
    const response=await request('stock');
    expect(response.status).toBe(200);
    const entries=await response.json() as StockBalance[];
    return entries.filter(row=>row.item_id===material);
  }
  function save(location:string,minimum:number|null,expected_revision:string|null,item=material) {
    return request(path(location,item),{minimum,expected_revision},'PATCH');
  }
  const receive=(location_id:string,quantity:number)=>createMovement(
    {action:'receive',item_id:material,location_id,quantity},account.id);
  const journal=()=>rows(db,'SELECT * FROM movements WHERE item_id=$1 ORDER BY id',[material]);
  return {account,reader,source,destination,material,kit,asset,request,stock,save,receive,journal,path};
}

test('Der Mindestbestand schützt den physischen Sollwert je Standort, auch vor der ersten Bewegung',async()=>{
  const desk=await exampleWarehouse();
  await desk.receive(desk.source,5);
  expect(await desk.stock()).toEqual([expect.objectContaining({location_id:desk.source,physical:5,reserved:0,free:5,
    minimum:null,below_minimum:false})]);
  const source=await desk.save(desk.source,5,null);
  expect(source.status).toBe(200);
  expect((await desk.stock())[0]).toMatchObject({physical:5,minimum:5,below_minimum:false});

  const destination=await desk.save(desk.destination,1,null);
  expect(destination.status).toBe(200);
  const targetSetting=await destination.json();
  expect(await desk.stock()).toContainEqual(expect.objectContaining({location_id:desk.destination,physical:0,reserved:0,free:0,
    minimum:1,below_minimum:true}));

  const contact=getId(await saveCore('contacts',{name:'Muster Auftragsservice'}));
  const project=getId(await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact,stage:'confirmed'}));
  const reservation=required(await createReservation({project_id:project,item_id:desk.material,location_id:desk.source,
    quantity:3,starts_at:'2098-04-04T08:00:00Z',ends_at:'2098-04-04T10:00:00Z'}));
  await setReservation(reservation.id,'firm',desk.account.id);
  expect((await desk.stock()).find(row=>row.location_id===desk.source)).toMatchObject({physical:5,free:2,below_minimum:false});

  const transfer=await desk.request('stock/transfers',{item_id:desk.material,source_location_id:desk.source,
    destination_location_id:desk.destination,quantity:1},'POST');
  expect(transfer.status).toBe(201);
  expect(await desk.stock()).toEqual([
    expect.objectContaining({location_id:desk.source,physical:4,reserved:3,free:1,minimum:5,below_minimum:true}),
    expect.objectContaining({location_id:desk.destination,physical:1,reserved:0,free:1,minimum:1,below_minimum:false}),
  ]);
  const before=await desk.journal();
  expect((await desk.save(desk.destination,null,targetSetting.revision)).status).toBe(200);
  expect((await desk.stock()).find(row=>row.location_id===desk.destination)).toMatchObject({physical:1,minimum:null,below_minimum:false});
  expect(await desk.journal()).toEqual(before);
});

test('Änderung und Entfernen prüfen den erwarteten Stand auch nach einer erneuten Anlage',async()=>{
  const desk=await exampleWarehouse();
  expect(await (await desk.request(desk.path(desk.destination))).json()).toEqual({minimum:null,revision:null});

  const requests=await Promise.all([desk.save(desk.destination,5,null),desk.save(desk.destination,7,null)]);
  expect(requests.map(response=>response.status).sort()).toEqual([200,409]);
  const saved=await requests.find(response=>response.status===200)!.json();
  const conflict=await requests.find(response=>response.status===409)!.json();
  expect(conflict).toMatchObject({code:'stock_minimum_conflict',current:saved});
  expect((await desk.save(desk.destination,null,null)).status).toBe(409);

  const removed=await (await desk.save(desk.destination,null,saved.revision)).json();
  expect(removed).toEqual({minimum:null,revision:expect.any(String)});
  expect(removed.revision).not.toBe(saved.revision);
  expect(await desk.stock()).toEqual([]);
  expect((await desk.save(desk.destination,4,null)).status).toBe(409);
  expect((await desk.save(desk.destination,4,removed.revision)).status).toBe(200);
  expect((await desk.save(desk.destination,9,saved.revision)).status).toBe(409);
  expect(await desk.journal()).toEqual([]);
});

test('Lagerort, Artikeltyp, Werte und Schreibrechte bleiben geprüft',async()=>{
  const desk=await exampleWarehouse();
  const path=desk.path(desk.source);
  const readOnly={Authorization:'Bearer '+desk.reader.token};
  expect((await desk.request(path,undefined,'GET',readOnly)).status).toBe(200);
  expect((await desk.request(path,{minimum:1,expected_revision:null},'PATCH',readOnly)).status).toBe(403);
  expect((await desk.request(path,{minimum:null,expected_revision:null},'PATCH',readOnly)).status).toBe(403);
  expect((await desk.request(path,{minimum:1,expected_revision:null},'PATCH',{[expectedAccountHeader]:crypto.randomUUID()})).status).toBe(403);
  for(const amount of [0,-1,1.5,1_000_001]) expect((await desk.save(desk.source,amount,null)).status).toBe(400);
  expect((await desk.request(path,{minimum:1},'PATCH')).status).toBe(400);
  expect((await desk.save(crypto.randomUUID(),1,null)).status).toBe(404);
  expect((await desk.save(desk.source,1,null,crypto.randomUUID())).status).toBe(404);
  expect((await desk.save(desk.source,1,null,desk.asset)).status).toBe(400);
  expect((await desk.save(desk.source,1_000_000,null,desk.kit)).status).toBe(200);
  expect(await (await desk.request(path,undefined,'GET',readOnly)).json()).toEqual({minimum:null,revision:null});

  const member=required(await createAccount({role:'member',name:'Muster Lagermitarbeit',
    email:crypto.randomUUID()+'@example.test',password}));
  const login=await desk.request('login',{email:member.email,password},'POST');
  expect(login.status).toBe(200);
  const cookie=login.headers.getSetCookie().map(entry=>entry.split(';',1)[0]).join('; ');
  const browser={Cookie:cookie,[expectedAccountHeader]:member.id};
  expect((await desk.request(path,{minimum:12,expected_revision:null},'PATCH',browser)).status).toBe(200);
  expect(await (await desk.request(path,undefined,'GET',readOnly)).json()).toMatchObject({minimum:12});
  expect(await desk.journal()).toEqual([]);
});
