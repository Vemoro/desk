import { expect,test } from 'bun:test';
import { db,first } from '../src/server/db';
import { required } from '../src/server/errors';
import { syncOffer } from '../src/server/haben';
import { confirmHabenOffer,habenOfferTransferStatus,retryHabenOffer } from '../src/server/haben-offer-drafts';

if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Isolierte Testdatenbank erforderlich.');
}

const position={name:'Montage',quantity:2,unit_cents:10050,unit:'Std.',taxRate:1900 as const};
const confirmation=(customerId:string,origin:string)=>({customerId,origin,taxTreatment:'regulaer' as const,positions:[position]});
const jsonReference=(name:string)=>({content:{'application/json':{schema:{$ref:'#/components/schemas/'+name}}}});
const contract={
  paths:{'/angebote':{post:{
    requestBody:jsonReference('QuoteDraftCreate'),responses:{200:jsonReference('Quote'),201:jsonReference('Quote')},
  }}},
  components:{schemas:{QuoteDraftCreate:{properties:{externalSource:{type:'string'},externalId:{type:'string'}}}}},
};

async function withOfferTest(
  serve:(request:Request)=>Promise<Response>|Response,
  run:(fixture:{projectId:string;customerId:string;origin:string})=>Promise<void>,
) {
  const source=required(await first<{id:string;haben_id:string}>(db,
    "INSERT INTO contacts(name,haben_id) VALUES ('Muster Auftrag',gen_random_uuid()) RETURNING id,haben_id"));
  const {id:projectId}=required(await first<{id:string}>(db,
    "INSERT INTO projects(name,contact_id) VALUES ('Musterinstallation',$1) RETURNING id",[source.id]));
  const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch:serve});
  const origin=`http://127.0.0.1:${service.port}`;
  const values={
    HABEN_URL:origin,HABEN_TOKEN:'offer-test',
    HABEN_OFFER_TAX_ORIGIN:origin,HABEN_OFFER_TAX_TREATMENT:'regulaer',
  };
  const previous=new Map(Object.keys(values).map(key=>[key,process.env[key]]));
  try {
    Object.assign(process.env,values);
    await db.unsafe('UPDATE contacts SET haben_origin=$2 WHERE id=$1',[source.id,origin]);
    await db.unsafe("INSERT INTO lines(project_id,kind,name,quantity,unit_cents) VALUES ($1,'sell',$2,$3,$4)",
      [projectId,position.name,position.quantity,position.unit_cents]);
    await run({projectId,customerId:source.haben_id,origin});
  } finally {
    await service.stop(true);
    for (const [key,value] of previous) {
      if (value===undefined) delete process.env[key]; else process.env[key]=value;
    }
    await db.unsafe('DELETE FROM lines WHERE project_id=$1',[projectId]);
    await db.unsafe('DELETE FROM projects WHERE id=$1',[projectId]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[source.id]);
  }
}

function providerOffer(input:{externalId:string;contactId:string},id:string,origin:string) {
  return {
    ...input,id,externalSource:'desk',status:'draft',listStatus:'entwurf',number:null,url:origin+'/angebote/'+id,
    taxTreatment:'regulaer',priceMode:'netto',net:20100,gross:23919,
    lines:[{description:'Montage',quantity:2000,unit:'Std.',unitPrice:10050,taxRate:1900,kind:null,net:20100,
      heading:'',detail:'',itemNumber:'',arbeitskosten:false,subtotalAfter:false,hidePrice:false}],
  };
}

