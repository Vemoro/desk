import { expect, test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount, createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db, first } from '../src/server/db';
import { required } from '../src/server/errors';
import type { HabenCostDayInput, HabenCostDayResponse, HabenCostDayStatus } from '../src/server/haben-cost-day-contract';
import type { HabenCostLine } from '../src/server/haben-cost-preview-contract';

const database = process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const origin = process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password = 'muster-test-passwort';
const range = { from:'2026-02-01', to:'2026-02-28' };
const jsonHeaders = { Origin:origin, 'Content-Type':'application/json' };
const token = 'muster-nur-leserecht';

const call = (path: string, input: object, headers: Record<string,string> = {}, method = 'POST') =>
  handle(new Request(origin + '/api/v1' + path, { method, headers:{...jsonHeaders,...headers}, body:JSON.stringify(input) }));
const preview = (headers?: Record<string,string>, input = range) => call('/integrations/haben/costs/preview', input, headers);
const confirm = (headers: Record<string,string>, revision: string) =>
  call('/integrations/haben/costs/confirm', {...range,revision}, headers);

async function previewRevision(headers: Record<string,string>) {
  const response = await preview(headers);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.blockedReason).toBeNull();
  return required(body.revision ?? undefined) as string;
}

async function changeAssignment(headers: Record<string,string>, id: string, projectId: string | null) {
  return handle(new Request(origin + '/api/v1/costs/' + id, {
    method:'PATCH', headers:{...jsonHeaders,...headers},body:JSON.stringify({ project_id:projectId }),
  }));
}

async function projectAmount(projectId: string) {
  return required(await first<{cents:number}>(db,'SELECT coalesce(sum(cents),0)::integer AS cents FROM costs WHERE project_id=$1',[projectId])).cents;
}

async function removeHabenCosts() {
  await db.unsafe('DELETE FROM costs WHERE id IN (SELECT cost_id FROM haben_cost_entries WHERE origin=$1)',[process.env.HABEN_URL]);
}

async function session(email: string) {
  const response = await call('/login', { email, password });
  expect(response.status).toBe(200);
  const cookie = required(response.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value)));
  return { Cookie:cookie.split(';')[0] };
}

function fixtureLine(amount: number, kost1: string | null, kost2: string | null): HabenCostLine {
  return {
    id:crypto.randomUUID(), entryId:crypto.randomUUID(), bookingDate:'2026-02-01',
    costCenters:{kost1,kost2}, amount, currency:'EUR', documentId:crypto.randomUUID(),
    reversesEntryId:null, replacesDocumentId:null,
  };
}

function numberedLines(quantity: number, start = 1) {
  return Array.from({length:quantity},(_,index)=>({
    ...fixtureLine(0,null,null),
    id:'00000000-0000-4000-8000-' + (start + index).toString(16).padStart(12,'0'),
  }));
}

async function withHaben(fetch: (request: Request) => Response | Promise<Response>, run: () => Promise<void>) {
  const service = Bun.serve({ hostname:'127.0.0.1', port:0, fetch });
  const keys = ['HABEN_URL','HABEN_TOKEN','HABEN_COSTS_TOKEN','HABEN_COSTS_DIMENSION'] as const;
  const previous = keys.map(key=>process.env[key]);
  try {
    process.env.HABEN_URL = 'http://127.0.0.1:' + service.port;
    process.env.HABEN_TOKEN = 'anderes-muster-token';
    process.env.HABEN_COSTS_TOKEN = token;
    process.env.HABEN_COSTS_DIMENSION = 'kost2';
    await run();
  } finally {
    keys.forEach((key,index)=>{
      const value = previous[index];
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    });
    service.stop(true);
  }
}

async function account(role: 'admin' | 'member') {
  return required(await createAccount({ email:crypto.randomUUID() + '@example.test', name:'Muster Auftragsservice', role, password }));
}

