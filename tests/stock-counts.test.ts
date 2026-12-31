import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { lockPlanning,saveCore } from '../src/server/core';
import { db,first,rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { migrationFiles,migrationsDirectory } from '../src/server/migration-files';
import type { StockBalance } from '../src/server/stock-minimum-contracts';
import { expectedAccountHeader,requestKeyHeader } from '../src/write-headers';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4294';
const endpoint=origin+'/api/v1';
const password='muster-lager-passwort';
const maxCount=2_147_483_647;
const reason='Vor der Büroinstallation nachgezählt';
type CountState={physical:number;revision:string};
type CountReceipt={id:string;movement_id:string|null};

async function user(role:'admin'|'member') {
  return required(await createAccount({role,name:'Muster Lager',email:crypto.randomUUID()+'@example.test',password}));
}

async function body<T=unknown>(response:Response,status=200):Promise<T> {
  const data=await response.json();
  expect(response.status,JSON.stringify(data)).toBe(status);
  return data as T;
}

async function warehouse(kind:'consumable'|'equipment'='consumable') {
  const actor=await user('admin');
  const writer=await createToken(actor,{label:'Bestandsabgleich',scope:'write'});
  const source=(await saveCore('locations',{name:'Hauptlager '+crypto.randomUUID()})).id;
  const destination=(await saveCore('locations',{name:'Werkstatt '+crypto.randomUUID()})).id;
  const item=(await saveCore('items',{name:'Muster Kabelbinder',kind,code:crypto.randomUUID()})).id;
  const path=(location=source,article=item)=>'/stock/counts/'+article+'/'+location;

  function request(route:string,method='GET',input?:object,headers?:Record<string,string>) {
    return handle(new Request(endpoint+route,{method,headers:{Origin:origin,
      ...(!headers?.Cookie && {Authorization:'Bearer '+writer.token}),
      ...(input && {'Content-Type':'application/json'}),...headers},body:input && JSON.stringify(input)}));
  }

  const read=(location=source)=>request(path(location)).then(response=>body<CountState>(response));
  const submit=(expected_revision:string,counted:number,{location=source,note=reason,key=crypto.randomUUID(),headers}:{
    location?:string;note?:string;key?:string;headers?:Record<string,string>;
  }={})=>request(path(location),'POST',{expected_revision,counted,reason:note},{[requestKeyHeader]:key,...headers});
  const history=(location=source,page='')=>request(path(location)+'/history'+page)
    .then(response=>body<CountReceipt[]>(response));
  const stock=()=>request('/stock').then(response=>body<StockBalance[]>(response))
    .then(entries=>entries.filter(row=>row.item_id===item));
  const receive=(quantity:number,location_id=source)=>request('/movements','POST',{action:'receive',item_id:item,location_id,quantity});
  const movement=(action:'consume'|'issue'|'return',reservation_id:string,quantity=1)=>
    request('/movements','POST',{action,reservation_id,quantity});
  const correct=(id:string,quantity:number)=>request('/movements/'+id+'/corrections','POST',{quantity,reason:'Musterbuchung korrigiert'});
  const transfer=(quantity:number)=>request('/stock/transfers','POST',{
    item_id:item,source_location_id:source,destination_location_id:destination,quantity,
  });
  const setFirm=(id:string)=>request('/reservations/'+id,'PATCH',{status:'firm'});
  const journal=()=>rows(db,'SELECT * FROM movements WHERE item_id=$1 ORDER BY id',[item]);
  const receipts=(key:string)=>rows(db,'SELECT * FROM stock_write_requests WHERE actor_id=$1 AND request_key=$2',[actor.id,key]);

  async function reserve(quantity:number,starts_at='2097-07-12T10:00:00Z',ends_at='2097-07-12T12:00:00Z') {
    const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
    const project=await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact.id,stage:'confirmed'});
    return (await body<{id:string}>(await request('/reservations','POST',{
      item_id:item,location_id:source,project_id:project.id,quantity,starts_at,ends_at,
    }),201)).id;
  }

  return {actor,item,source,destination,path,request,read,submit,history,stock,receive,movement,correct,transfer,setFirm,
    journal,receipts,reserve};
}

async function conflict(response:Response,current:CountState) {
  expect(await body(response,409)).toEqual({error:expect.any(String),code:'stock_count_conflict',current});
}

