import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { createMovement,createReservation,setReservation } from '../src/server/stock';
import { expectedAccountHeader,requestKeyHeader } from '../src/write-headers';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');
const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4294';
const endpoint=origin+'/api/v1';
const password='muster-lager-passwort';

async function session() {
  const email=crypto.randomUUID()+'@example.test';
  const actor=required(await createAccount({role:'member',name:'Muster Lager',email,password}));
  const login=await handle(new Request(endpoint+'/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password}),
  }));
  expect(login.status).toBe(200);
  return {id:actor.id,cookie:login.headers.getSetCookie().map(value=>value.split(';',1)[0]).join('; ')};
}

test('Bewegungsbuchung prüft das erwartete Konto bei Erstsendung und Wiederholung',async()=>{
  const original=await session();
  const switched=await session();
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const project=await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact.id,stage:'confirmed'});
  const place=await saveCore('locations',{name:'Hauptlager '+crypto.randomUUID()});
  const item=await saveCore('items',{name:'Montagekoffer',code:crypto.randomUUID(),kind:'equipment'});
  const now=Date.now();
  await createMovement({action:'receive',item_id:item.id,location_id:place.id,quantity:3},original.id);
  const booking=required(await createReservation({
    project_id:project.id,item_id:item.id,location_id:place.id,quantity:3,
    starts_at:new Date(now-60_000).toISOString(),ends_at:new Date(now+3_600_000).toISOString(),
  }));
  await setReservation(booking.id,'firm');
  await createMovement({action:'issue',reservation_id:booking.id,quantity:3},original.id);

  const firstKey=crypto.randomUUID();
  function submit(cookie:string,account?:string,key=firstKey) {
    return handle(new Request(endpoint+'/movements',{
      method:'POST',headers:{Origin:origin,Cookie:cookie,'Content-Type':'application/json',
        [requestKeyHeader]:key,...(account?{[expectedAccountHeader]:account}:{})},
      body:JSON.stringify({action:'return',reservation_id:booking.id,quantity:1}),
    }));
  }
  const journal=()=>rows<{id:string;actor_id:string}>(db,
    "SELECT id,actor_id FROM movements WHERE reservation_id=$1 AND action='return'",[booking.id]);
  expect((await submit(switched.cookie,original.id)).status).toBe(403);
  expect(await journal()).toEqual([]);
  const first=await submit(original.cookie,original.id);
  expect(first.status).toBe(201);
  const movement=await first.json() as {id:string};
  expect((await submit(switched.cookie,original.id)).status).toBe(403);
  const repeated=await submit(original.cookie,original.id);
  expect(repeated.status).toBe(201);
  expect(await repeated.json()).toEqual(movement);
  expect(await journal()).toEqual([{id:movement.id,actor_id:original.id}]);
  expect((await submit(original.cookie,undefined,crypto.randomUUID())).status).toBe(201);
  expect(await journal()).toHaveLength(2);
});


test('OpenAPI weist das erwartete Konto bei Lagerbewegungen optional aus',async()=>{
  const result=await handle(new Request(endpoint+'/openapi.json'));
  expect(result.status).toBe(200);
  const contract=await result.json() as {paths:Record<string,{post:{parameters:unknown[]}}>};
  expect(contract.paths['/movements'].post.parameters).toEqual([
    expect.objectContaining({name:requestKeyHeader,in:'header',required:false}),
    expect.objectContaining({name:expectedAccountHeader,in:'header',required:false}),
  ]);
});