test('Nur eine Administratorsitzung liest alle Seiten mit dem Ist-Kosten-Token ohne Kosteneinträge anzulegen', async()=>{
  const admin = await account('admin');
  const member = await account('member');
  const adminCookie = await session(admin.email);
  const memberCookie = await session(member.email);
  const bearer = await createToken(admin,{label:'Kostentest',scope:'write'});
  const costCenter = crypto.randomUUID();
  const contact = await saveCore('contacts',{name:'Muster Auftragsservice'}) as {id:string};
  const project = await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact.id,cost_center:costCenter}) as {id:string};
  const firstPageRows = numberedLines(98);
  const original = {...fixtureLine(6000,'andere-dimension',costCenter),id:'00000000-0000-4000-8000-000000000063'};
  const split = {...fixtureLine(4000,null,'unbekannt'),id:'00000000-0000-4000-8000-000000000064',
    entryId:original.entryId,documentId:original.documentId};
  const reversal = {...fixtureLine(-6000,'andere-dimension',costCenter),id:'00000000-0000-4000-8000-000000000065',
    documentId:original.documentId,reversesEntryId:original.entryId};
  const splitReversal = {...fixtureLine(-4000,null,'unbekannt'),id:'00000000-0000-4000-8000-000000000066',
    entryId:reversal.entryId,documentId:original.documentId,reversesEntryId:original.entryId};
  const replacement = {...fixtureLine(2_147_483_648,costCenter,'unbekannt'),id:'00000000-0000-4000-8000-000000000067',
    replacesDocumentId:original.documentId};
  const cursor = split.bookingDate + '_' + split.id;
  const requests: string[] = [];
  await withHaben(request=>{
    const url = new URL(request.url);
    expect(request.method).toBe('GET');
    expect(url.pathname).toBe('/api/v1/ist-kosten');
    expect(url.searchParams.get('from')).toBe(range.from);
    expect(url.searchParams.get('to')).toBe(range.to);
    expect(request.headers.get('authorization')).toBe('Bearer ' + token);
    expect(url.searchParams.has('kost1') || url.searchParams.has('kost2')).toBe(false);
    const after = url.searchParams.get('after');
    requests.push(after ?? '');
    return after === null
      ? Response.json({data:[...firstPageRows,original,split],nextCursor:cursor})
      : Response.json({data:[reversal,splitReversal,replacement],nextCursor:null});
  },async()=>{
    expect((await preview()).status).toBe(401);
    expect((await preview(memberCookie)).status).toBe(403);
    expect((await preview({Authorization:'Bearer ' + bearer.token})).status).toBe(403);
    expect((await preview(adminCookie,{from:range.to,to:range.from})).status).toBe(400);
    expect(requests).toEqual([]);
    const response = await preview(adminCookie);
    expect(response.status).toBe(200);
    const kost2 = await response.json();
    expect(kost2.dimension).toBe('kost2');
    expect(kost2.rows).toHaveLength(103);
    expect(kost2.rows.slice(-5)).toMatchObject([
      {...original,suggestedProjectId:project.id}, {...split,suggestedProjectId:null},
      {...reversal,suggestedProjectId:project.id}, {...splitReversal,suggestedProjectId:null},
      {...replacement,suggestedProjectId:null},
    ]);
    expect(requests).toEqual(['',cursor]);
    process.env.HABEN_COSTS_DIMENSION = 'kost1';
    const alternate = await preview(adminCookie);
    expect(alternate.status).toBe(200);
    const kost1 = await alternate.json();
    expect(kost1.dimension).toBe('kost1');
    expect(kost1.rows.slice(-5)).toMatchObject([
      {...original,suggestedProjectId:null}, {...split,suggestedProjectId:null},
      {...reversal,suggestedProjectId:null}, {...splitReversal,suggestedProjectId:null},
      {...replacement,suggestedProjectId:project.id},
    ]);
    expect(await first(db,'SELECT id FROM costs WHERE reference IN ($1,$2,$3)',
      [original.id,reversal.id,replacement.id])).toBeUndefined();
  });
});

