import { expect, test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount, createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db, first } from '../src/server/db';
import { required } from '../src/server/errors';

const database = process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

const origin = process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password = 'muster-test-passwort';
const range = { from:'2026-02-01', to:'2026-02-28' };
const jsonHeaders = { Origin:origin, 'Content-Type':'application/json' };
const token = 'muster-nur-leserecht';

const call = (path: string, input: object, headers: Record<string,string> = {}) =>
  handle(new Request(origin + '/api/v1' + path, { method:'POST', headers:{...jsonHeaders,...headers}, body:JSON.stringify(input) }));
const preview = (headers?: Record<string,string>, input = range) => call('/integrations/haben/costs/preview', input, headers);

async function session(email: string) {
  const response = await call('/login', { email, password });
  expect(response.status).toBe(200);
  const cookie = required(response.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value)));
  return { Cookie:cookie.split(';')[0] };
}

function fixtureLine(amount: number, kost1: string | null, kost2: string | null) {
  return {
    id:crypto.randomUUID(), entryId:crypto.randomUUID(), bookingDate:'2026-02-01',
    costCenters:{kost1,kost2}, amount, currency:'EUR', documentId:crypto.randomUUID(),
    reversesEntryId:null as string|null, replacesDocumentId:null,
  };
}

function numberedLines(quantity: number, start = 1) {
  return Array.from({length:quantity},(_,index)=>({
    ...fixtureLine(0,null,null),
    id:'00000000-0000-4000-8000-' + (start + index).toString(16).padStart(12,'0'),
  }));
}

async function withHaben(fetch: (request: Request) => Response, run: () => Promise<void>) {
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
    }
  });
});
