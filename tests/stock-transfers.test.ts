import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { createMovement,createReservation,listStock,setReservation } from '../src/server/stock';
import { expectedAccountHeader,requestKeyHeader } from '../src/write-headers';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4294';
const endpoint=origin+'/api/v1';
const password='muster-lager-passwort';
const later='2097-07-12T10:00:00Z';
const midday='2097-07-12T12:00:00Z';
const evening='2097-07-12T18:00:00Z';
const getId=(row:unknown)=>(row as {id:string}).id;

async function createUser(role:'member'|'admin'='member') {
  const email=crypto.randomUUID()+'@example.test';
  return required(await createAccount({role,name:'Muster Lager',email,password}));
}

async function memberCookie(email:string) {
  const login=await handle(new Request(endpoint+'/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password}),
  }));
  expect(login.status).toBe(200);
  return login.headers.getSetCookie().map(cookie=>cookie.split(';',1)[0]).join('; ');
}

async function setupTransfer(kind:'consumable'|'equipment'='consumable',numbered=false) {
  const actor=await createUser('admin');
  const writer=await createToken(actor,{label:'Umlagern',scope:'write'});
  const reader=await createToken(actor,{label:'Lesen',scope:'read'});
  const source=getId(await saveCore('locations',{name:'Hauptlager '+crypto.randomUUID()}));
  const destination=getId(await saveCore('locations',{name:'Werkstatt '+crypto.randomUUID()}));
  const item=getId(await saveCore('items',{name:'Musterartikel',kind,code:crypto.randomUUID(),
    inventory_number:numbered?crypto.randomUUID():null}));
  await createMovement({action:'receive',item_id:item,location_id:source,quantity:numbered?1:4},actor.id);

  function request(path:string,headers:Record<string,string>,body?:object) {
    return handle(new Request(endpoint+path,{method:body?'POST':'GET',
      headers:{Origin:origin,...headers,...(body && {'Content-Type':'application/json'})},body:body && JSON.stringify(body)}));
  }

  function transfer(quantity:number,{target=destination,key=crypto.randomUUID(),token=writer.token,cookie,account}:{
    target?:string;key?:string;token?:string;cookie?:string;account?:string;
  }={}) {
    return request('/stock/transfers',{
      ...(cookie?{Cookie:cookie}:{Authorization:'Bearer '+token}),[requestKeyHeader]:key,
      ...(account?{[expectedAccountHeader]:account}:{}),
    },{item_id:item,source_location_id:source,destination_location_id:target,quantity});
  }

  async function reserve(quantity:number,starts_at=later,ends_at=midday,location_id=source) {
    const contact=getId(await saveCore('contacts',{name:'Muster Auftragsservice'}));
    const project=getId(await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact,stage:'confirmed'}));
    return getId(await createReservation({project_id:project,item_id:item,location_id,quantity,starts_at,ends_at}));
  }

  const balances=async()=>Object.fromEntries((await listStock()).filter(row=>row.item_id===item).map(row=>[row.location_id,row.physical]));
  const journal=()=>rows<{id:string;action:string;location_id:string;transfer_id:string;actor_id:string;quantity:number;booked_at:string;project_id:null;reservation_id:null}>(db,
    "SELECT *,created_at::text AS booked_at FROM movements WHERE item_id=$1 AND action IN ('transfer_out','transfer_in') ORDER BY action",[item]);
  return {actor,reader,writer,source,destination,item,request,transfer,reserve,balances,journal};
}