test('Die Vorschau weist unvollständige oder zu große Lieferungen und fehlende Rechte geschlossen ab', async()=>{
  const adminCookie = await session((await account('admin')).email);
  const line = fixtureLine(4000,'muster',null);
  let answer = () => Response.json({data:[],nextCursor:null});
  await withHaben(()=>answer(),async()=>{
    delete process.env.HABEN_COSTS_TOKEN;
    expect((await preview(adminCookie)).status).toBe(503);
    process.env.HABEN_COSTS_TOKEN = token;
    const empty = await preview(adminCookie);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({rows:[]});
    for (const [status,message] of [[404,'Haben-Version'],[403,'ist-kosten:lesen']] as const) {
      answer = () => new Response(null,{status});
      const response = await preview(adminCookie);
      expect(response.status).toBe(502);
      expect(await response.text()).toContain(message);
    }
    for (const payload of [
      {data:[{...line,amount:'4000'}],nextCursor:null},
      {data:[{...line,bookingDate:'2026-03-01'}],nextCursor:null},
      {data:[],nextCursor:line.bookingDate + '_' + line.id},
      {data:[line],nextCursor:line.bookingDate + '_' + line.id},
    ]) {
      answer = () => Response.json(payload);
      expect((await preview(adminCookie)).status).toBe(502);
    }
    const firstPageRows = numberedLines(100,2);
    const last = firstPageRows.at(-1)!;
    const outOfOrder = {...line,id:'00000000-0000-4000-8000-000000000001'};
    const firstPage = {data:firstPageRows,nextCursor:last.bookingDate + '_' + last.id};
    let remainingPages = [firstPage,{data:[outOfOrder],nextCursor:null}];
    answer = ()=>Response.json(remainingPages.shift());
    const invalidOrder = await preview(adminCookie);
    expect(invalidOrder.status).toBe(502);
    expect(await invalidOrder.text()).toContain('nicht aufsteigend');
    remainingPages = [firstPage,{data:[],nextCursor:null}];
    const missingPage = await preview(adminCookie);
    expect(missingPage.status).toBe(502);
    expect(await missingPage.text()).toContain('unvollständige');
    for (const quantity of [500,501]) {
      const lines = Array.from({length:quantity},()=>fixtureLine(4000,'muster',null))
        .sort((left,right)=>left.id < right.id ? -1 : 1);
      let offset = 0;
      answer = ()=>{
        const page = lines.slice(offset,offset+100);
        offset += page.length;
        const last = page.at(-1)!;
        return Response.json({data:page,nextCursor:offset < quantity ? last.bookingDate + '_' + last.id : null});
      };
      const response = await preview(adminCookie);
      expect(response.status).toBe(quantity === 500 ? 200 : 400);
      if (quantity === 500) expect((await response.json()).rows).toHaveLength(500);
      else expect(await response.text()).toContain('einen einzelnen Buchungstag für den schrittweisen Abruf');
    }
  });
});

test('Bestätigung ist sitzungsgebunden und gleicht geteilte Stornos nach neuer Zuordnungsprüfung aus', async()=>{
  const admin = await session((await account('admin')).email);
  const other = await session((await account('admin')).email);
  const contact = await saveCore('contacts',{name:'Muster Auftragsservice'});
  const centers = Array.from({length:3},()=>crypto.randomUUID());
  const [office,event,manual] = await Promise.all(centers.map((cost_center,index)=>saveCore('projects',{
    name:['Büroinstallation','Veranstaltungsbetreuung','Manuelle Zuordnung'][index],contact_id:contact.id,cost_center,
  })));
  const [line1,line2,counter1,counter2,replacement] = numberedLines(5);
  const original = {...line1,amount:6000,costCenters:{kost1:null,kost2:centers[0]}};
  const split = {...line2,amount:4000,entryId:original.entryId,documentId:original.documentId,
    costCenters:{kost1:null,kost2:centers[1]}};
  const cancelA = {...original,id:counter1.id,entryId:counter1.entryId,amount:-6000,reversesEntryId:original.entryId};
  const cancelB = {...split,id:counter2.id,entryId:counter1.entryId,amount:-4000,reversesEntryId:original.entryId};
  const rebooked = {...replacement,amount:7000,costCenters:original.costCenters,replacesDocumentId:original.documentId};
  let upstream: HabenCostLine[] = [original,split];
  await withHaben(()=>Response.json({data:upstream,nextCursor:null}),async()=>{
    try {
      const approval = await previewRevision(admin);
      expect((await confirm(other,approval)).status).toBe(409);
      const firstImport = await confirm(admin,approval);
      expect(firstImport.status).toBe(200);
      expect(await firstImport.json()).toEqual({imported:2});
      expect(await (await confirm(admin,approval)).json()).toEqual({imported:0});
      expect(await projectAmount(office.id)).toBe(6000);
      expect(await projectAmount(event.id)).toBe(4000);
      const originalCost = required(await first<{cost_id:string}>(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[original.id]));

      upstream = [cancelA,cancelB,rebooked];
      const stale = await previewRevision(admin);
      expect((await changeAssignment(admin,originalCost.cost_id,manual.id)).status).toBe(200);
      expect((await confirm(admin,stale)).status).toBe(409);
      expect(await projectAmount(manual.id)).toBe(6000);
      expect(await projectAmount(event.id)).toBe(4000);

      const result = await confirm(admin,await previewRevision(admin));
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({imported:3});
      expect(await projectAmount(office.id)).toBe(7000);
      expect(await projectAmount(event.id)).toBe(0);
      expect(await projectAmount(manual.id)).toBe(0);

      expect((await changeAssignment(admin,originalCost.cost_id,office.id)).status).toBe(409);
      const cost = required(await first<{cost_id:string}>(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[cancelA.id]));
      const detail = await handle(new Request(origin + '/api/v1/integrations/haben/costs/' + cost.cost_id, {headers:admin}));
      expect(detail.status).toBe(200);
      expect(await detail.json()).toMatchObject({amount:-6000,reversesEntryId:original.entryId,documentId:original.documentId});
      const csv = {entries:[{source:'haben-export',reference:original.id,name:'Musterposition',cents:6000}]};
      expect((await call('/costs',csv,admin)).status).toBe(409);
      expect((await call('/costs/import/checked',{entries:[{...csv.entries[0],expected_document:null}]},admin)).status).toBe(409);
      expect((await call('/costs',{entries:[{...csv.entries[0],source:'haben-api'}]},admin)).status).toBe(400);
    } finally {
      await removeHabenCosts();
    }
  });
});

