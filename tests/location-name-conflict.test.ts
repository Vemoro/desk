import { expect,test } from 'bun:test';
import type { StockBalance } from '../src/server/stock-minimum-contracts';

if(!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const {handle}=await import('../src/server/api');
const {createAccount,createToken}=await import('../src/server/auth');
const {saveCore}=await import('../src/server/core');
const {db,first}=await import('../src/server/db');
const {required}=await import('../src/server/errors');

const origin=process.env.DESK_ORIGIN || 'http://desk.local';
const password='muster-test-passwort';

function request(path:string,headers:Record<string,string>={},method='GET',body?:object) {
  return handle(new Request(origin+'/api/v1'+path,{
    method,headers:{Origin:origin,...headers,...(body && {'Content-Type':'application/json'})},
    body:body && JSON.stringify(body),
  }));
}

async function saved(response:Response,id:string,name:string) {
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({id,name});
}

async function conflicted(response:Response,current_name:string) {
  expect(response.status).toBe(409);
  const conflict=await response.json();
  expect(conflict).toMatchObject({error:expect.any(String),code:'location_name_conflict',current_name});
  return conflict;
}

const stored=(id:string)=>first<{name:string;version:string}>(db,
  'SELECT name,xmin::text AS version FROM locations WHERE id=$1',[id]);

async function withLocation(run:(fixture:{
  id:string; name:string; suffix:string; actorId:string;
  headers:(scope?:'read'|'write')=>Promise<{Authorization:string}>;
  patch:(body:object,headers?:Record<string,string>)=>Promise<Response>;
})=>Promise<void>) {
  const suffix=crypto.randomUUID();
  const name='Werkstatt '+suffix;
  const actor=required(await createAccount({email:suffix+'@example.test',name:'Muster Lager',role:'admin',password}));
  const location=await saveCore('locations',{name});
  const headers=async (scope:'read'|'write'='write')=>({
    Authorization:'Bearer '+(await createToken(actor,{label:'Muster Lagerprüfung',scope})).token,
  });
  const patch=(body:object,auth?:Record<string,string>)=>request('/locations/'+location.id,auth,'PATCH',body);
  try {
    await run({id:location.id,name,suffix,actorId:actor.id,headers,patch});
  } finally {
    await db.unsafe('DELETE FROM locations WHERE id=$1',[location.id]);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[actor.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
}

test('Zwei überlappende bedingte Lagerort-PATCHes speichern genau einen Namen',()=>withLocation(async ({id,name,headers,patch})=>{
  const [firstWriter,secondWriter]=await Promise.all([headers(),headers()]);
  const names=[name+' Westflügel',name+' Erdgeschoss'];
  const locked=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  const locking=db.begin(async transaction=>{
    const locker=required(await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid'));
    await transaction.unsafe('SELECT id FROM locations WHERE id=$1 FOR UPDATE',[id]);
    locked.resolve(locker.pid);
    await release.promise;
  });
  const pending:Promise<Response>[]=[];
  try {
    const locker=await Promise.race([locked.promise,locking.then(()=>{throw new Error('Testsperre vorzeitig beendet.');})]);
    const finished:number[]=[];
    for(const [index,writer] of [firstWriter,secondWriter].entries()) {
      pending.push(patch({name:names[index],expected_name:name},writer).then(response=>{
        finished.push(response.status);
        return response;
      }));
    }

    // Der zweite Aufruf kann auf die Transaktion des ersten wartenden Aufrufs warten.
    // Die Sperrkette muss beide Aufrufe enthalten, bevor die Testsperre frei wird.
    let waiting=0;
    for(let attempt=0;attempt<80 && waiting!==2;attempt++) {
      if(finished.length) throw new Error('PATCH endete vor Freigabe der Testsperre mit HTTP '+finished.join(', ')+'.');
      const state=required(await first<{waiting:number}>(db,`WITH RECURSIVE blocked(pid) AS (
        SELECT $1::integer
        UNION
        SELECT activity.pid FROM pg_stat_activity activity JOIN blocked
          ON blocked.pid=ANY(pg_blocking_pids(activity.pid))
        WHERE activity.datname=current_database() AND activity.wait_event_type='Lock'
      ) SELECT count(*)::integer - 1 AS waiting FROM blocked`,[locker]));
      waiting=state.waiting;
      if(waiting!==2) await Bun.sleep(20);
    }
    expect(waiting).toBe(2);
    release.resolve();
    await locking;

    const responses=await Promise.all(pending);
    expect(responses.map(response=>response.status).sort()).toEqual([200,409]);
    const winner=responses.findIndex(response=>response.status===200);
    await saved(responses[winner],id,names[winner]);
    await conflicted(responses[1-winner],names[winner]);
    await saved(await request('/locations/'+id,firstWriter),id,names[winner]);
  } finally {
    release.resolve();
    await Promise.allSettled([locking,...pending]);
  }
}),10_000);

test('Eine verlorene Erfolgsantwort führt bei Wiederholung zu keinem weiteren Schreiben',()=>withLocation(async ({id,name,headers,patch})=>{
  const writer=await headers();
  const desired=name+' Westflügel';
  const input={name:desired,expected_name:name};
  expect((await patch(input,writer)).status).toBe(200);
  const afterFirstWrite=await stored(id);
  expect(afterFirstWrite).toMatchObject({name:desired});
  await saved(await patch(input,writer),id,desired);
  expect(await stored(id)).toEqual(afterFirstWrite);

  const newest=name+' Erdgeschoss';
  await saved(await patch({name:newest,expected_name:desired},writer),id,newest);
  const afterSecondWrite=await stored(id);
  await conflicted(await patch(input,writer),newest);
  expect(await stored(id)).toEqual(afterSecondWrite);
  await saved(await request('/locations/'+id,writer),id,newest);
}));

test('Mitgliedssitzung und bisheriger Schreib-Token können umbenennen, Lese-Token und unangemeldete Aufrufe erhalten keinen Zugriff',()=>withLocation(async ({id,name,headers,patch})=>{
  const [writer,reader]=await Promise.all([headers(),headers('read')]);
  const desired=name+' Westflügel';
  const input={name:desired,expected_name:name};
  expect((await patch(input)).status).toBe(401);
  expect((await patch(input,reader)).status).toBe(403);
  await saved(await request('/locations/'+id,reader),id,name);
  await saved(await patch({name:desired},writer),id,desired);
  await saved(await patch({},writer),id,desired);
  expect((await request('/locations/'+crypto.randomUUID(),writer,'PATCH',input)).status).toBe(404);

  const member=required(await createAccount({email:crypto.randomUUID()+'@example.test',name:'Muster Teammitglied',role:'member',password}));
  try {
    const login=await request('/login',{},'POST',{email:member.email,password});
    expect(login.status).toBe(200);
    const cookie=login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value));
    if(!cookie) throw new Error('Sitzungscookie fehlt.');
    await saved(await patch({name,expected_name:desired},{Cookie:cookie.split(';')[0]}),id,name);
  } finally {
    await db.unsafe('DELETE FROM users WHERE id=$1',[member.id]);
  }
}));

test('Ungültige Eingabe, vergebener Name und geänderter Name ergeben verschiedene Lagerortfehler',()=>withLocation(async ({id,name,headers,patch})=>{
  const writer=await headers();
  const occupiedName=name+' Außenlager';
  const occupied=await saveCore('locations',{name:occupiedName});
  try {
    const before=await stored(id);
    for(const input of [
      {name:' ',expected_name:name},
      {expected_name:name},
      ...[null,42,'',{}].map(expected_name=>({name:name+' Westflügel',expected_name})),
    ]) {
      const invalid=await patch(input,writer);
      expect(invalid.status).toBe(400);
      expect(await invalid.json()).toMatchObject({code:'invalid_input'});
    }
    const duplicate=await patch({name:occupiedName,expected_name:name},writer);
    expect(duplicate.status).toBe(409);
    const duplicateError=await duplicate.json();
    const conflict=await conflicted(await patch({name:occupiedName,expected_name:'Veralteter Name'},writer),name);
    expect(duplicateError.code).not.toBe(conflict.code);
    expect(duplicateError.error).not.toBe(conflict.error);
    expect(await stored(id)).toEqual(before);
    await saved(await request('/locations/'+occupied.id,writer),occupied.id,occupiedName);
  } finally {
    await db.unsafe('DELETE FROM locations WHERE id=$1',[occupied.id]);
  }
}));

test('Umbenennen erhält Lagerort-ID, Bestand, Reservierung und Bewegung',()=>withLocation(async ({id,name,suffix,actorId,headers,patch})=>{
  const writer=await headers();
  const [contact,project,item,reservation,movement]=Array.from({length:5},()=>crypto.randomUUID());
  try {
    await db.begin(async transaction=>{
      await transaction.unsafe("INSERT INTO contacts(id,name) VALUES($1,'Muster Auftragsservice')",[contact]);
      await transaction.unsafe("INSERT INTO projects(id,name,contact_id) VALUES($1,'Muster Westflügel',$2)",[project,contact]);
      await transaction.unsafe("INSERT INTO items(id,name,code,kind) VALUES($1,'Musterartikel',$2,'consumable')",[item,suffix]);
      await transaction.unsafe(`INSERT INTO reservations(id,project_id,item_id,location_id,quantity,starts_at,ends_at,status)
        VALUES($1,$2,$3,$4,3,'2032-05-17T08:00:00Z','2032-05-17T18:00:00Z','firm')`,[reservation,project,item,id]);
      await transaction.unsafe(`INSERT INTO movements(id,item_id,location_id,actor_id,action,quantity)
        VALUES($1,$2,$3,$4,'receive',8)`,[movement,item,id,actorId]);
    });
    const stock=async ()=>{
      const response=await request('/stock',writer);
      expect(response.status).toBe(200);
      const entries=await response.json() as StockBalance[];
      return entries.find(row=>row.location_id===id);
    };
    const booking=()=>first(db,'SELECT * FROM reservations WHERE id=$1',[reservation]);
    const receipt=()=>first(db,'SELECT * FROM movements WHERE id=$1',[movement]);
    const [beforeStock,beforeBooking,beforeReceipt]=await Promise.all([stock(),booking(),receipt()]);
    expect(beforeStock).toEqual({item_id:item,location_id:id,physical:8,reserved:3,free:5,minimum:null,below_minimum:false});
    expect(beforeBooking).toMatchObject({id:reservation,location_id:id});
    expect(beforeReceipt).toMatchObject({id:movement,location_id:id});

    await saved(await patch({name:name+' Westflügel',expected_name:name},writer),id,name+' Westflügel');
    expect(await Promise.all([stock(),booking(),receipt()])).toEqual([beforeStock,beforeBooking,beforeReceipt]);
  } finally {
    await db.unsafe('DELETE FROM movements WHERE id=$1',[movement]);
    await db.unsafe('DELETE FROM reservations WHERE id=$1',[reservation]);
    await db.unsafe('DELETE FROM items WHERE id=$1',[item]);
    await db.unsafe('DELETE FROM projects WHERE id=$1',[project]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact]);
  }
}));