test('Auch der Abgleich im Projektüberblick bindet bekannte Angebote an ihre Transferadresse',async()=>{
  const id=crypto.randomUUID();
  await withOfferTest(async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('/openapi.json')) return Response.json(contract);
    if(request.method==='GET') return Response.json({id,listStatus:'entwurf',number:'Musterangebot'});
    const input=await request.json() as {externalId:string;contactId:string};
    return Response.json(providerOffer(input,id,url.origin),{status:201,headers:{Location:'/api/v1/angebote/'+id}});
  },async({projectId,customerId,origin})=>{
    expect(await confirmHabenOffer(projectId,confirmation(customerId,origin))).toMatchObject({state:'linked'});
    const stored=()=>first(db,'SELECT haben_offer,offer_ref,invoice_ref FROM projects WHERE id=$1',[projectId]);
    const before=await stored();
    let bRequests=0;
    const foreign=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>{
      bRequests++;
      return Response.json({id,listStatus:'abgerechnet',number:'Fremdes Angebot',invoiceNumber:'Fremde Rechnung'});
    }});
    try {
      process.env.HABEN_URL=`http://127.0.0.1:${foreign.port}`;
      await expect(retryHabenOffer(projectId)).rejects.toThrow('Haben-Adresse');
      await expect(syncOffer(projectId,id.toUpperCase())).rejects.toThrow('Haben-Adresse');
      await expect(syncOffer(projectId)).rejects.toThrow('Haben-Adresse');
      expect(bRequests).toBe(0);
      expect(await stored()).toEqual(before);
      process.env.HABEN_URL=origin;
      expect(await syncOffer(projectId)).toMatchObject({offer_ref:'Musterangebot'});
    } finally { await foreign.stop(true); }
  });
});

test('Serialisiert POST, behält die Bestätigung nach unklarer Antwort und verwendet die Haben-ID nach Wiederholung',async()=>{
  const started=Promise.withResolvers<void>();
  const finish=Promise.withResolvers<void>();
  const id=crypto.randomUUID();
  const requests:unknown[]=[];
  let latestOffer:ReturnType<typeof providerOffer>|undefined;
  await withOfferTest(async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('/openapi.json')) return Response.json(contract);
    if(request.method==='GET') return new Response(null,{
      status:request.headers.get('Authorization')==='Bearer rejected' ? 403 : 404,
    });
    const received=await request.json() as {externalId:string;contactId:string};
    requests.push(received);
    latestOffer ??= providerOffer(received,id,url.origin);
    if(requests.length===1) {
      started.resolve();
      await finish.promise;
      return new Response('unvollständig',{status:201});
    }
    if(request.headers.get('Authorization')==='Bearer rejected') return new Response(null,{status:403});
    return Response.json(latestOffer,{status:200,headers:{Location:'/api/v1/angebote/'+id}});
  },async({projectId,customerId,origin})=>{
    const confirmed=confirmation(customerId,origin);
    const firstPost=confirmHabenOffer(projectId.toUpperCase(),confirmed).catch(error=>error);
    try {
      const observed=await Promise.race([started.promise.then(()=>true),firstPost.then(()=>false)]);
      if (!observed) throw await firstPost;
      await expect(confirmHabenOffer(projectId,{...confirmed,positions:[{...position,unit:'Tag'}]})).rejects.toThrow('läuft bereits');
      expect((await habenOfferTransferStatus(projectId)).state).toBe('pending');
    } finally { finish.resolve(); }
    expect(await firstPost).toBeInstanceOf(Error);
    await db.unsafe("UPDATE lines SET name='Geänderte Kalkulation' WHERE project_id=$1",[projectId]);
    await db.unsafe('UPDATE contacts SET haben_origin=NULL WHERE haben_id=$1',[customerId]);
    await expect(retryHabenOffer(projectId)).rejects.toThrow('ursprüngliche Haben-Adresse');
    expect(await habenOfferTransferStatus(projectId)).toMatchObject({
      state:'pending',confirmedPositions:[{description:'Montage'}],
      customerOriginProblem:'Lass die ursprüngliche Haben-Adresse für diese Kontaktzuordnung bestätigen.',
    });
    expect(requests).toHaveLength(1);
    await db.unsafe('UPDATE contacts SET haben_origin=$2 WHERE haben_id=$1',[customerId,origin]);
    process.env.HABEN_OFFER_TAX_TREATMENT='kleinunternehmer';
    await expect(retryHabenOffer(projectId)).rejects.toThrow('Steuerbehandlung');
    expect(requests).toHaveLength(1);
    process.env.HABEN_OFFER_TAX_TREATMENT='regulaer';
    process.env.HABEN_TOKEN='rejected';
    await expect(retryHabenOffer(projectId)).rejects.toThrow('HTTP 403');
    expect((await habenOfferTransferStatus(projectId)).confirmedPositions[0]?.description).toBe('Montage');
    process.env.HABEN_TOKEN='erneuert';
    expect(await retryHabenOffer(projectId)).toMatchObject({state:'linked',url:origin+'/angebote/'+id});
    expect(requests).toHaveLength(3);
    expect(requests[0]).toMatchObject({externalId:projectId});
    expect(requests[1]).toEqual(requests[0]);
    expect(requests[2]).toEqual(requests[0]);
    expect(await first(db,'SELECT stage,haben_offer_id FROM projects WHERE id=$1',[projectId]))
      .toEqual({stage:'inquiry',haben_offer_id:id});
    process.env.HABEN_TOKEN='rejected';
    await expect(retryHabenOffer(projectId)).rejects.toThrow('kein Leserecht');
    expect((await habenOfferTransferStatus(projectId)).state).toBe('linked');
    process.env.HABEN_TOKEN='erneuert';
    expect(await retryHabenOffer(projectId)).toMatchObject({state:'missing',url:null});
    expect(requests).toHaveLength(3);
  });
});