test('Eine konkurrierende Haben-CSV und API-Bestätigung kann nur einen Importweg verbuchen', async()=>{
  const admin = await session((await account('admin')).email);
  const sourceLine = fixtureLine(6000,'muster',null);
  const csv = {source:'haben-export',reference:crypto.randomUUID(),name:'Musterposition',cents:6000};
  await withHaben(()=>Response.json({data:[sourceLine],nextCursor:null}),async()=>{
    try {
      const approval = await previewRevision(admin);
      const [api,exported] = await Promise.all([
        confirm(admin,approval),
        call('/costs/import/checked',{entries:[{...csv,expected_document:null}]},admin),
      ]);
      expect([api.status,exported.status].sort()).toEqual(api.ok ? [200,409] : [201,409]);
      const count = required(await first<{total:number}>(db,`
        SELECT ((SELECT count(*) FROM haben_cost_entries WHERE line_id=$1)
            + (SELECT count(*) FROM costs WHERE source='haben-export' AND reference=$2))::integer AS total
      `,[sourceLine.id,csv.reference]));
      expect(count.total).toBe(1);
      await removeHabenCosts();
      await db.unsafe('DELETE FROM costs WHERE source=$1 AND reference=$2',[csv.source,csv.reference]);
      const beforeCsv = await previewRevision(admin);
      expect((await call('/costs',{entries:[csv]},admin)).status).toBe(201);
      expect(await (await preview(admin)).json()).toMatchObject({revision:null,blockedReason:expect.stringContaining('CSV')});
      expect((await confirm(admin,beforeCsv)).status).toBe(409);
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[sourceLine.id])).toBeUndefined();
    } finally {
      await removeHabenCosts();
      await db.unsafe('DELETE FROM costs WHERE source=$1 AND reference=$2',[csv.source,csv.reference]);
    }
  });
});

test('Gegenzeilen vor dem Original im selben Batch sind zulässig, ein fehlendes Original sperrt die Übernahme', async()=>{
  const admin = await session((await account('admin')).email);
  const [firstLine,secondLine] = numberedLines(2);
  const original = {...secondLine,amount:6000};
  const reversal = {...firstLine,amount:-6000,documentId:original.documentId,reversesEntryId:original.entryId};
  let upstream: HabenCostLine[] = [reversal];
  await withHaben(()=>Response.json({data:upstream,nextCursor:null}),async()=>{
    try {
      expect(await (await preview(admin)).json()).toMatchObject({revision:null,blockedReason:expect.stringContaining('fehlt')});
      upstream = [reversal,original];
      const response = await confirm(admin,await previewRevision(admin));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({imported:2});
    } finally {
      await removeHabenCosts();
    }
  });
});

test('500 Zeilen werden über fünf Seiten gemeinsam übernommen, einschließlich Gegenzeile auf der ersten Seite', async()=>{
  const admin = await session((await account('admin')).email);
  const lines = numberedLines(500);
  const original = {...lines[499],amount:6000};
  lines[499] = original;
  lines[0] = {...lines[0],amount:-6000,documentId:original.documentId,reversesEntryId:original.entryId};
  const cursors = new Map<number,string>();
  for (let offset=100; offset<lines.length; offset+=100) {
    const last = lines[offset-1];
    cursors.set(offset,last.bookingDate + '_' + last.id);
  }
  await withHaben(request=>{
    const after = new URL(request.url).searchParams.get('after');
    const offset = after === null ? 0 : [...cursors].find(([,cursor])=>cursor===after)?.[0];
    if (offset === undefined) return new Response(null,{status:400});
    return Response.json({data:lines.slice(offset,offset+100),nextCursor:cursors.get(offset+100) ?? null});
  },async()=>{
    try {
      const response = await confirm(admin,await previewRevision(admin));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({imported:500});
    } finally {
      await removeHabenCosts();
    }
  });
},20_000);