test('Zählverlauf und Journal zeigen Minder- und Mehrbestand am gezählten Ort mit derselben Zählungs-ID',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  await body(await desk.receive(4,desk.destination),201);
  const original=await desk.read();
  expect(original).toEqual({physical:10,revision:expect.any(String)});
  const other=await desk.read(desk.destination);
  const decrease=await body<CountReceipt>(await desk.submit(original.revision,8),201);
  expect(decrease).toEqual({id:expect.any(String),movement_id:expect.any(String)});
  const afterDecrease=await desk.read();
  expect(afterDecrease.physical).toBe(8);
  expect(afterDecrease.revision).not.toBe(original.revision);
  const increase=await body<CountReceipt>(await desk.submit(afterDecrease.revision,12,{note:'Zweite Zählung'}),201);
  expect(increase).toEqual({id:expect.any(String),movement_id:expect.any(String)});
  expect((await desk.read()).physical).toBe(12);
  expect(await desk.read(desk.destination)).toEqual(other);
  expect(await desk.stock()).toEqual(expect.arrayContaining([
    expect.objectContaining({location_id:desk.source,physical:12}),
    expect.objectContaining({location_id:desk.destination,physical:4}),
  ]));

  const common={item_id:desk.item,location_id:desk.source,actor_id:desk.actor.id,created_at:expect.any(String)};
  const firstCount={...common,...decrease,physical:10,counted:8,reason};
  const secondCount={...common,...increase,physical:8,counted:12,reason:'Zweite Zählung'};
  expect(await desk.history()).toEqual([secondCount,firstCount]);
  expect(await desk.history(desk.source,'?limit=1&offset=0')).toEqual([secondCount]);
  expect(await desk.history(desk.source,'?limit=1&offset=1')).toEqual([firstCount]);
  expect(await desk.history(desk.source,'?limit=1&offset=2')).toEqual([]);
  expect(await desk.history(desk.destination)).toEqual([]);
  const detail=await body<{created_at:string}>(await desk.request('/stock/counts/'+decrease.id));
  expect(detail).toEqual(firstCount);
  expect(Number.isFinite(Date.parse(detail.created_at))).toBe(true);

  const movements=await body<{item_id:string}[]>(await desk.request('/movements?limit=200'));
  const movementFields={item_id:desk.item,location_id:desk.source,actor_id:desk.actor.id,project_id:null,
    reservation_id:null,corrects_movement_id:null,correction_reason:null,delivery_reference:null};
  expect(movements.filter(row=>row.item_id===desk.item)).toEqual([
    expect.objectContaining({...movementFields,id:increase.movement_id,stock_count_id:increase.id,action:'count_increase',quantity:4}),
    expect.objectContaining({...movementFields,id:decrease.movement_id,stock_count_id:decrease.id,action:'count_decrease',quantity:2}),
    expect.objectContaining({action:'receive',quantity:4,location_id:desk.destination}),
    expect.objectContaining({action:'receive',quantity:10,location_id:desk.source}),
  ]);
});

test('Cursor setzt den Zählverlauf trotz späterer Zählung in stabiler Reihenfolge fort',async()=>{
  const desk=await warehouse();
  const ids:string[]=[];
  async function count(number:number,location=desk.source) {
    const current=await desk.read(location);
    const receipt=await body<CountReceipt>(await desk.submit(current.revision,0,{location,note:'Musterzählung '+number}),201);
    return receipt.id;
  }
  for(let number=1;number<=22;number++) {
    const id=await count(number);
    ids.push(id);
    const timestamp=number===13 ? '2026-01-09T10:12:00.000002Z'
      : number===11 || number===12 ? '2026-01-09T10:12:00.000001Z'
      : `2026-01-09T10:${String(number).padStart(2,'0')}:00Z`;
    await db.unsafe('UPDATE stock_counts SET created_at=$2 WHERE id=$1',[id,timestamp]);
  }
  const cursorPage=(anchor:string,limit=10)=>desk.history(desk.source,`?limit=${limit}&cursor=${anchor}`).then(entries=>entries.map(entry=>entry.id));
  const first=await cursorPage('start');
  expect(first).toEqual(ids.slice(12).reverse());
  const added=await count(23);
  const middle=await cursorPage(first.at(-1)!);
  const [firstTie,secondTie]=ids.slice(10,12).sort();
  expect(middle).toEqual([firstTie,secondTie,...ids.slice(2,10).reverse()]);
  expect(await cursorPage(first.at(-1)!,1)).toEqual([firstTie]);
  expect(await cursorPage(firstTie,1)).toEqual([secondTie]);
  expect(await cursorPage(middle.at(-1)!)).toEqual(ids.slice(0,2).reverse());
  expect(await cursorPage(first.at(-1)!)).toEqual(middle);
  expect((await cursorPage('start'))[0]).toBe(added);
  expect((await desk.history(desk.source,'?limit=10&offset=10')).map(entry=>entry.id)).toEqual([first.at(-1)!,...middle.slice(0,9)]);

  const otherPlace=await count(1,desk.destination);
  const otherArticle=(await saveCore('items',{name:'Muster Draht',kind:'consumable',code:crypto.randomUUID()})).id;
  for(const cursor of [otherPlace,crypto.randomUUID(),'ungültig']) {
    await body(await desk.request(desk.path()+'/history?cursor='+encodeURIComponent(cursor)),400);
  }
  await body(await desk.request(desk.path(desk.source,otherArticle)+'/history?cursor='+first[0]),400);
  await body(await desk.request(desk.path()+'/history?cursor=start&offset=1'),400);
});