test('Behält die bekannte Haben-ID trotz parallel gesetzter manueller Referenz und sendet danach nur GET',async()=>{
  const id=crypto.randomUUID();
  let posts=0;
  await withOfferTest(async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('/openapi.json')) return Response.json(contract);
    if(request.method==='GET') return new Response(null,{status:404});
    posts++;
    const received=await request.json() as {externalId:string;contactId:string};
    await db.unsafe("UPDATE projects SET offer_ref='Extern 42' WHERE id=$1",[received.externalId]);
    return Response.json(providerOffer(received,id,url.origin),{status:201,headers:{Location:'/api/v1/angebote/'+id}});
  },async({projectId,customerId,origin})=>{
    expect(await confirmHabenOffer(projectId,confirmation(customerId,origin)))
      .toMatchObject({state:'review',url:origin+'/angebote/'+id});
    expect(await first(db,'SELECT offer_ref,haben_offer_id FROM projects WHERE id=$1',[projectId]))
      .toEqual({offer_ref:'Extern 42',haben_offer_id:null});
    expect(await retryHabenOffer(projectId)).toMatchObject({state:'missing'});
    expect(posts).toBe(1);
    delete process.env.HABEN_TOKEN;
    expect(await habenOfferTransferStatus(projectId)).toMatchObject({
      state:'review',url:null,retryBlocker:'notConfigured',confirmedPositions:[{description:'Montage'}],
    });
    process.env.HABEN_TOKEN='erneuert';
    process.env.HABEN_URL=origin.replace('127.0.0.1','localhost');
    expect(await habenOfferTransferStatus(projectId)).toMatchObject({state:'review',url:null,retryBlocker:'differentOrigin'});
    await expect(retryHabenOffer(projectId)).rejects.toThrow('Haben-Adresse');
    process.env.HABEN_URL=origin;
    expect(await habenOfferTransferStatus(projectId)).toMatchObject({state:'review',url:origin+'/angebote/'+id,retryBlocker:null});
    expect(posts).toBe(1);
  });
});

test('Blockiert einen POST ohne den veröffentlichten Angebotsvertrag',async()=>{
  let posts=0;
  await withOfferTest(request=>{
    if (request.method==='POST') posts++;
    return Response.json({info:{version:'1.0.0'}});
  },async({projectId,customerId,origin})=>{
    await expect(confirmHabenOffer(projectId,confirmation(customerId,origin))).rejects.toThrow('Haben-Version');
    expect(posts).toBe(0);
    expect(await habenOfferTransferStatus(projectId)).toMatchObject({state:'ready',confirmedPositions:[]});
  });
});