test('Eine belegte Haben-Referenz rollt auch die übrigen Kostenzeilen der Bestätigung zurück', async()=>{
  const admin = await session((await account('admin')).email);
  const lines = numberedLines(3);
  await withHaben(()=>Response.json({data:lines,nextCursor:null}),async()=>{
    const origin = required(process.env.HABEN_URL);
    const references = lines.map(line=>origin + '#' + line.id);
    const occupied = references[1];
    await db.unsafe(`INSERT INTO costs(source,reference,name,cents) VALUES('haben-api',$1,'Muster Altbestand',19)`,[occupied]);
    try {
      const response = await confirm(admin,await previewRevision(admin));
      expect(response.status).toBe(409);
      expect(await response.text()).toContain('Die Haben-API-Referenz wird bereits');
      const costs = await db.unsafe(
        `SELECT reference,cents FROM costs WHERE source='haben-api' AND reference=ANY($1::text[])`,[references],
      );
      expect(Array.from(costs)).toEqual([{reference:occupied,cents:19}]);
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE origin=$1',[origin])).toBeUndefined();
    } finally {
      await removeHabenCosts();
      await db.unsafe(`DELETE FROM costs WHERE source='haben-api' AND reference=$1`,[occupied]);
    }
  });
});

async function dayStep(cookie:Record<string,string>, input:HabenCostDayInput):Promise<HabenCostDayResponse> {
  const response = await call('/integrations/haben/costs/day',input,cookie);
  expect(response.status).toBe(200);
  return response.json();
}

function serveDay(lines:HabenCostLine[], request:Request) {
  const params = new URL(request.url).searchParams;
  expect(params.get('from')).toBe('2026-02-01');
  expect(params.get('to')).toBe('2026-02-01');
  expect(params.get('limit')).toBe('100');
  const after = params.get('after')?.slice(11) ?? '';
  const remaining = lines.filter(line=>line.id>after);
  const data = remaining.slice(0,100);
  const last = data.at(-1);
  return Response.json({data,nextCursor:remaining.length>100 && last ? last.bookingDate+'_'+last.id : null});
}

async function finishDaySteps(cookie:Record<string,string>, start:HabenCostDayResponse, pages:number) {
  let current = start;
  for (let page=0;page<pages;page++) {
    expect(current.phase).toBe(start.phase);
    current = await dayStep(cookie,{action:'advance',id:start.id});
    expect(current.rows.length).toBeLessThanOrEqual(100);
  }
  return current;
}

test.each([501,1200])('Ein Buchungstag mit %i Zeilen wird abschnittsweise geprüft und atomar bestätigt',async quantity=>{
  const admin = await session((await account('admin')).email);
  const other = await session((await account('admin')).email);
  const center = crypto.randomUUID();
  const contact = await saveCore('contacts',{name:'Muster Auftragsservice'}) as {id:string};
  const project = await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact.id,cost_center:center}) as {id:string};
  const lines = numberedLines(quantity);
  const original = {...lines[500],amount:6400,costCenters:{kost1:null,kost2:center}};
  lines[500] = original;
  lines[0] = {...lines[0],amount:-6400,costCenters:original.costCenters,reversesEntryId:original.entryId};
  await withHaben(request=>serveDay(lines,request),async()=>{
    try {
      const start = await dayStep(admin,{action:'start',day:'2026-02-01'});
      const foreign = await call('/integrations/haben/costs/day',{action:'advance',id:start.id},other);
      expect(foreign.status).toBe(409);
      const pages = Math.ceil(quantity/100);
      const ready = await finishDaySteps(admin,start,pages);
      expect(ready).toMatchObject({phase:'ready',count:quantity,blockedReason:null});
      expect(ready.rows[0]).toMatchObject({id:lines[0].id,suggestedProjectId:project.id});
      const page = await dayStep(admin,{action:'preview',id:start.id,offset:500});
      expect(page.rows[0]).toMatchObject({id:original.id,suggestedProjectId:project.id});
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE origin=$1',[ready.origin])).toBeUndefined();
      const checking = await dayStep(admin,{action:'confirm',id:start.id});
      const complete = await finishDaySteps(admin,checking,pages);
      expect(complete).toMatchObject({phase:'done',imported:quantity});
      expect(await projectAmount(project.id)).toBe(0);
      expect(await dayStep(admin,{action:'advance',id:start.id})).toMatchObject({phase:'done',imported:quantity});
      const stored = await first<{count:number}>(db,'SELECT count(*)::int AS count FROM haben_cost_entries WHERE origin=$1',[ready.origin]);
      expect(stored?.count).toBe(quantity);
    } finally {
      await removeHabenCosts();
    }
  });
},30_000);