test('Eine leere Zählung erhält eine Revision und erscheint auch ohne Bestandszeile im Verlauf',async()=>{
  const desk=await warehouse();
  const empty=await desk.read();
  expect(empty).toEqual({physical:0,revision:expect.any(String)});
  expect(await desk.stock()).toEqual([]);
  const key=crypto.randomUUID();
  const zero=await body<CountReceipt>(await desk.submit(empty.revision,0,{key}),201);
  expect(zero).toEqual({id:expect.any(String),movement_id:null});
  expect(await desk.history()).toEqual([expect.objectContaining({...zero,physical:0,counted:0,reason})]);
  expect(await desk.stock()).toEqual([]);
  expect(await desk.journal()).toEqual([]);
  const counted=await desk.read();
  expect(counted.physical).toBe(0);
  expect(counted.revision).not.toBe(empty.revision);
  await conflict(await desk.submit(empty.revision,1),counted);

  await body(await desk.submit(counted.revision,5),201);
  expect(await desk.stock()).toEqual([expect.objectContaining({location_id:desk.source,physical:5})]);
  expect(await desk.journal()).toEqual([expect.objectContaining({action:'count_increase',quantity:5})]);
  expect(await body(await desk.submit(empty.revision,0,{key}),201)).toEqual(zero);
  expect(await desk.history()).toHaveLength(2);
});

test('Eigenes Paar prüft Zugänge, Umlagerungen und vollständig saldierte Bewegungen gegen die Revision',async()=>{
  const desk=await warehouse();
  const initial=await desk.read();
  await body(await desk.receive(1,desk.destination),201);
  expect(await desk.read()).toEqual(initial);
  const otherItem=(await saveCore('items',{name:'Muster Klebeband',kind:'consumable',code:crypto.randomUUID()})).id;
  await body(await desk.request('/movements','POST',{action:'receive',item_id:otherItem,location_id:desk.source,quantity:1}),201);
  expect(await desk.read()).toEqual(initial);
  await body(await desk.submit(initial.revision,5),201);

  const afterCount=await desk.read();
  await body(await desk.receive(2),201);
  const afterReceive=await desk.read();
  expect(afterReceive.physical).toBe(7);
  await conflict(await desk.submit(afterCount.revision,3),afterReceive);

  const targetBefore=await desk.read(desk.destination);
  await body(await desk.transfer(1),201);
  const afterTransfer=await desk.read();
  const targetAfter=await desk.read(desk.destination);
  expect(afterTransfer.physical).toBe(6);
  expect(targetAfter.physical).toBe(2);
  await conflict(await desk.submit(afterReceive.revision,4),afterTransfer);
  await conflict(await desk.submit(targetBefore.revision,4,{location:desk.destination}),targetAfter);

  const receipt=await body<{id:string}>(await desk.receive(2),201);
  await body(await desk.correct(receipt.id,2),201);
  const afterCorrection=await desk.read();
  expect(afterCorrection.physical).toBe(afterTransfer.physical);
  expect(afterCorrection.revision).not.toBe(afterTransfer.revision);
  await conflict(await desk.submit(afterTransfer.revision,3),afterCorrection);
  expect(await desk.history()).toHaveLength(1);
  expect(await desk.history(desk.destination)).toEqual([]);
});

