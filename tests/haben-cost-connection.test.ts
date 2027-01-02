import { expect,test } from 'bun:test';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Die Ist-Kosten-Prüfung braucht eine isolierte Testdatenbank.');
const { db,first }=await import('../src/server/db');
const { handle }=await import('../src/server/api');
const { createAccount,createToken }=await import('../src/server/auth');
const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password='muster-pruefpasswort';
const remoteToken='muster-haben-ist-kosten';
const path='/api/v1/integrations/haben/costs/check';
const settings=['HABEN_URL','HABEN_TOKEN','HABEN_COSTS_TOKEN','HABEN_COSTS_DIMENSION'] as const;

async function person(role:'admin'|'member') {
  const email=crypto.randomUUID()+'@example.test';
  const account=(await createAccount({role,name:'Muster Ist-Kosten',email,password}))!;
  const response=await handle(new Request(origin+'/api/v1/login',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password})}));
  expect(response.status).toBe(200);
  return {account,cookie:response.headers.get('Set-Cookie')!.split(';')[0]};
}

function check(headers:Record<string,string>) {
  return handle(new Request(origin+path,{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json',...headers},body:'{}'}));
}

async function withHaben(fetch:(request:Request)=>Response|Promise<Response>,run:(habenOrigin:string)=>Promise<void>) {
  const config=settings.map(key=>[key,process.env[key]] as const);
  const service=Bun.serve({hostname:'127.0.0.1',port:0,idleTimeout:20,fetch});
  Object.assign(process.env,{HABEN_URL:service.url.origin,HABEN_TOKEN:'kontakt-token',
    HABEN_COSTS_TOKEN:remoteToken,HABEN_COSTS_DIMENSION:'kost2'});
  try {
    await run(service.url.origin);
  } finally {
    for(const [key,value] of config) {
      if(value===undefined) delete process.env[key];
      else process.env[key]=value;
    }
    service.stop(true);
  }
}

const line={
  id:'1a88f68a-3bd8-41e5-bc57-b7f091bd0087',entryId:'f860935e-4722-42fa-b2ca-32e123dc9712',
  bookingDate:'2026-03-02',costCenters:{kost1:null,kost2:'MUSTER-564'},amount:2010,currency:'EUR',
  documentId:null,reversesEntryId:null,replacesDocumentId:null,
};
const lineCursor=line.bookingDate+'_'+line.id;

function counts() {
  return first(db,`SELECT (SELECT count(*) FROM costs) AS costs,
    (SELECT count(*) FROM haben_cost_entries) AS entries,
    (SELECT count(*) FROM haben_cost_day_previews) AS previews`);
}

test('Ist-Kosten-Check verwendet ausschließlich den Kostentoken für eine lesende Einzelseite',async()=>{
  const admin=await person('admin');
  const member=await person('member');
  const deskToken=await createToken(admin.account,{label:'Muster Ist-Kosten',scope:'write'});
  const calls:string[][]=[];
  let responseBody:{data:typeof line[];nextCursor:string|null}={data:[],nextCursor:null};
  await withHaben(request=>{
    calls.push([request.method,new URL(request.url).pathname+new URL(request.url).search,request.headers.get('Authorization') ?? '']);
    return Response.json(responseBody);
  },async habenOrigin=>{
    const before=await counts();
    expect((await check({})).status).toBe(401);
    expect((await check({Cookie:member.cookie})).status).toBe(403);
    expect((await check({Authorization:'Bearer '+deskToken.token})).status).toBe(403);
    expect(calls).toEqual([]);

    for(const page of [{data:[],nextCursor:null},{data:[line],nextCursor:null},{data:[line],nextCursor:lineCursor}]) {
      responseBody=page;
      const response=await check({Cookie:admin.cookie});
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({origin:habenOrigin,dimension:'kost2'});
      expect(calls.splice(0)).toEqual([['GET','/api/v1/ist-kosten?limit=1','Bearer '+remoteToken]]);
    }
    expect(await counts()).toEqual(before);
  });
});

test('Ist-Kosten-Check meldet Konfiguration, Rechte und ungültige Antworten ohne Inhalte offenzulegen',async()=>{
  const admin=await person('admin');
  let upstream=401;
  let calls=0;
  let payload:unknown;
  await withHaben(()=>{
    calls++;
    return upstream===200 ? Response.json(payload) : new Response(remoteToken,{status:upstream});
  },async()=>{
    for(const [status,hint] of [[401,'HABEN_COSTS_TOKEN'],[403,'ist-kosten:lesen'],[404,'Haben-Version'],[500,'Erreichbarkeit']] as const) {
      upstream=status;
      const response=await check({Cookie:admin.cookie});
      expect(response.status).toBe(502);
      expect((await response.text())).toContain(hint);
    }
    upstream=200;
    for(const page of [{data:[line,line],nextCursor:null},{data:[],nextCursor:lineCursor},
      {data:[line],nextCursor:'2026-03-03_'+line.id},{data:[{secret:remoteToken}],nextCursor:null}]) {
      payload=page;
      const response=await check({Cookie:admin.cookie});
      expect(response.status).toBe(502);
      const body=await response.text();
      expect(body).toContain('Ist-Kosten');
      expect(body).not.toContain(line.id);
      expect(body).not.toContain(remoteToken);
    }
    expect(calls).toBe(8);
    const validOrigin=process.env.HABEN_URL;
    process.env.HABEN_URL=validOrigin+'/unerwarteter-pfad';
    const base=await check({Cookie:admin.cookie});
    expect(base.status).toBe(503);
    expect(await base.text()).toContain('HABEN_URL');
    process.env.HABEN_URL=validOrigin;
    process.env.HABEN_COSTS_DIMENSION='falsch';
    const dimension=await check({Cookie:admin.cookie});
    expect(dimension.status).toBe(503);
    expect(await dimension.text()).toContain('HABEN_COSTS_DIMENSION');
    process.env.HABEN_COSTS_DIMENSION='kost2';
    for (const tokenValue of [undefined,'   ']) {
      if(tokenValue===undefined) delete process.env.HABEN_COSTS_TOKEN;
      else process.env.HABEN_COSTS_TOKEN=tokenValue;
      const token=await check({Cookie:admin.cookie});
      expect(token.status).toBe(503);
      expect(await token.text()).toContain('HABEN_COSTS_TOKEN');
    }
    expect(calls).toBe(8);
  });
});

test('Ist-Kosten-Check beendet einen zu langsamen Abruf ohne Rohantwort',async()=>{
  const admin=await person('admin');
  let calls=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  let upstreamResponded=false;
  await withHaben(()=>{
    calls++;
    return new Promise(resolve=>{
      timer=setTimeout(()=>{
        upstreamResponded=true;
        resolve(Response.json({data:[line],nextCursor:null}));
      },14_000);
    });
  },async()=>{
    try {
      const started=performance.now();
      const response=await check({Cookie:admin.cookie});
      expect(performance.now()-started).toBeGreaterThanOrEqual(11_000);
      expect(upstreamResponded).toBe(false);
      expect(response.status).toBe(502);
      const body=await response.text();
      expect(body).toContain('Erreichbarkeit');
      expect(body).not.toContain(remoteToken);
      expect(calls).toBe(1);
    } finally {
      clearTimeout(timer);
    }
  });
},17_000);