test('Eine rückdatierte Zeile vor dem Cursor macht die Tagesvorschau ungültig',async()=>{
  const admin = await session((await account('admin')).email);
  const lines = numberedLines(501,2);
  await withHaben(request=>serveDay(lines,request),async()=>{
    const start = await dayStep(admin,{action:'start',day:'2026-02-01'});
    const ready = await finishDaySteps(admin,start,6);
    expect(ready.count).toBe(501);
    lines.unshift(numberedLines(1)[0]);
    const checking = await dayStep(admin,{action:'confirm',id:start.id});
    await finishDaySteps(admin,checking,5);
    const failed = await call('/integrations/haben/costs/day',{action:'advance',id:start.id},admin);
    expect(failed.status).toBe(409);
    expect(await failed.text()).toContain('nicht mehr aktuell');
    expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE origin=$1',[ready.origin])).toBeUndefined();
  });
},20_000);

test('Eine während der Prüfung vor dessen Cursor eingefügte Buchung wird beim nächsten Tagesabruf genau einmal ergänzt',async()=>{
  const admin = await session((await account('admin')).email);
  const lines = numberedLines(501,2);
  await withHaben(request=>serveDay(lines,request),async()=>{
    try {
      const start = await dayStep(admin,{action:'start',day:'2026-02-01'});
      await finishDaySteps(admin,start,6);
      await dayStep(admin,{action:'confirm',id:start.id});
      const partial = await dayStep(admin,{action:'advance',id:start.id});
      expect(partial.count).toBe(100);
      lines.unshift(numberedLines(1)[0]);
      expect(await finishDaySteps(admin,partial,5)).toMatchObject({phase:'done',imported:501});
      const retry = await dayStep(admin,{action:'start',day:'2026-02-01'});
      await finishDaySteps(admin,retry,6);
      const second = await dayStep(admin,{action:'confirm',id:retry.id});
      expect(await finishDaySteps(admin,second,6)).toMatchObject({phase:'done',imported:1});
      const stored = await first<{count:number}>(db,'SELECT count(*)::int AS count FROM haben_cost_entries WHERE origin=$1',[retry.origin]);
      expect(stored?.count).toBe(502);
    } finally {
      await removeHabenCosts();
    }
  });
},30_000);

test.each([1500,1501])('Tagesvorschau prüft die Grenze bei %i Zeilen ohne Kostenbuchung',async quantity=>{
  const admin = await session((await account('admin')).email);
  const lines = numberedLines(quantity);
  await withHaben(request=>serveDay(lines,request),async()=>{
    const start = await dayStep(admin,{action:'start',day:'2026-02-01'});
    const partial = await finishDaySteps(admin,start,14);
    expect(partial.count).toBe(1400);
    const response = await call('/integrations/haben/costs/day',{action:'advance',id:start.id},admin);
    expect(response.status).toBe(quantity===1500 ? 200 : 400);
    if (quantity===1500) expect(await response.json()).toMatchObject({phase:'ready',count:1500});
    else expect(await response.text()).toContain('1.500 Ist-Kosten-Zeilen');
    expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE origin=$1',[start.origin])).toBeUndefined();
  });
},20_000);