test('Eine wartende Zählung liest den Buchstand nach Freigabe der Planungssperre erneut',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  const initial=await desk.read();
  const key=crypto.randomUUID();
  let pending:Promise<Response>|undefined;
  try {
    await db.begin(async transaction=>{
      await lockPlanning(transaction);
      pending=desk.submit(initial.revision,8,{key});
      for(let attempt=0;attempt<100;attempt++) {
        const waiting=await first(transaction,`SELECT 1 FROM pg_locks WHERE locktype='advisory'
          AND classid=0 AND objid=61274 AND objsubid=1 AND NOT granted
          AND pg_backend_pid()=ANY(pg_blocking_pids(pid))`);
        if(waiting) {
          await transaction.unsafe(`INSERT INTO movements(item_id,location_id,actor_id,action,quantity)
            VALUES($1,$2,$3,'receive',2)`,[desk.item,desk.source,desk.actor.id]);
          return;
        }
        await Bun.sleep(15);
      }
      throw new Error('Die Bestätigung hat nicht auf die Planungssperre gewartet.');
    });
    const current=await desk.read();
    expect(current.physical).toBe(12);
    await conflict(await required(pending),current);
    expect(await desk.history()).toEqual([]);
    expect(await desk.receipts(key)).toEqual([]);
    expect(await desk.journal()).toHaveLength(2);
  } finally {
    await pending?.catch(()=>{});
  }
});

test('Derselbe Vorgangsschlüssel liefert die ursprüngliche Zählung und weist abweichende Nutzdaten ab',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  const initial=await desk.read();
  const key=crypto.randomUUID();
  const options={key,headers:{[expectedAccountHeader]:desk.actor.id}};
  const first=await body<CountReceipt>(await desk.submit(initial.revision,8,options),201);
  expect(first).toEqual({id:expect.any(String),movement_id:expect.any(String)});
  const changed=await desk.read();
  expect(changed.physical).toBe(8);
  expect(await body(await desk.submit(initial.revision,8,options),201)).toEqual(first);
  for(const retry of [
    () => desk.submit(initial.revision,9,options),
    () => desk.submit(initial.revision,8,{...options,note:'Andere Begründung'}),
    () => desk.submit(changed.revision,8,options),
    () => desk.submit(initial.revision,8,{...options,location:desk.destination}),
  ]) {
    const error=await body<{error:string;code?:string}>(await retry(),409);
    expect(error.error).toEqual(expect.any(String));
    expect(error.code).not.toBe('stock_count_conflict');
  }
  expect(await desk.read()).toEqual(changed);
  expect(await desk.history()).toHaveLength(1);
  expect(await desk.history(desk.destination)).toEqual([]);
  expect(await desk.journal()).toHaveLength(2);
  expect(await desk.receipts(key)).toHaveLength(1);
});

test('Zwei Bestätigungen mit verschiedenen Schlüsseln schreiben höchstens eine Zählung',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  const initial=await desk.read();
  const keys=[crypto.randomUUID(),crypto.randomUUID()];
  const responses=await Promise.all(keys.map((key,index)=>desk.submit(initial.revision,8+index,{key})));
  expect(responses.map(response=>response.status).sort()).toEqual([201,409]);
  const winner=responses.findIndex(response=>response.status===201);
  const stored=await body<CountReceipt>(responses[winner],201);
  const current=await desk.read();
  expect(current.physical).toBe(8+winner);
  await conflict(responses[1-winner],current);
  expect(await desk.history()).toEqual([expect.objectContaining({...stored,physical:10,counted:current.physical})]);
  expect(await desk.journal()).toHaveLength(2);
  expect(await desk.receipts(keys[winner])).toHaveLength(1);
  expect(await desk.receipts(keys[1-winner])).toEqual([]);
});

