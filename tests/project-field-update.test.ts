import { beforeAll, expect,test } from 'bun:test';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');

const { handle }=await import('../src/server/api');
const { createAccount,createToken }=await import('../src/server/auth');
const { saveCore }=await import('../src/server/core');

let token:string;
let contact:string;

beforeAll(async()=>{
  const actor=await createAccount({email:crypto.randomUUID()+'@example.test',name:'Muster Auftragsservice',
    password:'muster-test-passwort',role:'admin'});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  ({token}=await createToken(actor,{label:'Projektfelder prüfen',scope:'write'}));
  contact=(await saveCore('contacts',{name:'Muster Auftragsservice'})).id;
});

function request(path:string,body?:object) {
  const origin=process.env.DESK_ORIGIN ?? 'http://localhost:4173';
  return handle(new Request(origin+'/api/v1/projects/'+path,{
    method:body?'PATCH':'GET',
    headers:{Authorization:`Bearer ${token}`,Origin:origin,'Content-Type':'application/json'},
    body:body?JSON.stringify(body):undefined,
  }));
}

async function makeProject() {
  const result=await saveCore('projects',{
    name:'Muster Büroinstallation Westflügel',contact_id:contact,notes:'Ursprüngliche Notiz',
    due:'2038-05-01',offer_ref:'ANG-MUSTER',invoice_ref:'RE-MUSTER',
  });
  return result.id;
}

test('Konkurrierende PATCHes desselben Felds verlieren keine bestätigte Projektnotiz',async()=>{
  const project=await makeProject();
  const draft=(notes:string)=>({notes,expected_fields:{notes:'Ursprüngliche Notiz'}});
  const candidates=['Erste Ergänzung','Zweite Ergänzung'];
  const results=await Promise.all(candidates.map(value=>request(project,draft(value))));
  const winner=results.findIndex(result=>result.status===200);
  expect(results.map(result=>result.status).sort()).toEqual([200,409]);
  expect(await results[1-winner].json()).toMatchObject({
    code:'project_fields_conflict',current_fields:{notes:candidates[winner]},
  });
  expect((await request(project,draft(candidates[winner]))).status).toBe(200);

  const mixed=await request(project,{notes:'Nicht übernehmen',due:null,expected_fields:{notes:'Ursprüngliche Notiz',due:'2038-05-01'}});
  expect(mixed.status).toBe(409);
  expect(await mixed.json()).toMatchObject({current_fields:{notes:candidates[winner]}});
  expect(await (await request(project)).json()).toMatchObject({
    notes:candidates[winner],due:'2038-05-01T00:00:00.000Z',
  });
});

test('Teiländerungen bleiben unabhängig und vorbedingte PATCHes prüfen genau ihre Felder',async()=>{
  const project=await makeProject();
  const first=request(project,{due:null,expected_fields:{due:'2038-05-01'}});
  const second=request(project,{notes:'Zugang beim Kunden klären',expected_fields:{notes:'Ursprüngliche Notiz'}});
  expect((await Promise.all([first,second])).map(result=>result.status)).toEqual([200,200]);
  expect(await (await request(project)).json()).toMatchObject({due:null,notes:'Zugang beim Kunden klären'});

  expect((await request(project,{notes:'Fehlt',expected_fields:{}})).status).toBe(400);
  expect((await request(project,{notes:'Zuviel',expected_fields:{notes:'Zugang beim Kunden klären',due:null}})).status).toBe(400);
  expect((await request(project,{notes:''})).status).toBe(200);
  expect(await (await request(project)).json()).toMatchObject({notes:''});
  expect((await request(crypto.randomUUID(),{notes:'Fehlt',expected_fields:{notes:''}})).status).toBe(404);
});

test('Ein bedingtes Leeren der Rechnung wahrt in beiden Reihenfolgen die Abschlussregel',async()=>{
  const project=await makeProject();
  const stage=(stage:string)=>request(project+'/stage',{stage});
  for(const next of ['planning','offered','confirmed','running']) expect((await stage(next)).status).toBe(200);
  const clear={invoice_ref:'',expected_fields:{invoice_ref:'RE-MUSTER'}};
  expect((await request(project,clear)).status).toBe(200);
  expect((await stage('complete')).status).toBe(409);
  expect((await request(project,{invoice_ref:'RE-MUSTER',expected_fields:{invoice_ref:''}})).status).toBe(200);
  expect((await stage('complete')).status).toBe(200);
  const blocked=await request(project,clear);
  expect(blocked.status).toBe(409);
  expect(await blocked.json()).toEqual({error:'Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.'});
  expect(await (await request(project)).json()).toMatchObject({stage:'complete',invoice_ref:'RE-MUSTER'});
});
