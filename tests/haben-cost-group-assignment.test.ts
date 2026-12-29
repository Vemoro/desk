import { afterEach, expect, test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount, createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db, first, rows } from '../src/server/db';
import { required } from '../src/server/errors';
import { expectedAccountHeader } from '../src/write-headers';
import type { HabenCostAssignmentGroup } from '../src/server/haben-cost-group-contract';
import type { HabenCostLine } from '../src/server/haben-cost-preview-contract';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const desk=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password='muster-test-passwort';
const fixturePrefix='https://desk-zuordnungsprobe-';
afterEach(async()=>{
  await db.unsafe(`
    DELETE FROM costs WHERE id IN (SELECT cost_id FROM haben_cost_entries WHERE origin LIKE $1)
      OR (source='manual' AND reference LIKE 'zuordnungsprobe-%')
  `,[fixturePrefix+'%']);
});
const pathFor=(costId:string)=>'/integrations/haben/costs/'+costId+'/assignment';
const call=(path:string, headers:Record<string,string>={}, method='GET', body?:object)=>
  handle(new Request(desk+'/api/v1'+path,{
    method,headers:{Origin:desk,'Content-Type':'application/json',...headers},body:body===undefined?undefined:JSON.stringify(body),
  }));

const snapshot=(group:HabenCostAssignmentGroup)=>group.lines.map(({id,project_id,auto_assignment_blocked})=>({id,project_id,auto_assignment_blocked}));
const assign=(id:string, auth:Record<string,string>, group:HabenCostAssignmentGroup, target:string|null)=>
  call(pathFor(id),auth,'PATCH',{project_id:target,expected:snapshot(group)});

async function authenticated(role:'admin'|'member') {
  const account=required(await createAccount({role,name:'Muster Auftragsservice',email:crypto.randomUUID()+'@example.test',password}));
  const login=await call('/login',{},'POST',{email:account.email,password});
  expect(login.status).toBe(200);
  const cookie=required(login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value)));
  return {account,headers:{Cookie:cookie.split(';')[0]}};
}

async function tokenFor(account:Awaited<ReturnType<typeof authenticated>>['account'],scope:'read'|'write') {
  const token=await createToken(account,{label:'Musterzuordnung',scope});
  return {Authorization:'Bearer '+token.token};
}

async function projects() {
  const contact=await saveCore('contacts',{name:'Kontor Muster'}) as {id:string};
  return Promise.all(['Büroinstallation','Veranstaltungsbetreuung'].map(async name=>
    (await saveCore('projects',{name,contact_id:contact.id}) as {id:string}).id,
  ));
}

function line(entryId:string, amount:number, kost2:string, reversesEntryId:string|null, documentId:string):HabenCostLine {
  return {id:crypto.randomUUID(),entryId,bookingDate:'2026-02-25',costCenters:{kost1:'K-20',kost2},amount,
    currency:'EUR',documentId,reversesEntryId,replacesDocumentId:null};
}

async function insert(origin:string, booking:HabenCostLine, projectId:string|null=null) {
  return db.begin(async tx=>{
    const row=required(await first<{id:string}>(tx,`
      INSERT INTO costs(project_id,source,reference,cost_center,name,cents)
      VALUES($1,'haben-api',$2,$3,'Musterbuchung',$4) RETURNING id
    `,[projectId,origin+'#'+booking.id,booking.costCenters.kost1,booking.amount]));
    await tx.unsafe(`
      INSERT INTO haben_cost_entries(cost_id,origin,line_id,entry_id,reverses_entry_id,dimension,booked_line)
      VALUES($1,$2,$3,$4,$5,'kost1',$6::text::jsonb)
    `,[row.id,origin,booking.id,booking.entryId,booking.reversesEntryId,JSON.stringify(booking)]);
    return row.id;
  });
}

async function arrangement() {
  const origin=fixturePrefix+crypto.randomUUID()+'.example.test';
  const base=crypto.randomUUID(), reversal=crypto.randomUUID(), document=crypto.randomUUID();
  const original=await insert(origin,line(base,6000,'A',null,document));
  const credit=await insert(origin,line(reversal,-6000,'A',base,document));
  return {origin,base,reversal,document,original,credit};
}

async function groupFor(id:string, auth:Record<string,string>) {
  const response=await call(pathFor(id),auth);
  expect(response.status).toBe(200);
  return await response.json() as HabenCostAssignmentGroup;
}

async function states(ids:string[]) {
  return rows<{id:string;project_id:string|null;auto_assignment_blocked:boolean}>(db,`
    SELECT id,project_id,auto_assignment_blocked FROM costs WHERE id=ANY($1::uuid[]) ORDER BY id
  `,[ids]);
}