test('Bestandsminderung erhält offene Verbrauchsmengen und die höchste gleichzeitige Gerätereservierung',async()=>{
  for(const kind of ['equipment','consumable'] as const) {
    const desk=await warehouse(kind);
    await body(await desk.receive(10),201);
    // Keep active bookings short so other tests can query an unrelated week.
    const now=Date.now();
    const starts=new Date(now-3_600_000).toISOString();
    const changeover=new Date(now+3_600_000).toISOString();
    const ends=new Date(now+7_200_000).toISOString();
    const firstBooking=await desk.reserve(3,starts,changeover);
    const nextBooking=await desk.reserve(5,changeover,ends);
    await body(await desk.setFirm(firstBooking));
    await body(await desk.setFirm(nextBooking));
    const state=await desk.read();
    const minimum=kind==='equipment'?5:8;
    expect(await body(await desk.submit(state.revision,minimum-1),409))
      .toMatchObject({code:'stock_count_capacity'});
    expect(await desk.read()).toEqual(state);
    expect(await desk.journal()).toHaveLength(1);
    expect(await desk.history()).toEqual([]);
    await body(await desk.submit(state.revision,minimum),201);
    expect(await desk.stock()).toEqual([
      expect.objectContaining({location_id:desk.source,physical:minimum,reserved:kind==='equipment'?3:8}),
    ]);
  }
});

test('Festreservierung und parallele Bestandsminderung können zusammen keine Unterdeckung erzeugen',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  const booking=await desk.reserve(8);
  const initial=await desk.read();
  const [count,reservation]=await Promise.all([desk.submit(initial.revision,7),desk.setFirm(booking)]);
  expect([[201,409],[409,200]]).toContainEqual([count.status,reservation.status]);
  const countWon=count.status===201;
  expect(await desk.stock()).toEqual([
    expect.objectContaining({physical:countWon?7:10,reserved:countWon?0:8,free:countWon?7:2}),
  ]);
  expect(await desk.history()).toHaveLength(countWon?1:0);
  expect(await desk.journal()).toHaveLength(countWon?2:1);
  expect(await first(db,'SELECT status FROM reservations WHERE id=$1',[booking]))
    .toEqual({status:countWon?'tentative':'firm'});
});

test('Fehler beim Commit hinterlässt weder Zählung noch Bewegung oder Vorgangsbeleg',async()=>{
  const desk=await warehouse();
  await body(await desk.receive(10),201);
  const before=await desk.read();
  const journal=await desk.journal();
  const stock=await desk.stock();
  const key=crypto.randomUUID();
  const suffix=crypto.randomUUID().replaceAll('-','');
  const failure='fail_test_count_'+suffix;
  const trigger='reject_count_commit_'+suffix;
  await db.begin(async transaction=>{
    await transaction.unsafe(`CREATE FUNCTION ${failure}() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW.actor_id='${desk.actor.id}' AND NEW.request_key='${key}' THEN
          RAISE EXCEPTION 'Synthetischer Fehler beim Abschluss der Zählung';
        END IF;
        RETURN NEW;
      END $$`);
    await transaction.unsafe(`CREATE CONSTRAINT TRIGGER ${trigger} AFTER INSERT ON stock_write_requests
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ${failure}()`);
  });
  try {
    await body(await desk.submit(before.revision,8,{key}),500);
    expect(await desk.history()).toEqual([]);
    expect(await desk.journal()).toEqual(journal);
    expect(await desk.stock()).toEqual(stock);
    expect(await desk.read()).toEqual(before);
    expect(await desk.receipts(key)).toEqual([]);
  } finally {
    await db.begin(async transaction=>{
      await transaction.unsafe(`DROP TRIGGER ${trigger} ON stock_write_requests`);
      await transaction.unsafe(`DROP FUNCTION ${failure}()`);
    });
  }
  await body(await desk.submit(before.revision,8,{key}),201);
  expect(await desk.history()).toHaveLength(1);
  expect(await desk.journal()).toHaveLength(2);
  expect(await desk.receipts(key)).toHaveLength(1);
});