test.each(['Importsperre','Projektzeilensperre'])('Eine während der %s abgelaufene Tagesvorschau schreibt keine Kosten',async lock=>{
  const admin = await session((await account('admin')).email);
  const center = crypto.randomUUID();
  const contact = await saveCore('contacts',{name:'Muster Auftragsservice'}) as {id:string};
  const project = await saveCore('projects',{name:'Muster Büroinstallation',contact_id:contact.id,cost_center:center}) as {id:string};
  const lines = numberedLines(1);
  lines[0].costCenters.kost2 = center;
  const importLock = lock === 'Importsperre';
  await withHaben(request=>serveDay(lines,request),async()=>{
    const start = await dayStep(admin,{action:'start',day:'2026-02-01'});
    await finishDaySteps(admin,start,1);
    await dayStep(admin,{action:'confirm',id:start.id});
    let pending:Promise<Response>|undefined;
    await db.begin(async blocker=>{
      if (importLock) await blocker.unsafe('SELECT pg_advisory_xact_lock(61714,1)');
      else await blocker.unsafe('SELECT id FROM projects WHERE id=$1 FOR UPDATE',[project.id]);
      await db.unsafe(`UPDATE haben_cost_day_previews SET expires_at=clock_timestamp()+interval '5 seconds' WHERE id=$1`,[start.id]);
      pending = call('/integrations/haben/costs/day',{action:'advance',id:start.id},admin);
      const deadline = Date.now()+4500;
      do {
        const waiter = importLock
          ? await first(db,`SELECT 1 FROM pg_locks WHERE locktype='advisory'
            AND classid=61714 AND objid=1 AND objsubid=2 AND NOT granted`)
          : await first(db,`SELECT 1 FROM pg_stat_activity WHERE wait_event_type='Lock'
            AND query LIKE 'SELECT id,cost_center FROM projects WHERE cost_center IN%'`);
        if (waiter) break;
        if (Date.now()>=deadline) throw new Error('Bestätigung wartete nicht auf die gehaltene Sperre.');
        await Bun.sleep(20);
      } while (true);
      await blocker.unsafe(`SELECT pg_sleep(GREATEST(0,EXTRACT(EPOCH FROM expires_at-clock_timestamp()))+0.01)
        FROM haben_cost_day_previews WHERE id=$1`,[start.id]);
    });
    expect((await required(pending)).status).toBe(409);
    expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE origin=$1',[start.origin])).toBeUndefined();
  });
},20_000);

test('Ein während des Haben-Abrufs gesperrtes Administratorkonto kann nicht mehr bestätigen', async()=>{
  const person = await account('admin');
  const importing = await session(person.email);
  const other = await session((await account('admin')).email);
  const line = fixtureLine(6000,null,null);
  const captured = Promise.withResolvers<void>();
  const resume = Promise.withResolvers<void>();
  let pause = false;
  await withHaben(async ()=>{
    if (pause) {
      captured.resolve();
      await resume.promise;
    }
    return Response.json({data:[line],nextCursor:null});
  },async()=>{
    try {
      const approval = await previewRevision(importing);
      pause = true;
      const pending = confirm(importing,approval);
      try {
        await captured.promise;
        const blocked = await call('/users/' + person.id + '/access',{blocked:true},other,'PATCH');
        expect(blocked.status).toBe(200);
      } finally {
        resume.resolve();
      }
      expect((await pending).status).toBe(403);
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[line.id])).toBeUndefined();
    } finally {
      await removeHabenCosts();
    }
  });
});


function dayStatus(headers:Record<string,string> = {}) {
  return handle(new Request(origin+'/api/v1/integrations/haben/costs/day/status',{headers}));
}