test('Aufwand und Gegenbuchung wechseln zusammen das Projekt, getrennte Teilgruppen bleiben bestehen',async()=>{
  const {headers}=await authenticated('member');
  const admin=await authenticated('admin');
  const [office,event]=await projects();
  const pair=await arrangement();
  const second=await insert(pair.origin,line(pair.base,6000,'B',null,pair.document),event);
  const secondCredit=await insert(pair.origin,line(pair.reversal,-6000,'B',pair.base,pair.document),event);
  const remoteOther=await insert(fixturePrefix+'andere-instanz.example.test',line(pair.base,6000,'A',null,pair.document),event);
  const sameSlice=await insert(pair.origin,line(pair.base,6000,'A',null,pair.document));
  const sameSliceCredit=await insert(pair.origin,line(pair.reversal,-6000,'A',pair.base,pair.document));
  const control=required(await first<{id:string}>(db,`
    INSERT INTO costs(project_id,source,reference,name,cents) VALUES($1,'manual',$2,'Kontrolle',1200) RETURNING id
  `,[office,'zuordnungsprobe-'+crypto.randomUUID()]));
  const read=await tokenFor(admin.account,'read');
  const write=await tokenFor(admin.account,'write');
  const fromOriginal=await groupFor(pair.original,read);
  const extended=await call('/costs?include=haben-links&limit=200',read);
  expect(extended.status).toBe(200);
  expect(await extended.json()).toEqual(expect.arrayContaining([
    expect.objectContaining({id:pair.original,haben_linked:true}),
    expect.objectContaining({id:pair.credit,haben_linked:true}),
    expect.objectContaining({id:remoteOther,haben_linked:false}),
  ]));
  expect(await groupFor(pair.credit,headers)).toEqual(fromOriginal);
  expect(fromOriginal.lines.map(row=>row.id).sort()).toEqual([pair.original,pair.credit,sameSlice,sameSliceCredit].sort());
  expect((await call(pathFor(pair.original))).status).toBe(401);
  expect((await assign(pair.original,{},fromOriginal,office)).status).toBe(401);
  expect((await assign(pair.original,read,fromOriginal,office)).status).toBe(403);
  expect((await assign(pair.original,write,fromOriginal,office)).status).toBe(200);
  const officeCosts=await rows<{id:string;cents:number}>(db,'SELECT id,cents FROM costs WHERE project_id=$1',[office]);
  expect(officeCosts.map(row=>row.id).sort()).toEqual([pair.original,pair.credit,sameSlice,sameSliceCredit,control.id].sort());
  expect(officeCosts.reduce((sum,row)=>sum+row.cents,0)).toBe(1200);
  expect((await assign(pair.credit,admin.headers,await groupFor(pair.credit,admin.headers),event)).status).toBe(200);
  expect((await assign(pair.credit,headers,await groupFor(pair.credit,headers),null)).status).toBe(200);
  for (const row of await states([pair.original,pair.credit,sameSlice,sameSliceCredit])) {
    expect(row).toMatchObject({project_id:null,auto_assignment_blocked:true});
  }
  for (const row of await states([second,secondCredit,remoteOther])) {
    expect(row).toMatchObject({project_id:event,auto_assignment_blocked:false});
  }
  expect((await call('/costs/'+pair.original,headers,'PATCH',{project_id:office})).status).toBe(409);
  expect((await call('/costs/'+control.id,headers,'PATCH',{project_id:event})).status).toBe(200);
});

test('Veraltete oder unvollständige Vorschau und zeitgleiche Gruppenänderung verbuchen keinen Teilstand',async()=>{
  const {headers}=await authenticated('member');
  const [office,event]=await projects();
  const pair=await arrangement();
  const before=await groupFor(pair.original,headers);
  const omitted={lines:before.lines.slice(0,1)};
  expect((await assign(pair.original,headers,omitted,office)).status).toBe(400);
  const substituted={lines:[before.lines[0],{...before.lines[1],id:crypto.randomUUID()}]};
  expect((await assign(pair.original,headers,substituted,office)).status).toBe(409);
  expect((await assign(pair.original,headers,before,crypto.randomUUID())).status).toBe(409);
  const wrongAccount={...headers,[expectedAccountHeader]:crypto.randomUUID()};
  expect((await assign(pair.original,wrongAccount,before,office)).status).toBe(403);
  expect((await call('/costs/'+pair.original,headers,'PATCH',{project_id:null})).status).toBe(200);
  expect((await assign(pair.original,headers,before,event)).status).toBe(409);
  expect((await states([pair.original,pair.credit])).every(row=>row.project_id===null)).toBe(true);
  const current=await groupFor(pair.original,headers);
  const [firstResult,secondResult]=await Promise.all([
    assign(pair.original,headers,current,office),assign(pair.credit,headers,current,event),
  ]);
  expect([firstResult.status,secondResult.status].sort()).toEqual([200,409]);
  const target=firstResult.ok ? office : event;
  expect((await states([pair.original,pair.credit])).map(row=>row.project_id)).toEqual([target,target]);
});

test('Eine zusätzliche gespeicherte Gegenbuchung sperrt alte Vorschauen und jede beteiligte Zeile',async()=>{
  const {headers}=await authenticated('member');
  const [office]=await projects();
  const pair=await arrangement();
  const previous=await groupFor(pair.original,headers);
  const third=await insert(pair.origin,line(crypto.randomUUID(),6000,'A',pair.reversal,pair.document));
  expect((await assign(pair.original,headers,previous,office)).status).toBe(409);
  for (const id of [pair.original,pair.credit,third]) {
    const response=await call(pathFor(id),headers);
    expect(response.status).toBe(409);
    expect(await response.json()).toMatchObject({error:expect.stringContaining('verkettet')});
  }
  expect((await states([pair.original,pair.credit,third])).every(row=>row.project_id===null)).toBe(true);
});

test('Eine offene Teilgruppe desselben Vorgangs verhindert Änderungen an einer zunächst vollständigen Gruppe',async()=>{
  const {headers}=await authenticated('member');
  const [office]=await projects();
  const pair=await arrangement();
  const previous=await groupFor(pair.original,headers);
  const third=await insert(pair.origin,line(pair.base,6000,'B',null,pair.document));
  expect((await assign(pair.original,headers,previous,office)).status).toBe(409);
  expect((await call(pathFor(pair.credit),headers)).status).toBe(409);
  expect((await states([pair.original,pair.credit,third])).every(row=>row.project_id===null)).toBe(true);
});
