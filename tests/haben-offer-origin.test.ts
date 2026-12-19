import { expect,test } from 'bun:test';

const selected=process.env.DATABASE_URL;
if (!selected || !new URL(selected).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');
const { db }=await import('../src/server/db');
const { createAccount,createToken }=await import('../src/server/auth');
const { saveCore,changeStage }=await import('../src/server/core');
const { handle }=await import('../src/server/api');

type Offer={id:string;listStatus:string;number:string;invoiceNumber?:string;invoiceId?:string};

function offerStub(offers:Offer[]) {
  const requests:{id:string;authorization:string|null}[]=[];
  const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch(request){
    const path=new URL(request.url).pathname;
    const id=path.replace(/^\/api\/v1\/angebote\//,'');
    requests.push({id,authorization:request.headers.get('authorization')});
    const offer=offers.find(value=>value.id===id);
    return offer && request.method==='GET' ? Response.json(offer) : new Response(null,{status:404});
  }});
  return {origin:`http://127.0.0.1:${service.port}`,requests,stop:()=>service.stop(true)};
}

test('Ein gespeichertes Haben-Angebot kann nur an seiner Herkunft abgeglichen werden',async()=>{
  const id=crypto.randomUUID();
  const otherId=crypto.randomUUID();
  const a=offerStub([{id,listStatus:'offen',number:'ANG-MUSTER-A'}]);
  const b=offerStub([
    {id,listStatus:'abgerechnet',number:'ANG-MUSTER-B',invoiceNumber:'RE-MUSTER-B',invoiceId:crypto.randomUUID()},
    {id:otherId,listStatus:'offen',number:'ANG-MUSTER-WECHSEL'},
  ]);
  const previousUrl=process.env.HABEN_URL;
  const previousToken=process.env.HABEN_TOKEN;
  try {
    const actor=(await createAccount({email:`${crypto.randomUUID()}@example.test`,name:'Muster Angebotsabgleich',
      password:'muster-test-passwort',role:'admin'}))!;
    const token=await createToken(actor,{label:'Angebotsabgleich',scope:'write'});
    const headers={Authorization:`Bearer ${token.token}`,'Content-Type':'application/json'};
    const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
    const project=await saveCore('projects',{name:'Büroinstallation Westflügel',contact_id:contact.id});
    const base=`http://desk.local/api/v1/projects/${project.id}`;
    const sync=(payload:{id?:string})=>handle(new Request(base+'/haben-offer',{method:'POST',headers,
      body:JSON.stringify(payload)}));
    const read=async(suffix='')=>{
      const response=await handle(new Request(base+suffix,{headers}));
      expect(response.status).toBe(200);
      return response.json();
    };

    await changeStage(project.id,'planning',actor.id);
    process.env.HABEN_URL=a.origin;
    process.env.HABEN_TOKEN='muster-a';
    expect((await sync({id})).status).toBe(201);
    const before=await read();
    const history=await read('/history');
    expect(before).toMatchObject({stage:'offered',offer_ref:'ANG-MUSTER-A',invoice_ref:'',
      haben_offer:{url:a.origin+'/angebote/'+id,status:'offen'}});

    process.env.HABEN_URL=b.origin;
    for(const payload of [{},{id:id.toUpperCase()}]) {
      const denied=await sync(payload);
      expect(denied.status).toBe(409);
      expect(await denied.json()).toMatchObject({error:expect.stringContaining('ursprüngliche Haben-Verbindung')});
    }
    expect(b.requests).toEqual([]);
    expect(await read()).toEqual(before);
    expect(await read('/history')).toEqual(history);

    process.env.HABEN_URL=a.origin+'/';
    process.env.HABEN_TOKEN='muster-a-neu';
    for(const invalid of [null,'keine Angebots-URL',a.origin+'/angebote/'+otherId]) {
      await db.unsafe("UPDATE projects SET haben_offer=($2::text)::jsonb WHERE id=$1",[project.id,
        invalid===null ? null : JSON.stringify({url:invalid})]);
      const rejected=await sync({});
      expect(rejected.status).toBe(409);
      expect(await rejected.json()).toMatchObject({error:expect.stringContaining('Angebotszuordnung')});
    }
    expect(a.requests).toHaveLength(1);
    await db.unsafe('UPDATE projects SET haben_offer=($2::text)::jsonb WHERE id=$1',[project.id,JSON.stringify(before.haben_offer)]);
    expect((await sync({})).status).toBe(201);
    expect(a.requests).toEqual([{id,authorization:'Bearer muster-a'},{id,authorization:'Bearer muster-a-neu'}]);

    process.env.HABEN_URL=b.origin;
    const relinked=await sync({id:otherId});
    expect(relinked.status).toBe(201);
    expect(await relinked.json()).toMatchObject({haben_offer_id:otherId,offer_ref:'ANG-MUSTER-WECHSEL',
      haben_offer:{url:b.origin+'/angebote/'+otherId}});
    expect(b.requests.map(request=>request.id)).toEqual([otherId]);

    await db.unsafe(`
      INSERT INTO haben_offer_transfers(project_id,origin,snapshot,attempt_id,state,offer_id)
      VALUES ($1,'','{}'::jsonb,gen_random_uuid(),'known',$2)
    `,[project.id,otherId]);
    const invalidTransfer=await sync({});
    expect(invalidTransfer.status).toBe(409);
    expect(await invalidTransfer.json()).toMatchObject({error:expect.stringContaining('seit der Bestätigung')});
    expect(b.requests).toHaveLength(1);
  } finally {
    if (previousUrl===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previousUrl;
    if (previousToken===undefined) delete process.env.HABEN_TOKEN; else process.env.HABEN_TOKEN=previousToken;
    await a.stop();
    await b.stop();
  }
});
