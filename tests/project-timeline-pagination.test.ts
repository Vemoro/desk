import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { projectHistoryResponse,projectTimelineResponse,type ProjectTimelineEntry } from '../src/server/contracts';
import { saveCore } from '../src/server/core';
import { db } from '../src/server/db';
import { required } from '../src/server/errors';
import { fixture } from './fixture';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1';

function request(path:string,token?:string,input?:object) {
  return handle(new Request(endpoint+path,{
    method:input ? 'PATCH' : 'GET',
    headers:{...(token && {Authorization:`Bearer ${token}`}),...(input && {'Content-Type':'application/json'})},
    body:input && JSON.stringify(input),
  }));
}

async function createTokenAccount(scope:'read'|'write',name:string) {
  const account=required(await createAccount({role:'admin',name,email:`${crypto.randomUUID()}@example.test`,
    password:'muster-test-passwort'}));
  const {token}=await createToken(account,{label:'Projektverlauf',scope});
  return {account,token};
}

async function removeAccounts(...ids:string[]) {
  await db.unsafe('DELETE FROM api_tokens WHERE user_id=ANY($1::uuid[])',[ids]);
  await db.unsafe('DELETE FROM users WHERE id=ANY($1::uuid[])',[ids]);
}

async function removeFixture(data:Awaited<ReturnType<typeof fixture>>) {
  await db.unsafe('DELETE FROM movements WHERE project_id=$1',[data.project]);
  await db.unsafe('DELETE FROM projects WHERE id=$1',[data.project]);
  await db.unsafe('DELETE FROM contacts WHERE id=$1',[data.contact]);
  await db.unsafe('DELETE FROM items WHERE id=ANY($1::uuid[])',[[data.material,data.equipment]]);
  await db.unsafe('DELETE FROM locations WHERE id=$1',[data.location]);
}

const anchor=(row:ProjectTimelineEntry)=>`${row.kind}:${row.id}`;
const sequence=(start:number,length:number)=>Array.from({length},(_,index)=>start+index);

async function insertTimeline(data:Awaited<ReturnType<typeof fixture>>,actor:string) {
  const prefix=crypto.randomUUID().slice(0,-3);
  const eventId=(value:number)=>prefix+value.toString(16).padStart(3,'0');
  const timestamp=(microseconds:number)=>`2000-01-01T08:00:00.123${microseconds}Z`;
  const shared=eventId(3);
  const newer=eventId(9);
  const older=eventId(1);
  const reservation=eventId(2);
  const nextStage=eventId(4);
  const newestStages=sequence(100,48);
  const oldestStages=sequence(200,46);
  await db.unsafe(`INSERT INTO project_history(id,project_id,actor_id,kind,source,previous_status,status,created_at)
    SELECT ($1 || lpad(to_hex(n),3,'0'))::uuid,$2,$3,'stage','desk','inquiry','planning',
      CASE WHEN n<200 THEN $4::timestamptz ELSE $5::timestamptz END
    FROM unnest($6::integer[]) AS n`,[prefix,data.project,actor,timestamp(789),timestamp(100),[...newestStages,...oldestStages]]);
  // The movement at the page boundary shares both its UUID and its exact timestamp with two other sources.
  await db.unsafe(`INSERT INTO movements(id,item_id,location_id,project_id,actor_id,action,quantity,created_at)
    VALUES ($1,$2,$3,$4,$5,'receive',1,$6),($7,$2,$3,$4,$5,'receive',1,$8),($9,$2,$3,$4,$5,'receive',1,$10)`,
    [shared,data.material,data.location,data.project,actor,timestamp(456),newer,timestamp(457),older,timestamp(455)]);
  await db.unsafe(`INSERT INTO project_history(id,project_id,actor_id,kind,source,previous_status,status,created_at)
    VALUES ($1,$4,$5,'stage','desk','inquiry','planning',$6),($2,$4,$5,'stage','desk','inquiry','planning',$6),
      ($3,$4,$5,'reservation','desk',NULL,'firm',$6)`,[nextStage,shared,reservation,data.project,actor,timestamp(456)]);
  await db.unsafe(`INSERT INTO reservation_period_history(id,project_id,actor_id,previous_starts_at,previous_ends_at,
      starts_at,ends_at,created_at)
    VALUES ($1,$2,$3,'2000-02-01T08:00:00Z','2000-02-01T09:00:00Z','2000-02-01T09:00:00Z','2000-02-01T10:00:00Z',$4)`,
    [shared,data.project,actor,timestamp(456)]);
  return [
    ...newestStages.map(id=>'stage:'+eventId(id)),
    'movement:'+newer,'movement:'+shared,'reservation:'+reservation,'reservation_period:'+shared,
    'stage:'+shared,'stage:'+nextStage,'movement:'+older,
    ...oldestStages.map(id=>'stage:'+eventId(id)),
  ];
}