test('Tagesimportstatus ist sitzungsgebunden, lesend und nach Bestätigung mit null Zeilen sichtbar',async()=>{
  const adminAccount=await account('admin');
  const admin=await session(adminAccount.email);
  const otherSession=await session(adminAccount.email);
  const member=await session((await account('member')).email);
  const bearer=await createToken(adminAccount,{label:'Muster Tagesstatus',scope:'write'});
  const line=fixtureLine(1500,null,null);
  let calls=0;
  await withHaben(()=>{
    calls++;
    return Response.json({data:[line],nextCursor:null});
  },async()=>{
    try {
      expect((await dayStatus()).status).toBe(401);
      expect((await dayStatus(member)).status).toBe(403);
      expect((await dayStatus({Authorization:'Bearer '+bearer.token})).status).toBe(403);
      expect(await (await dayStatus(admin)).json()).toEqual({operation:null});
      const day=await dayStep(admin,{action:'start',day:line.bookingDate});
      expect(await (await dayStatus(admin)).json()).toEqual({operation:null});
      await dayStep(admin,{action:'advance',id:day.id});
      await dayStep(admin,{action:'confirm',id:day.id});
      const before=await first(db,'SELECT expires_at FROM haben_cost_day_previews WHERE id=$1',[day.id]);
      expect(await (await dayStatus(admin)).json()).toEqual({operation:{id:day.id,day:day.day,phase:'verify',imported:null}});
      expect(await (await dayStatus(otherSession)).json()).toEqual({operation:null});
      const wrongAccount={...admin,'Desk-Expected-Account':crypto.randomUUID()};
      expect((await dayStatus(wrongAccount)).status).toBe(403);
      expect((await call('/integrations/haben/costs/day',{action:'start',day:day.day,expected:null},wrongAccount)).status).toBe(403);
      expect(await first(db,'SELECT expires_at FROM haben_cost_day_previews WHERE id=$1',[day.id])).toEqual(before);
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[line.id])).toBeUndefined();
      expect(calls).toBe(1);

      process.env.HABEN_COSTS_DIMENSION='kost1';
      const changedSource=await call('/integrations/haben/costs/day',{action:'advance',id:day.id},admin);
      expect(changedSource.status).toBe(409);
      expect(await changedSource.json()).toMatchObject({code:'haben_day_source_changed'});
      expect(calls).toBe(1);
      process.env.HABEN_COSTS_DIMENSION='kost2';
      expect(await dayStep(admin,{action:'advance',id:day.id})).toMatchObject({phase:'done',imported:1});
      const done=await (await dayStatus(admin)).json();
      expect(done).toEqual({operation:{id:day.id,day:day.day,phase:'done',imported:1}});
      const replay=await dayStep(admin,{action:'start',day:day.day});
      await dayStep(admin,{action:'advance',id:replay.id});
      await dayStep(admin,{action:'confirm',id:replay.id});
      expect(await dayStep(admin,{action:'advance',id:replay.id})).toMatchObject({phase:'done',imported:0});
      expect(await (await dayStatus(admin)).json()).toEqual({operation:{id:replay.id,day:day.day,phase:'done',imported:0}});
      expect(calls).toBe(4);

      await db.unsafe("UPDATE haben_cost_day_previews SET expires_at=clock_timestamp()-interval '1 second' WHERE id=$1",[replay.id]);
      expect(await (await dayStatus(admin)).json()).toEqual({operation:null});
      const expired=await call('/integrations/haben/costs/day',{action:'confirm',id:replay.id},admin);
      expect(expired.status).toBe(409);
      expect(await expired.json()).toMatchObject({code:'haben_day_stale'});
      expect(calls).toBe(4);
      expect((await call('/logout',{},admin)).status).toBe(200);
      expect((await dayStatus(admin)).status).toBe(401);
    } finally {
      await removeHabenCosts();
    }
  });
});

test('Bedingter Tagesstart schützt einen neuen oder unter derselben ID abgeschlossenen Stand',async()=>{
  const admin=await session((await account('admin')).email);
  const line=fixtureLine(1500,null,null);
  await withHaben(()=>Response.json({data:[line],nextCursor:null}),async()=>{
    try {
      const idle=await (await dayStatus(admin)).json() as HabenCostDayStatus;
      expect(idle.operation).toBeNull();
      const day=await dayStep(admin,{action:'start',day:line.bookingDate,expected:null});
      await dayStep(admin,{action:'advance',id:day.id});
      await dayStep(admin,{action:'confirm',id:day.id});
      const record=()=>first(db,'SELECT id,phase,imported,expires_at FROM haben_cost_day_previews WHERE id=$1',[day.id]);
      const verifying=await record();
      const staleStart=await call('/integrations/haben/costs/day',{action:'start',day:line.bookingDate,expected:null},admin);
      expect(staleStart.status).toBe(409);
      expect(await staleStart.json()).toMatchObject({code:'haben_day_state_changed'});
      expect(await record()).toEqual(verifying);

      const observed={id:day.id,phase:'verify'};
      expect(await dayStep(admin,{action:'advance',id:day.id})).toMatchObject({phase:'done',imported:1});
      const completed=await record();
      const newDay='2026-02-02';
      const outdated=await call('/integrations/haben/costs/day',{action:'start',day:newDay,expected:observed},admin);
      expect(outdated.status).toBe(409);
      expect(await record()).toEqual(completed);
      expect(await (await dayStatus(admin)).json()).toEqual({operation:{id:day.id,day:day.day,phase:'done',imported:1}});
      const replacement=await dayStep(admin,{action:'start',day:newDay,expected:{id:day.id,phase:'done'}});
      expect(replacement).toMatchObject({phase:'prepare',day:newDay});
      expect(replacement.id).not.toBe(day.id);
      expect(await first(db,'SELECT cost_id FROM haben_cost_entries WHERE line_id=$1',[line.id])).toBeDefined();
    } finally {
      await removeHabenCosts();
    }
  });
});