test('Eine neue Angebotsübergabe verwendet eine Kunden-UUID der alten Instanz nicht auf der neuen',async()=>{
  await withOfferTest(()=>Response.json(contract),async({projectId,customerId})=>{
    let bRequests=0;
    const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>{
      bRequests++;
      return Response.json(contract);
    }});
    try {
      const newOrigin=`http://127.0.0.1:${service.port}`;
      process.env.HABEN_URL=newOrigin;
      process.env.HABEN_OFFER_TAX_ORIGIN=newOrigin;
      expect(await habenOfferTransferStatus(projectId)).toMatchObject({
        state:'ready',customerOriginProblem:'Diese Kontaktzuordnung gehört zu einer anderen Haben-Adresse.',
      });
      await expect(confirmHabenOffer(projectId,confirmation(customerId,newOrigin))).rejects.toThrow('anderen Haben-Adresse');
      expect(bRequests).toBe(0);
      expect(await first(db,'SELECT project_id FROM haben_offer_transfers WHERE project_id=$1',[projectId])).toBeUndefined();
    } finally { await service.stop(true); }
  });
});

test('Speichert die bekannte ID, ohne nach verspäteter Antwort eine inzwischen fremde Zuordnung zu verknüpfen',async()=>{
  const id=crypto.randomUUID();
  await withOfferTest(async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('/openapi.json')) return Response.json(contract);
    const received=await request.json() as {externalId:string;contactId:string};
    await db.unsafe('UPDATE contacts SET haben_origin=$2 WHERE haben_id=$1',[received.contactId,'https://andere-haben.example.test']);
    return Response.json(providerOffer(received,id,url.origin),{status:201,headers:{Location:'/api/v1/angebote/'+id}});
  },async({projectId,customerId,origin})=>{
    expect(await confirmHabenOffer(projectId,confirmation(customerId,origin))).toMatchObject({state:'review',url:origin+'/angebote/'+id});
    expect(await first(db,'SELECT haben_offer_id FROM projects WHERE id=$1',[projectId])).toEqual({haben_offer_id:null});
  });
});

test('Speichert die bestätigte ID bei einer abweichenden Steuerbehandlung und einem fremden Antwortziel',async()=>{
  const id=crypto.randomUUID();
  await withOfferTest(async request=>{
    const url=new URL(request.url);
    if(url.pathname.endsWith('/openapi.json')) return Response.json(contract);
    const received=await request.json() as {externalId:string;contactId:string};
    return Response.json({...providerOffer(received,id,url.origin),taxTreatment:'kleinunternehmer',
      url:'https://fremd.example.test/angebote/'+id},
    {status:201,headers:{Location:'https://fremd.example.test/api/v1/angebote/'+id}});
  },async({projectId,customerId,origin})=>{
    expect(await confirmHabenOffer(projectId,confirmation(customerId,origin)))
      .toMatchObject({state:'review',url:origin+'/angebote/'+id});
    expect(await first(db,'SELECT haben_offer_id FROM projects WHERE id=$1',[projectId])).toEqual({haben_offer_id:null});
    expect(await first(db,'SELECT offer_id FROM haben_offer_transfers WHERE project_id=$1',[projectId])).toEqual({offer_id:id});
  });
});

test('Überträgt eine offene Vorschau nach Wechsel des Haben-Ursprungs nicht an die neue Instanz',async()=>{
  let posts=0;
  await withOfferTest(request=>{
    if (request.method==='POST') posts++;
    return Response.json(contract);
  },async({projectId,customerId,origin})=>{
    expect((await habenOfferTransferStatus(projectId)).origin).toBe(origin);
    process.env.HABEN_URL=origin.replace('127.0.0.1','localhost');
    process.env.HABEN_OFFER_TAX_ORIGIN=process.env.HABEN_URL;
    await expect(confirmHabenOffer(projectId,confirmation(customerId,origin))).rejects.toThrow('Vorschau neu');
    expect(posts).toBe(0);
    expect(await first(db,'SELECT state FROM haben_offer_transfers WHERE project_id=$1',[projectId])).toBeUndefined();
  });
});