test('Eine Umlagerung bucht ein sichtbares Paar und bestätigt dieselben IDs beim erneuten Senden',async()=>{
  const desk=await setupTransfer();
  await createMovement({action:'receive',item_id:desk.item,location_id:desk.destination,quantity:2},desk.actor.id);
  const key=crypto.randomUUID();
  const response=await desk.transfer(3,{key});
  expect(response.status).toBe(201);
  const result=await response.json();
  expect(result).toEqual({transfer_id:expect.any(String),outgoing_id:expect.any(String),incoming_id:expect.any(String)});
  expect(await desk.balances()).toEqual({[desk.source]:1,[desk.destination]:5});
  const journal=await desk.journal();
  expect(journal).toEqual([
    expect.objectContaining({id:result.incoming_id,transfer_id:result.transfer_id,action:'transfer_in',
      location_id:desk.destination,quantity:3,actor_id:desk.actor.id,project_id:null,reservation_id:null}),
    expect.objectContaining({id:result.outgoing_id,transfer_id:result.transfer_id,action:'transfer_out',
      location_id:desk.source,quantity:3,actor_id:desk.actor.id,project_id:null,reservation_id:null}),
  ]);
  expect(journal[0].booked_at).toEqual(journal[1].booked_at);
  const ledger=await (await desk.request('/movements?limit=200',{Authorization:'Bearer '+desk.reader.token})).json();
  expect(ledger).toContainEqual(expect.objectContaining({id:result.outgoing_id,transfer_location_id:desk.destination}));
  expect(ledger).toContainEqual(expect.objectContaining({id:result.incoming_id,transfer_location_id:desk.source}));
  expect(await (await desk.transfer(3,{key})).json()).toEqual(result);
  expect((await desk.transfer(2,{key})).status).toBe(409);
  const third=getId(await saveCore('locations',{name:'Drittes Lager '+crypto.randomUUID()}));
  expect((await desk.transfer(3,{key,target:third})).status).toBe(409);
  expect(await desk.journal()).toEqual(journal);
});

test('Geräte schützen die größte gleichzeitige Festbuchung am Quellort, Verbrauchsmaterial alle offenen Mengen',async()=>{
  const equipment=await setupTransfer('equipment');
  await setReservation(await equipment.reserve(2),'firm',equipment.actor.id);
  await setReservation(await equipment.reserve(3,midday,evening),'firm',equipment.actor.id);
  expect((await equipment.transfer(2)).status).toBe(409);
  expect((await equipment.transfer(1)).status).toBe(201);
  expect(await equipment.balances()).toEqual({[equipment.source]:3,[equipment.destination]:1});

  const material=await setupTransfer();
  await setReservation(await material.reserve(1),'firm',material.actor.id);
  await setReservation(await material.reserve(2,midday,evening),'firm',material.actor.id);
  expect((await material.transfer(2)).status).toBe(409);
  expect((await material.transfer(1)).status).toBe(201);
  expect(await material.balances()).toEqual({[material.source]:3,[material.destination]:1});
});

test('Inventarisiertes Einzelgerät bleibt am Ziel buchbar und kann ausgegeben nicht umgelagert werden',async()=>{
  const desk=await setupTransfer('equipment',true);
  expect((await desk.transfer(2)).status).toBe(409);
  expect((await desk.transfer(1,{target:desk.source})).status).toBe(400);
  expect((await desk.transfer(1,{target:crypto.randomUUID()})).status).toBe(404);
  expect(await desk.journal()).toEqual([]);

  const now=Date.now();
  const reservation=await desk.reserve(1,new Date(now-60_000).toISOString(),new Date(now+60_000).toISOString());
  await setReservation(reservation,'firm',desk.actor.id);
  await createMovement({action:'issue',reservation_id:reservation,quantity:1},desk.actor.id);
  expect((await desk.transfer(1)).status).toBe(409);
  await createMovement({action:'return',reservation_id:reservation,quantity:1},desk.actor.id);
  await setReservation(reservation,'released',desk.actor.id);
  expect((await desk.transfer(1)).status).toBe(201);
  await setReservation(await desk.reserve(1,later,midday,desk.destination),'firm',desk.actor.id);
  expect(await desk.balances()).toEqual({[desk.source]:0,[desk.destination]:1});
});