test('Eingaben, Stammdaten, Lese-Token und der Wechsel des Browserkontos werden geprüft',async()=>{
  const desk=await warehouse();
  const {revision}=await desk.read();
  const valid={expected_revision:revision,counted:1,reason};
  for(const claimed of [-1,1.5,maxCount+1,'1',null]) {
    await body(await desk.request(desk.path(),'POST',{...valid,counted:claimed}),400);
  }
  for(const invalid of [{...valid,reason:undefined},{...valid,reason:'  '},{...valid,expected_revision:undefined}]) {
    await body(await desk.request(desk.path(),'POST',invalid),400);
  }
  const asset=(await saveCore('items',{name:'Muster Einzelgerät',kind:'equipment',
    code:crypto.randomUUID(),inventory_number:crypto.randomUUID()})).id;
  for(const [path,status] of [
    [desk.path(desk.source,asset),400],
    [desk.path(crypto.randomUUID()),404],
    [desk.path(desk.source,crypto.randomUUID()),404],
  ] as const) {
    await body(await desk.request(path),status);
    await body(await desk.request(path+'/history'),status);
    await body(await desk.request(path,'POST',valid),status);
  }
  await body(await desk.request('/stock/counts/'+crypto.randomUUID()),404);

  const reader=await createToken(desk.actor,{scope:'read',label:'Zählungen lesen'});
  const readOnly={Authorization:'Bearer '+reader.token};
  expect(await body(await desk.request(desk.path(),'GET',undefined,readOnly))).toEqual({physical:0,revision});
  await body(await desk.submit(revision,1,{headers:readOnly}),403);
  const member=await user('member');
  const switched=await user('member');
  async function cookie(email:string) {
    const loggedIn=await desk.request('/login','POST',{email,password});
    expect(loggedIn.status).toBe(200);
    return loggedIn.headers.getSetCookie().map(line=>line.split(';',1)[0]).join('; ');
  }
  const originalCookie=await cookie(member.email);
  const changedCookie=await cookie(switched.email);
  const key=crypto.randomUUID();
  const original={key,headers:{Cookie:originalCookie,[expectedAccountHeader]:member.id}};
  const changed={key,headers:{Cookie:changedCookie,[expectedAccountHeader]:member.id}};
  await body(await desk.submit(revision,1,changed),403);
  expect(await desk.history()).toEqual([]);
  const saved=await body<CountReceipt>(await desk.submit(revision,1,original),201);
  await body(await desk.submit(revision,1,changed),403);
  expect(await body(await desk.submit(revision,1,original),201)).toEqual(saved);
  expect(await body(await desk.request('/stock/counts/'+saved.id,'GET',undefined,readOnly)))
    .toMatchObject({actor_id:member.id});
  expect(await body(await desk.request(desk.path()+'/history','GET',undefined,readOnly)))
    .toEqual([expect.objectContaining({id:saved.id,actor_id:member.id})]);
  const current=await desk.read();
  const otherAccount={key,headers:{Cookie:changedCookie,[expectedAccountHeader]:switched.id}};
  await conflict(await desk.submit(revision,1,otherAccount),current);
  const independent=await body<CountReceipt>(await desk.submit(current.revision,1,otherAccount),201);
  expect(independent).toEqual({id:expect.any(String),movement_id:null});
  expect(independent.id).not.toBe(saved.id);
  expect(await desk.history()).toEqual([
    expect.objectContaining({id:independent.id,actor_id:switched.id}),
    expect.objectContaining({id:saved.id,actor_id:member.id}),
  ]);
});

test('Die maximale Zähldifferenz passt in eine Bewegung und weitere Zugänge über die Obergrenze scheitern',async()=>{
  const desk=await warehouse();
  const empty=await desk.read();
  const maximum=await body<CountReceipt>(await desk.submit(empty.revision,maxCount),201);
  expect(await desk.journal()).toEqual([expect.objectContaining({
    id:maximum.movement_id,stock_count_id:maximum.id,action:'count_increase',quantity:maxCount,
  })]);
  const full=await desk.read();
  await body(await desk.receive(1),409);
  await body(await desk.receive(1_000_001,desk.destination),400);
  await body(await desk.receive(1,desk.destination),201);
  expect(await desk.read()).toEqual(full);
  expect(await desk.stock()).toEqual(expect.arrayContaining([
    expect.objectContaining({location_id:desk.source,physical:maxCount,free:maxCount}),
    expect.objectContaining({location_id:desk.destination,physical:1}),
  ]));
  const lower=await body<CountReceipt>(await desk.submit(full.revision,0),201);
  expect(await desk.journal()).toEqual(expect.arrayContaining([
    expect.objectContaining({id:lower.movement_id,stock_count_id:lower.id,action:'count_decrease',quantity:maxCount}),
  ]));
  expect(await desk.journal()).toHaveLength(3);
  expect(await desk.stock()).toEqual(expect.arrayContaining([
    expect.objectContaining({location_id:desk.source,physical:0,free:0}),
  ]));
});