test('Projektverlauf setzt über neue Statuswechsel, gleiche UUIDs und Mikrosekunden hinweg exakt fort',async()=>{
  const data=await fixture(saveCore,'Muster Büroinstallation');
  const reader=await createTokenAccount('read','Muster Verlauf');
  const writer=await createTokenAccount('write','Muster Projektleitung');
  const project=`/projects/${data.project}`;
  async function page(query:string) {
    const response=await request(project+'/timeline?'+query,reader.token);
    expect(response.status).toBe(200);
    return projectTimelineResponse.parse(await response.json());
  }
  try {
    const expected=await insertTimeline(data,reader.account.id);
    expect(expected).toHaveLength(101);
    const legacy=await page('limit=101');
    expect(legacy.map(anchor)).toEqual(expected);
    expect(await page('limit=50&offset=50')).toEqual(legacy.slice(50,100));
    const history=await request(project+'/history?limit=8&offset=48',reader.token);
    expect(history.status).toBe(200);
    expect(projectHistoryResponse.parse(await history.json())).toEqual(
      legacy.filter(row=>row.kind!=='reservation_period').slice(48,56).map(({period_change,...row})=>row));

    const first=await page('cursor=start&limit=50&offset=0');
    expect(first).toEqual(legacy.slice(0,50));
    const change=await request(project+'/stage',writer.token,{stage:'planning'});
    expect(change.status).toBe(200);
    expect(await change.json()).toMatchObject({stage:'planning'});
    expect(await page('limit=1&offset=50')).toEqual([required(first.at(-1))]);

    const second=await page('limit=50&cursor='+anchor(required(first.at(-1))));
    expect(second[0] && anchor(second[0])).toBe(expected[50]);
    expect(second).toHaveLength(50);
    const third=await page('limit=50&cursor='+anchor(required(second.at(-1))));
    expect(third).toHaveLength(1);
    expect([...first,...second,...third]).toEqual(legacy);
    expect(await page('limit=50&cursor='+anchor(required(third.at(-1))))).toEqual([]);
    const refreshed=await page('limit=2&cursor=start');
    expect(refreshed).toEqual([
      expect.objectContaining({kind:'stage',status:'planning',previous_status:'inquiry',source:'desk',actor_id:writer.account.id}),
      legacy[0],
    ]);

    for (const index of [48,50,51,52,53]) {
      expect(await page('limit=1&cursor='+expected[index])).toEqual([legacy[index+1]]);
    }
  } finally {
    await removeFixture(data);
    await removeAccounts(reader.account.id,writer.account.id);
  }
});

test('Projektverlauf wahrt Leserechte und lehnt ungültige oder projektfremde Anker ab',async()=>{
  const data=await fixture(saveCore,'Muster leerer Verlauf');
  const other=await fixture(saveCore,'Muster fremder Verlauf');
  const reader=await createTokenAccount('read','Muster Verlauf');
  const project=`/projects/${data.project}`;
  try {
    const foreignId=crypto.randomUUID();
    await db.unsafe(`INSERT INTO project_history(id,project_id,kind,source,previous_status,status)
      VALUES ($1,$2,'stage','desk','inquiry','planning')`,[foreignId,other.project]);
    const foreign=await request(`/projects/${other.project}/timeline`,reader.token);
    expect(foreign.status).toBe(200);
    expect(await foreign.json()).toEqual([expect.objectContaining({id:foreignId,kind:'stage'})]);
    for (const path of ['/timeline','/timeline?cursor=start','/history']) {
      expect((await request(project+path)).status).toBe(401);
      const empty=await request(project+path,reader.token);
      expect(empty.status).toBe(200);
      expect(await empty.json()).toEqual([]);
      expect((await request('/projects/'+crypto.randomUUID()+path,reader.token)).status).toBe(404);
    }
    expect((await request(project+'/stage',reader.token,{stage:'planning'})).status).toBe(403);
    const invalid=[
      'cursor=', 'cursor=unbekannt','cursor=stage:keine-uuid','cursor=anderes:'+foreignId,
      'cursor='+foreignId,'cursor=stage:'+crypto.randomUUID(),'cursor=stage:'+foreignId,
      'cursor=reservation:'+foreignId,'cursor=start&offset=1',
    ];
    const invalidPaths=[
      ...invalid.map(query=>project+'/timeline?'+query),
      ...['cursor=reservation:'+foreignId,'cursor=stage:'+foreignId+'&offset=1'].map(query=>
        `/projects/${other.project}/timeline?`+query),
    ];
    const statuses=await Promise.all(invalidPaths.map(async path=>(await request(path,reader.token)).status));
    expect(Object.fromEntries(invalidPaths.map((path,index)=>[path,statuses[index]])))
      .toEqual(Object.fromEntries(invalidPaths.map(path=>[path,400])));
  } finally {
    await removeFixture(data);
    await removeFixture(other);
    await removeAccounts(reader.account.id);
  }
});