test('Konkurrierende Änderungen können denselben Quellbestand nur einmal binden',async()=>{
  const desk=await setupTransfer();
  const reservation=await desk.reserve(4);
  const [movement,booking]=await Promise.allSettled([desk.transfer(3),setReservation(reservation,'firm',desk.actor.id)]);
  expect(movement.status).toBe('fulfilled');
  if(movement.status!=='fulfilled') return;
  expect(movement.value.status).toBe(booking.status==='fulfilled'?409:201);
  expect(await desk.journal()).toHaveLength(booking.status==='fulfilled'?0:2);

  const repeated=await setupTransfer();
  const results=await Promise.all([repeated.transfer(3),repeated.transfer(3)]);
  expect(results.map(response=>response.status).sort()).toEqual([201,409]);
  expect(await repeated.journal()).toHaveLength(2);
  expect(await repeated.balances()).toEqual({[repeated.source]:1,[repeated.destination]:3});
});

test('Ein Fehler am Zugang rollt das Buchungspaar und den Beleg zurück',async()=>{
  const desk=await setupTransfer();
  const suffix=crypto.randomUUID().replaceAll('-','');
  const functionName='reject_test_transfer_'+suffix;
  const trigger='reject_transfer_'+suffix;
  await db.unsafe(`CREATE FUNCTION ${functionName}() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF NEW.action='transfer_in' AND NEW.item_id='${desk.item}' THEN RAISE EXCEPTION 'synthetischer Zugangfehler'; END IF;
      RETURN NEW;
    END $$`);
  await db.unsafe(`CREATE TRIGGER ${trigger} BEFORE INSERT ON movements FOR EACH ROW EXECUTE FUNCTION ${functionName}()`);
  const key=crypto.randomUUID();
  try {
    expect((await desk.transfer(3,{key})).status).toBe(500);
    expect(await desk.journal()).toEqual([]);
    expect(await desk.balances()).toEqual({[desk.source]:4});
    expect(await rows(db,'SELECT operation FROM stock_write_requests WHERE actor_id=$1 AND request_key=$2',[desk.actor.id,key])).toEqual([]);
  } finally {
    await db.unsafe(`DROP TRIGGER ${trigger} ON movements`);
    await db.unsafe(`DROP FUNCTION ${functionName}()`);
  }
  expect((await desk.transfer(3,{key})).status).toBe(201);
});

test('Ein überfülltes Ziellager lehnt den Zugang ab und bleibt lesbar',async()=>{
  const desk=await setupTransfer();
  await db.unsafe(`INSERT INTO movements (item_id,location_id,actor_id,action,quantity)
    SELECT $1,$2,$3,'receive',CASE WHEN position=2148 THEN 483647 ELSE 1000000 END
    FROM generate_series(1,2148) AS position`,[desk.item,desk.destination,desk.actor.id]);
  expect((await desk.transfer(1)).status).toBe(409);
  expect(await desk.journal()).toEqual([]);
  expect(await desk.balances()).toEqual({[desk.source]:4,[desk.destination]:2_147_483_647});
});

test('Eine Umlagerung bindet einen Browser-Versuch an das ursprüngliche Konto',async()=>{
  const desk=await setupTransfer();
  const member=await createUser();
  const other=await createUser();
  const key=crypto.randomUUID();
  const original=await memberCookie(member.email);
  const switched=await memberCookie(other.email);
  expect((await desk.transfer(1,{token:desk.reader.token})).status).toBe(403);
  expect((await desk.transfer(1,{key,cookie:switched,account:member.id})).status).toBe(403);
  expect(await desk.journal()).toEqual([]);

  const confirmed=await desk.transfer(1,{key,cookie:original,account:member.id});
  expect(confirmed.status).toBe(201);
  const result=await confirmed.json();
  expect((await desk.transfer(1,{key,cookie:switched,account:member.id})).status).toBe(403);
  expect(await (await desk.transfer(1,{key,cookie:original,account:member.id})).json()).toEqual(result);
  expect((await desk.journal()).map(row=>row.actor_id)).toEqual([member.id,member.id]);
});