test('Rückgabe und Verbrauchskorrektur bleiben am vollen Lagerplatz vollständig unverändert',async()=>{
  for(const kind of ['equipment','consumable'] as const) {
    const desk=await warehouse(kind);
    await body(await desk.receive(2),201);
    const now=Date.now();
    const booking=await desk.reserve(2,new Date(now-3_600_000).toISOString(),new Date(now+3_600_000).toISOString());
    await body(await desk.setFirm(booking));
    const outgoing=await body<{id:string}>(await desk.movement(kind==='equipment'?'issue':'consume',booking),201);
    await body(await desk.submit((await desk.read()).revision,maxCount),201);
    const atLimit=await desk.read();
    const journal=await desk.journal();
    const stock=await desk.stock();
    const restore=()=>kind==='equipment'?desk.movement('return',booking):desk.correct(outgoing.id,1);
    await body(await restore(),409);
    if(kind==='consumable') await body(await desk.correct(outgoing.id,1_000_001),400);
    expect(await desk.read()).toEqual(atLimit);
    expect(await desk.stock()).toEqual(stock);
    expect(await desk.journal()).toEqual(journal);
    const ledger=await body<{item_id:string}[]>(await desk.request('/movements?limit=200'));
    expect(ledger.filter(row=>row.item_id===desk.item)).toHaveLength(3);

    await body(await desk.submit(atLimit.revision,maxCount-1),201);
    await body(await restore(),201);
    expect((await desk.read()).physical).toBe(maxCount);
    expect(await desk.journal()).toHaveLength(5);
  }
});

test('Der Mindestwert bleibt bei Zählungen erhalten und eine Mindestwertänderung ändert die Zählrevision nicht',async()=>{
  const desk=await warehouse();
  const path='/stock/minimums/'+desk.item+'/'+desk.source;
  const setMinimum=(minimum:number,expected_revision:string|null)=>desk.request(path,'PATCH',{minimum,expected_revision});
  await body(await desk.receive(10),201);
  const original=await desk.read();
  const minimum=await body<{revision:string}>(await setMinimum(9,null));
  expect(await desk.read()).toEqual(original);
  await body(await desk.submit(original.revision,8),201);
  expect(await body(await desk.request(path))).toEqual(minimum);
  expect(await desk.stock()).toEqual([expect.objectContaining({physical:8,minimum:9,below_minimum:true})]);
  const lowered=await desk.read();
  const updated=await body(await setMinimum(8,minimum.revision));
  expect(await desk.read()).toEqual(lowered);
  expect(await desk.stock()).toEqual([expect.objectContaining({physical:8,minimum:8,below_minimum:false})]);
  await body(await desk.submit(lowered.revision,7),201);
  expect(await body(await desk.request(path))).toEqual(updated);
  expect(await desk.stock()).toEqual([expect.objectContaining({physical:7,minimum:8,below_minimum:true})]);
});

test('Die versionierte REST-Beschreibung weist Zählzustand, Bestätigung, Verlauf und Konflikt aus',async()=>{
  const desk=await warehouse();
  const document=await body<{paths:Record<string,Record<string,unknown>>}>(await desk.request('/openapi.json'));
  const jsonSchema=(shape:unknown)=>({content:{'application/json':{schema:shape}}});
  const path='/stock/counts/{item_id}/{location_id}';
  const post=document.paths[path].post as {responses:Record<string,unknown>};
  expect(JSON.stringify(post.responses['409'])).toContain('"stock_count_conflict"');
  expect(document.paths[path]).toMatchObject({
    get:{responses:{200:jsonSchema({properties:{physical:{type:'integer'},revision:{type:'string'}}})}},
    post:{
      parameters:expect.arrayContaining([
        expect.objectContaining({in:'header',name:expectedAccountHeader}),
        expect.objectContaining({in:'header',name:requestKeyHeader}),
      ]),
      requestBody:jsonSchema({properties:{counted:{type:'integer',minimum:0,maximum:maxCount},
        expected_revision:{type:'string'},reason:{type:'string'}}}),
      responses:{201:jsonSchema({properties:{id:{type:'string'},movement_id:expect.any(Object)}}),
        409:jsonSchema(expect.any(Object))},
    },
  });
  expect(document.paths[path+'/history'].get).toMatchObject({
    parameters:expect.arrayContaining([
      expect.objectContaining({name:'limit',in:'query'}),
      expect.objectContaining({name:'offset',in:'query'}),
      expect.objectContaining({name:'cursor',in:'query',required:false}),
    ]),
    responses:{200:jsonSchema({type:'array'})},
  });
  expect(document.paths['/stock/counts/{id}'].get).toMatchObject({
    responses:{200:jsonSchema({properties:{id:{type:'string'},reason:{type:'string'}}})},
  });
});

