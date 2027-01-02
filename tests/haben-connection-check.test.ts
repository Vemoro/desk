import { expect,test } from 'bun:test';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Die Haben-Prüfung braucht eine isolierte Testdatenbank.');
const { db,first }=await import('../src/server/db');
const { handle }=await import('../src/server/api');
const { createAccount,createToken }=await import('../src/server/auth');
const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
const password='muster-test-passwort';
const remoteToken='muster-haben-check';
const path='/api/v1/kontakte?limit=1&offset=0';

async function session(email:string) {
  const response=await handle(new Request(origin+'/api/v1/login',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({email,password})}));
  expect(response.status).toBe(200);
  return response.headers.get('Set-Cookie')!.split(';')[0];
}

function check(headers:Record<string,string>) {
  return handle(new Request(origin+'/api/v1/integrations/haben/check',{method:'POST',
    headers:{Origin:origin,'Content-Type':'application/json',...headers},body:'{}'}));
}

async function withHaben(fetch:(request:Request)=>Response,run:(habenOrigin:string)=>Promise<void>) {
  const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch});
  const previousUrl=process.env.HABEN_URL;
  const previousToken=process.env.HABEN_TOKEN;
  try {
    process.env.HABEN_URL=service.url.origin;
    process.env.HABEN_TOKEN=remoteToken;
    await run(service.url.origin);
  } finally {
    if(previousUrl===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previousUrl;
    if(previousToken===undefined) delete process.env.HABEN_TOKEN; else process.env.HABEN_TOKEN=previousToken;
    service.stop(true);
  }
}

function createPerson(role:'admin'|'member') {
  return createAccount({role,name:'Muster Kontaktprüfung',email:crypto.randomUUID()+'@example.test',password});
}

test('Haben-Kontaktprüfung liest nur auf Anfrage einer Administratorsitzung und speichert keine Kontakte',async()=>{
  const admin=(await createPerson('admin'))!;
  const member=(await createPerson('member'))!;
  const adminCookie=await session(admin.email);
  const memberCookie=await session(member.email);
  const token=await createToken(admin,{label:'Muster Kontaktprüfung',scope:'write'});
  const contact={id:crypto.randomUUID(),name:'Muster Geheimer Kontakt',email:'kontakt@example.test',telefon:'',archived:false};
  const calls:string[]=[];
  let data:(typeof contact)[]=[];
  await withHaben(request=>{
    calls.push(request.method+' '+new URL(request.url).pathname+new URL(request.url).search);
    if(request.headers.get('authorization')!=='Bearer '+remoteToken) return new Response(null,{status:401});
    return Response.json({data,total:data.length,limit:1,offset:0});
  },async habenOrigin=>{
    expect((await check({})).status).toBe(401);
    expect((await check({Cookie:memberCookie})).status).toBe(403);
    expect((await check({Authorization:'Bearer '+token.token})).status).toBe(403);
    expect(calls).toEqual([]);

    for(const contacts of [[],[contact]]) {
      data=contacts;
      const response=await check({Cookie:adminCookie});
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({origin:habenOrigin});
      expect(calls.splice(0)).toEqual(['GET '+path]);
    }
    expect(await first(db,'SELECT id FROM contacts WHERE haben_id=$1',[contact.id])).toBeUndefined();
  });
});

test('Haben-Kontaktprüfung gibt verständliche Hinweise ohne den Antwortinhalt weiter',async()=>{
  const admin=(await createPerson('admin'))!;
  const cookie=await session(admin.email);
  let remoteStatus=401;
  let calls=0;
  await withHaben(()=>{
    calls++;
    if(remoteStatus===200) return Response.json({data:[{secret:remoteToken}],total:1});
    return new Response(remoteToken,{status:remoteStatus});
  },async habenOrigin=>{
    for(const [status,hint] of [[401,'API-Zugang'],[403,'kontakte:lesen'],[503,'Erreichbarkeit'],[200,'Kontakt-API']] as const) {
      remoteStatus=status;
      const response=await check({Cookie:cookie});
      expect(response.status).toBe(502);
      const body=await response.json();
      expect(body).toEqual({error:expect.stringContaining(hint)});
      expect(body.error).toContain(habenOrigin);
      expect(body.error).not.toContain(remoteToken);
    }
    expect(calls).toBe(4);

    process.env.HABEN_URL=habenOrigin+'/falscher-pfad';
    const invalid=await check({Cookie:cookie});
    expect(invalid.status).toBe(503);
    expect(await invalid.json()).toEqual({error:expect.stringContaining('HABEN_URL')});
    delete process.env.HABEN_TOKEN;
    const unconfigured=await check({Cookie:cookie});
    expect(unconfigured.status).toBe(503);
    expect(await unconfigured.json()).toEqual({error:expect.stringContaining('HABEN_TOKEN')});
    expect(calls).toBe(4);
  });
});
