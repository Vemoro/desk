import { beforeAll, expect, test } from 'bun:test';

const database = process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');

const { db, first } = await import('../src/server/db');
const { createAccount, createToken } = await import('../src/server/auth');
const { handle } = await import('../src/server/api');
const { changeStage, lockPlanning, saveCore } = await import('../src/server/core');
const whitespace = ' \t\n\u00a0';
let headers: HeadersInit;

beforeAll(async()=>{
  const actor=(await createAccount({email:`${crypto.randomUUID()}@example.test`,name:'Muster Rechnungsreferenz',
    password:'muster-test-passwort',role:'admin'}))!;
  const token=await createToken(actor,{label:'Rechnungsreferenz prüfen',scope:'write'});
  headers={Authorization:`Bearer ${token.token}`,'Content-Type':'application/json'};
});

async function runningProject() {
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const project=await saveCore('projects',{name:'Muster Rechnungsreferenz',contact_id:contact.id,offer_ref:'ANG-295',invoice_ref:'RE-295'});
  for (const stage of ['planning','offered','confirmed','running'] as const) await changeStage(project.id,stage);
  const url=`http://desk.local/api/v1/projects/${project.id}`;
  const patch=(suffix:string,body:object)=>handle(new Request(url+suffix,{method:'PATCH',headers,body:JSON.stringify(body)}));
  return {
    id:project.id,
    clear:()=>patch('',{invoice_ref:''}),
    complete:()=>patch('/stage',{stage:'complete'}),
    edit:(body:object)=>patch('',body),
    read:async()=>{
      const response=await handle(new Request(url,{headers}));
      expect(response.status).toBe(200);
      return response.json();
    },
  };
}

async function expectInvoiceConflict(response:Response) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({error:expect.stringContaining('Rechnungsreferenz')});
}

test('Abgerechnet schützt die Rechnungsreferenz bei PATCH und lässt eine Korrektur zu',async()=>{
  const project=await runningProject();
  expect((await project.complete()).status).toBe(200);
  for (const invoice_ref of ['',whitespace]) {
    await expectInvoiceConflict(await project.edit({invoice_ref,notes:'Dieselbe abgelehnte Änderung'}));
    expect(await project.read()).toMatchObject({stage:'complete',invoice_ref:'RE-295',notes:''});
  }
  expect((await project.edit({invoice_ref:'RE-295-A'})).status).toBe(200);
  expect((await project.edit({offer_ref:'ANG-295-A'})).status).toBe(200);
  expect(await project.read()).toMatchObject({stage:'complete',invoice_ref:'RE-295-A',offer_ref:'ANG-295-A'});
});

test('In Durchführung lässt sich die Referenz leeren. Gespeicherter Leerraum blockiert den Abschluss',async()=>{
  const project=await runningProject();
  expect((await project.clear()).status).toBe(200);
  expect(await project.read()).toMatchObject({stage:'running',invoice_ref:''});
  await db.unsafe('UPDATE projects SET invoice_ref=$2 WHERE id=$1',[project.id,whitespace]);
  await expectInvoiceConflict(await project.complete());
  expect(await project.read()).toMatchObject({stage:'running',invoice_ref:whitespace});
});

test('Abgerechnete Altfälle ohne Referenz bleiben lesbar, änderbar und reparierbar',async()=>{
  for (const invoice_ref of ['',whitespace]) {
    const project=await runningProject();
    expect((await project.complete()).status).toBe(200);
    await db.unsafe('UPDATE projects SET invoice_ref=$2 WHERE id=$1',[project.id,invoice_ref]);
    expect(await project.read()).toMatchObject({stage:'complete',invoice_ref});
    expect((await project.edit({notes:'Historische Abrechnung'})).status).toBe(200);
    expect(await project.read()).toMatchObject({stage:'complete',invoice_ref,notes:'Historische Abrechnung'});
    expect((await project.edit({invoice_ref:'RE-ALT'})).status).toBe(200);
    expect(await project.read()).toMatchObject({stage:'complete',invoice_ref:'RE-ALT',notes:'Historische Abrechnung'});
  }
});

async function waitForPlanningQueue(waiters:number) {
  for(let attempt=0;attempt<100;attempt++) {
    const waiting=await first<{count:number}>(db,`SELECT count(*)::integer AS count FROM pg_locks
      WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())
        AND classid=0 AND objid=61274 AND objsubid=1 AND NOT granted`);
    if(waiting?.count===waiters) return;
    await Bun.sleep(15);
  }
  throw new Error(`An der Planungssperre wurden ${waiters} wartende API-Aufrufe erwartet.`);
}

for (const [label,winner,loser,expected] of [
  ['Abschluss vor Leeren','complete','clear',{stage:'complete',invoice_ref:'RE-295'}],
  ['Leeren vor Abschluss','clear','complete',{stage:'running',invoice_ref:''}],
] as const) {
  test(`Gleichzeitige API-Aufrufe verarbeiten ${label} konsistent`,async()=>{
    const project=await runningProject();
    const pending:Promise<Response>[]=[];
    try {
      await db.begin(async transaction=>{
        await lockPlanning(transaction);
        pending.push(project[winner]());
        await waitForPlanningQueue(1);
        pending.push(project[loser]());
        await waitForPlanningQueue(2);
      });
      const [success,conflict]=await Promise.all(pending);
      expect(success.status).toBe(200);
      await expectInvoiceConflict(conflict);
      expect(await project.read()).toMatchObject(expected);
    } finally {
      await Promise.allSettled(pending);
    }
  },10_000);
}
