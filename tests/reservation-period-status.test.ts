import { expect,test } from 'bun:test';
import { reservationPeriodResponse, reservationPeriodSnapshotResponse } from '../src/server/contracts';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');
const {createAccount}=await import('../src/server/auth');
const {changeStage,saveCore}=await import('../src/server/core');
const {handle}=await import('../src/server/api');
const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password='muster-reservierung-568';
const original={starts_at:'2041-03-20T08:00:00.000000Z',ends_at:'2041-03-20T10:00:00.000000Z'};
const desired={starts_at:'2041-03-20T11:00:00.000000Z',ends_at:'2041-03-20T13:00:00.000000Z'};

function request(path:string,method:string,body?:object,cookie?:string){
  return handle(new Request(origin+'/api/v1'+path,{method,headers:{
    Origin:origin,'Content-Type':'application/json',...(cookie ? {Cookie:cookie} : {}),
  },body:body===undefined ? undefined : JSON.stringify(body)}));
}

async function account(name:string){
  const email=crypto.randomUUID()+'@example.test';
  const person=await createAccount({role:'admin',name,email,password});
  const login=await request('/login','POST',{email,password});
  expect(login.status).toBe(200);
  const cookie=login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value))!.split(';')[0];
  return {id:person!.id,cookie};
}

async function confirmedProject(){
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'}) as {id:string};
  const project=await saveCore('projects',{name:'Büroinstallation Westflügel',contact_id:contact.id}) as {id:string};
  await changeStage(project.id,'planning');
  await saveCore('projects',{offer_ref:'MUSTER-ANG-568'},project.id);
  await changeStage(project.id,'offered');
  await changeStage(project.id,'confirmed');
  return project.id;
}

test('Ein Zeitentwurf aus einer Vormerkung verschiebt eine inzwischen feste Buchung nicht',async()=>{
  const mira=await account('Mira Muster');
  const noah=await account('Noah Beispiel');
  const project=await confirmedProject();
  const created=await request('/reservations','POST',{project_id:project,user_id:mira.id,quantity:1,...original},mira.cookie);
  expect(created.status).toBe(201);
  const {id}=await created.json();
  const reservation='/reservations/'+id;
  const period=reservation+'/period';
  const snapshot=()=>request(period+'/snapshot','GET',undefined,mira.cookie);
  const timeline=()=>request('/projects/'+project+'/timeline','GET',undefined,mira.cookie);
  const tentative=reservationPeriodSnapshotResponse.parse(await (await snapshot()).json());
  expect(tentative).toMatchObject({status:'tentative',...original});

  const fixed=await request(reservation,'PATCH',{status:'firm'},noah.cookie);
  expect(fixed.status).toBe(200);
  const firm=reservationPeriodSnapshotResponse.parse(await (await snapshot()).json());
  expect(firm).toEqual({...tentative,status:'firm'});
  const before=await (await timeline()).json();

  const rejected=await request(period,'PATCH',{...desired,revision:tentative.revision,expected_status:tentative.status},mira.cookie);
  expect(rejected.status).toBe(409);
  expect(await rejected.json()).toMatchObject({code:'reservation_status_conflict'});
  expect(await (await snapshot()).json()).toEqual(firm);
  expect(await (await timeline()).json()).toEqual(before);

  const corrected=await request(period,'PATCH',{...desired,revision:firm.revision,expected_status:firm.status},mira.cookie);
  expect(corrected.status).toBe(200);
  const updated=reservationPeriodResponse.parse(await corrected.json());
  expect(updated).toMatchObject(desired);
  const legacy=await request(period,'GET',undefined,mira.cookie);
  expect(await legacy.json()).toEqual(updated);

  const legacyWrite=await request(period,'PATCH',{...original,revision:updated.revision},mira.cookie);
  expect(legacyWrite.status).toBe(200);
  expect(reservationPeriodResponse.parse(await legacyWrite.json())).toMatchObject(original);
});