test('Das Upgrade nach Mindestbeständen erhält Journal, Bestandswerte und Festreservierung',async()=>{
  const migration='025_stock_counts.sql';
  const files=await migrationFiles();
  expect(files).toContain(migration);
  await db.begin(async transaction=>{
    const schema='stock_count_upgrade_'+crypto.randomUUID().replaceAll('-','');
    await transaction.unsafe(`CREATE SCHEMA ${schema}`);
    await transaction.unsafe("SELECT set_config('search_path',$1,true)",[schema]);
    for(const file of files.filter(name=>name<migration)) {
      await transaction.unsafe(await Bun.file(new URL(file,migrationsDirectory)).text()).simple();
    }

    const insertId=async (statement:string,parameters:unknown[]=[])=>required(await first<{id:string}>(transaction,
      statement+' RETURNING id',parameters)).id;
    const actor=await insertId("INSERT INTO users(email,name,password_hash,role) VALUES ('lager@example.test','Muster Lager','hash','member')");
    const item=await insertId("INSERT INTO items(name,code,kind) VALUES ('Kabelbinder','M-1','consumable')");
    const location=await insertId("INSERT INTO locations(name) VALUES ('Werkstatt')");
    const contact=await insertId("INSERT INTO contacts(name) VALUES ('Muster Auftragsservice')");
    const project=await insertId("INSERT INTO projects(contact_id,name,stage) VALUES ($1,'Büroinstallation','confirmed')",[contact]);
    const booking=await insertId(`INSERT INTO reservations(project_id,item_id,location_id,quantity,starts_at,ends_at,status)
      VALUES ($1,$2,$3,5,'2097-07-12 10:00+00','2097-07-12 12:00+00','firm')`,[project,item,location]);
    const original=await insertId(`INSERT INTO movements(item_id,location_id,project_id,actor_id,action,quantity,delivery_reference)
      VALUES ($1,$2,$3,$4,'receive',10,'LS-42')`,[item,location,project,actor]);
    await transaction.unsafe(`INSERT INTO movements(item_id,location_id,project_id,reservation_id,actor_id,action,quantity)
      VALUES ($1,$2,$3,$4,$5,'consume',2)`,[item,location,project,booking,actor]);
    await transaction.unsafe(`INSERT INTO movements(item_id,location_id,project_id,actor_id,action,quantity,corrects_movement_id,correction_reason)
      VALUES ($1,$2,$3,$4,'correct_receive',1,$5,'Lieferschein korrigiert')`,[item,location,project,actor,original]);
    await transaction.unsafe('INSERT INTO stock_minimums(item_id,location_id,minimum) VALUES ($1,$2,8)',[item,location]);

    const stock=()=>first(transaction,`SELECT sum(CASE WHEN action='receive' THEN quantity ELSE -quantity END)::integer AS physical
      FROM movements WHERE item_id=$1 AND location_id=$2`,[item,location]);
    const reserve=()=>first(transaction,'SELECT * FROM reservations WHERE id=$1',[booking]);
    const minimum=()=>first(transaction,'SELECT * FROM stock_minimums WHERE item_id=$1 AND location_id=$2',[item,location]);
    const entries=await rows<Record<string,unknown>>(transaction,'SELECT * FROM movements ORDER BY id');
    const priorStock=await stock();
    const priorReservation=await reserve();
    const priorMinimum=await minimum();
    expect(priorStock).toEqual({physical:7});

    await transaction.unsafe(await Bun.file(new URL(migration,migrationsDirectory)).text()).simple();
    expect(await rows(transaction,'SELECT * FROM stock_counts')).toEqual([]);
    expect(await rows(transaction,'SELECT * FROM movements ORDER BY id'))
      .toEqual(entries.map(row=>({...row,stock_count_id:null})));
    expect(await stock()).toEqual(priorStock);
    expect(await reserve()).toEqual(priorReservation);
    expect(await minimum()).toEqual(priorMinimum);
    await transaction.unsafe(`DROP SCHEMA ${schema} CASCADE`);
  });
});
