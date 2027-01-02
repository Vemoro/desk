import { expect, test } from 'bun:test';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Haben-Tests brauchen eine isolierte Testdatenbank.');
const { db,first }=await import('../src/server/db');
const { saveCore }=await import('../src/server/core');
const { pullContacts,syncContact }=await import('../src/server/haben');
const { handle }=await import('../src/server/api');
const { createAccount,createToken }=await import('../src/server/auth');

async function withHaben(fetch:(request:Request)=>Response | Promise<Response>,run:(origin:string)=>Promise<void>) {
  const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch});
  const origin=`http://127.0.0.1:${service.port}`;
  const previousUrl=process.env.HABEN_URL;
  const previousToken=process.env.HABEN_TOKEN;
  try {
    process.env.HABEN_URL=origin;
    process.env.HABEN_TOKEN='muster-kontakt-test';
    await run(origin);
  } finally {
    if (previousUrl===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previousUrl;
    if (previousToken===undefined) delete process.env.HABEN_TOKEN; else process.env.HABEN_TOKEN=previousToken;
    service.stop(true);
  }
}

async function newContact(name:string) {
  return await saveCore('contacts',{name,email:`${crypto.randomUUID()}@example.test`});
}

const contactState=(id:string)=>first(db,'SELECT name,email,haben_id,haben_export_pending,haben_origin FROM contacts WHERE id=$1',[id]);

test('Desk sichert eine neue Haben-Anlage vor dem Senden und wiederholt eine unklare Anlage nicht',async()=>{
  const local=await newContact('Muster Export');
  const remoteId=crypto.randomUUID();
  const requestStarted=Promise.withResolvers<void>();
  const finish=Promise.withResolvers<void>();
  let sends=0;
  await withHaben(async request=>{
    if (request.method==='POST') {
      sends++;
      requestStarted.resolve();
      await finish.promise;
      return new Response(null,{status:502});
    }
    return Response.json({id:remoteId,name:local.name,email:local.email,telefon:'',archived:false});
  },async()=>{
    const exportRequest=syncContact(local.id,{});
    try {
      await requestStarted.promise;
      expect(await contactState(local.id)).toMatchObject({haben_export_pending:true,haben_id:null,haben_origin:process.env.HABEN_URL});
    } finally {
      finish.resolve();
      await exportRequest;
    }
    expect(await exportRequest).toMatchObject({action:'error'});
    await withHaben(()=>{throw new Error('Andere Instanz darf keinen Request erhalten.');},async()=>{
      await expect(syncContact(local.id,{})).rejects.toThrow('anderen Haben-Adresse');
      await expect(syncContact(local.id,{link_id:remoteId})).rejects.toThrow('anderen Haben-Adresse');
    });
    await expect(syncContact(local.id,{})).rejects.toMatchObject({status:409});
    expect(sends).toBe(1);
    process.env.HABEN_TOKEN='erneuerter-test-token';
    expect(await syncContact(local.id,{link_id:remoteId.toUpperCase()})).toMatchObject({action:'linked'});
    expect(await contactState(local.id)).toMatchObject({haben_export_pending:false,haben_id:remoteId});
  });
});

test('Ein bestätigter Validierungsfehler gibt einen neuen Haben-Export wieder frei',async()=>{
  const local=await newContact('Muster Validierung');
  const remoteId=crypto.randomUUID();
  let sends=0;
  await withHaben(()=>++sends===1 ? new Response(null,{status:422}) :
    Response.json({id:remoteId,name:local.name,email:local.email,telefon:'',archived:false},{status:201}),async()=>{
    expect(await syncContact(local.id,{})).toMatchObject({action:'error'});
    expect(await contactState(local.id)).toMatchObject({haben_export_pending:false,haben_id:null});
    expect(await syncContact(local.id,{})).toMatchObject({action:'exported'});
    expect(await contactState(local.id)).toMatchObject({haben_export_pending:false,haben_id:remoteId});
  });
});

test('Eine falsche Kontakt-ID in einer Haben-Änderungsantwort überschreibt die Zuordnung nicht',async()=>{
  const local=await newContact('Muster Zuordnung');
  const remoteId=crypto.randomUUID();
  const otherId=crypto.randomUUID();
  await withHaben(request=>Response.json({
    id:request.method==='PATCH'?otherId:remoteId,name:local.name,email:local.email,telefon:'',archived:false,
  }),async()=>{
    expect(await syncContact(local.id,{link_id:remoteId})).toMatchObject({action:'linked'});
    await saveCore('contacts',{name:'Muster Geändert'},local.id);
    await expect(syncContact(local.id,{})).rejects.toMatchObject({status:502});
    expect(await contactState(local.id)).toMatchObject({name:'Muster Geändert',haben_id:remoteId});
  });
});

test('Beim Verknüpfen kann nur der Inhaber der Haben-ID den Kontakt ändern',async()=>{
  const winner=await newContact('Muster Erste Zuordnung');
  const duplicate=await newContact('Muster Zweite Zuordnung');
  const remoteId=crypto.randomUUID();
  const started=Promise.withResolvers<void>();
  const proceed=Promise.withResolvers<void>();
  let patches=0;
  await withHaben(async request=>{
    if (request.method==='GET') {
      started.resolve();
      await proceed.promise;
      return Response.json({id:remoteId,name:'Muster Haben',email:'',telefon:'',archived:false});
    }
    patches++;
    return Response.json({id:remoteId,archived:false,...await request.json() as object});
  },async(origin)=>{
    const selection={link_id:remoteId,prefer:'desk' as const,expected_origin:origin};
    const primary=syncContact(winner.id,selection);
    try {
      await started.promise;
      const probe=await first<{acquired:boolean}>(db,
        'SELECT pg_try_advisory_xact_lock(hashtextextended($1::uuid::text,61277)) AS acquired',[remoteId]);
      expect(probe?.acquired).toBe(false);
      const competing=syncContact(duplicate.id,selection).catch(error=>error);
      proceed.resolve();
      expect(await competing).toMatchObject({status:409});
      expect(await primary).toMatchObject({action:'pushed'});
      expect(patches).toBe(1);
      expect(await contactState(winner.id)).toMatchObject({haben_id:remoteId});
      expect(await contactState(duplicate.id)).toMatchObject({haben_id:null});
    } finally {
      proceed.resolve();
      await primary;
    }
  });
});

test('Eine unvollständige Haben-Antwort leert gespeicherte Kontaktfelder nicht',async()=>{
  const local=await newContact('Muster Vollständig');
  const remoteId=crypto.randomUUID();
  const remote={id:remoteId,name:local.name,email:local.email,telefon:'123',archived:false};
  let complete=true;
  await withHaben(()=>Response.json(complete?remote:{id:remote.id,name:remote.name}),async(origin)=>{
    expect(await syncContact(local.id,{link_id:remoteId,prefer:'haben',expected_origin:origin}))
      .toMatchObject({action:'pulled'});
    complete=false;
    await expect(syncContact(local.id,{})).rejects.toMatchObject({status:502});
    expect(await first(db,'SELECT email,phone FROM contacts WHERE id=$1',[local.id])).toEqual({email:local.email,phone:'123'});
  });
});

test('Eine verlorene Antwort bei der Erstverknüpfung führt beim erneuten Abgleich zu keiner Anlage',async()=>{
  const local=await newContact('Muster Erster Abgleich');
  const remoteId=crypto.randomUUID();
  let remote={id:remoteId,name:'Muster Haben',email:'',telefon:'',archived:false};
  const calls:string[]=[];
  await withHaben(async request=>{
    calls.push(request.method);
    if (request.method==='PATCH') {
      remote={...remote,...await request.json() as Partial<typeof remote>};
      return new Response(null,{status:502});
    }
    return Response.json(remote);
  },async(origin)=>{
    expect(await syncContact(local.id,{link_id:remoteId})).toMatchObject({action:'conflict'});
    await expect(syncContact(local.id,{link_id:remoteId,prefer:'desk',expected_origin:origin}))
      .rejects.toMatchObject({status:502});
    expect(await contactState(local.id)).toMatchObject({haben_id:remoteId});
    expect(await syncContact(local.id,{})).toMatchObject({action:'linked'});
    expect(calls.filter(method=>method!=='GET')).toEqual(['PATCH']);
  });
});

test('Sammelimport überspringt archivierte und inkompatible Haben-Kontakte sowie mögliche Dubletten',async()=>{
  const local=await newContact('Muster Vorhanden');
  const rows=[
    {id:crypto.randomUUID(),name:'muster vorhanden',email:'',archived:false},
    {id:crypto.randomUUID(),name:'Muster Archiv',email:'',archived:true},
    {id:crypto.randomUUID(),name:'Muster Mehrere Empfänger',email:'eins@example.test,zwei@example.test',archived:false},
    {id:crypto.randomUUID(),name:'Muster Import',email:'',archived:false},
  ].map(row=>({...row,telefon:''}));
  await withHaben(request=>Response.json(new URL(request.url).pathname.endsWith(rows[2].id) ?
    rows[2] : {data:rows,total:rows.length}),async(origin)=>{
    expect(await pullContacts()).toEqual({imported:1});
    expect(await pullContacts()).toEqual({imported:0});
    expect(await contactState(local.id)).toMatchObject({haben_id:null});
    await expect(syncContact(local.id,{link_id:rows[2].id,prefer:'desk',expected_origin:origin}))
      .rejects.toMatchObject({status:409});
  });
});

test('Kontaktimport meldet Teilfortschritt bei veränderter Liste und kann danach ergänzt werden',async()=>{
  const suffix=crypto.randomUUID();
  const account=await createAccount({role:'admin',name:'Muster Kontaktimport',email:suffix+'@example.test',password:'muster-test-passwort'});
  const apiToken=await createToken(account!,{label:'Muster Kontaktimport',scope:'write'});
  const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
  const trigger=()=>handle(new Request(origin+'/api/v1/haben/contacts/import',{method:'POST',
    headers:{Origin:origin,Authorization:'Bearer '+apiToken.token,'Content-Type':'application/json'},body:'{}'}));
  const remote=Array.from({length:102},(_,index)=>({
    id:crypto.randomUUID(),name:`Muster ${suffix} Kontakt ${index+1}`,email:'',telefon:'',archived:false,
  }));
  let stable=false;
  await withHaben(request=>{
    const offset=Number(new URL(request.url).searchParams.get('offset'));
    const contacts=stable || offset>0 ? remote.slice(1) : remote;
    return Response.json({data:contacts.slice(offset,offset+100),total:contacts.length});
  },async habenOrigin=>{
    const result=await trigger();
    expect(result.status).toBe(409);
    expect(await result.json()).toEqual({error:expect.any(String),code:'haben_contact_import_incomplete',imported:100});
    const count=async()=>await first<{total:number}>(db,'SELECT count(*)::int AS total FROM contacts WHERE haben_origin=$1',[habenOrigin]);
    expect(await count()).toEqual({total:100});
    for(const entry of remote.slice(100)) expect(await first(db,'SELECT id FROM contacts WHERE haben_id=$1',[entry.id])).toBeUndefined();
    stable=true;
    const retry=await trigger();
    expect(retry.status).toBe(201);
    expect(await retry.json()).toEqual({imported:2});
    expect(await count()).toEqual({total:102});
    expect(await (await trigger()).json()).toEqual({imported:0});
  });
});

test.each(['http','schema'] as const)('Kontaktimport meldet gespeicherte Kontakte beim Abruffehler %s',async kind=>{
  const suffix=crypto.randomUUID();
  const account=await createAccount({role:'admin',name:'Muster Kontaktimport',email:suffix+'@example.test',password:'muster-test-passwort'});
  const apiToken=await createToken(account!,{label:'Muster Kontaktimport',scope:'write'});
  const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
  const trigger=()=>handle(new Request(origin+'/api/v1/haben/contacts/import',{method:'POST',
    headers:{Origin:origin,Authorization:'Bearer '+apiToken.token,'Content-Type':'application/json'},body:'{}'}));
  const remote=Array.from({length:102},(_,index)=>({
    id:crypto.randomUUID(),name:`Muster ${suffix} Kontakt ${index+1}`,email:'',telefon:'',archived:false,
  }));
  const description=kind==='http' ? 'HABEN antwortet mit HTTP 503.' : 'Ungültige Kontaktliste von Haben.';
  let failAt:number|undefined=0;
  await withHaben(request=>{
    const offset=Number(new URL(request.url).searchParams.get('offset'));
    if(offset===failAt) return kind==='http' ? new Response(null,{status:503}) : Response.json({data:null,total:102});
    return Response.json({data:remote.slice(offset,offset+100),total:102});
  },async habenOrigin=>{
    const count=async()=>await first<{total:number}>(db,'SELECT count(*)::int AS total FROM contacts WHERE haben_origin=$1',[habenOrigin]);
    const early=await trigger();
    expect(early.status).toBe(502);
    expect(await early.json()).toEqual({error:description});
    expect(await count()).toEqual({total:0});

    failAt=100;
    const partial=await trigger();
    expect(partial.status).toBe(502);
    expect(await count()).toEqual({total:100});
    expect(await partial.json()).toEqual({
      error:expect.stringContaining(description),code:'haben_contact_import_incomplete',imported:100,
    });

    failAt=undefined;
    expect(await (await trigger()).json()).toEqual({imported:2});
    expect(await count()).toEqual({total:102});
    expect(await (await trigger()).json()).toEqual({imported:0});
  });
});


test('Kontaktimport meldet wiederholte IDs und vorzeitig endende Seiten vor der Übernahme',async()=>{
  for(const kind of ['duplicate','short','empty'] as const) {
    const row=(name:string)=>({id:crypto.randomUUID(),name:`Muster ${kind} ${name}`,email:'',telefon:'',archived:false});
    const contacts=Array.from({length:102},(_,index)=>row(String(index)));
    const affected=kind==='duplicate' ? [contacts[99],contacts[101]] : kind==='short' ? [contacts[100]] : [];
    await withHaben(request=>{
      const offset=Number(new URL(request.url).searchParams.get('offset'));
      return Response.json({total:102,data:offset===0?contacts.slice(0,100):affected});
    },async origin=>{
      await expect(pullContacts()).rejects.toMatchObject({status:409,code:'haben_contact_import_incomplete',imported:100});
      expect(await first(db,'SELECT count(*)::int AS total FROM contacts WHERE haben_origin=$1',[origin])).toEqual({total:100});
    });
  }
  await withHaben(()=>Response.json({total:0,data:[]}),async()=>{
    expect(await pullContacts()).toEqual({imported:0});
  });
});

test('Eine bestätigte Zuordnung oder Konfliktauswahl adressiert keine zweite Haben-Instanz mit derselben UUID',async()=>{
  const linked=await newContact('Muster Verknüpft');
  const unlinked=await newContact('Muster Erstvergleich');
  const remoteId=crypto.randomUUID();
  const secondId=crypto.randomUUID();
  const remote={id:remoteId,name:linked.name,email:linked.email,telefon:'',archived:false};
  await withHaben(request=>Response.json(new URL(request.url).pathname.endsWith(secondId)
    ? {...remote,id:secondId} : remote),async(origin)=>{
    expect(await syncContact(linked.id,{link_id:remoteId})).toMatchObject({action:'linked'});
    expect(await syncContact(unlinked.id,{link_id:secondId})).toMatchObject({action:'conflict',origin});
    let bRequests=0;
    await withHaben(request=>{
      bRequests++;
      const requestId=new URL(request.url).pathname.split('/').at(-1);
      return Response.json({...remote,id:requestId,name:'Kontakt aus B'});
    },async()=>{
      await expect(syncContact(linked.id,{})).rejects.toThrow('anderen Haben-Adresse');
      await expect(syncContact(unlinked.id,{link_id:secondId,prefer:'desk',expected_origin:origin}))
        .rejects.toThrow('angezeigte Haben-Adresse');
    });
    expect(bRequests).toBe(0);
    expect(await contactState(linked.id)).toMatchObject({name:linked.name,haben_origin:origin});
    expect(await contactState(unlinked.id)).toMatchObject({haben_id:null,haben_origin:null});
  });
});

test('Eine neue E-Mail auf beiden Seiten verlangt erneut eine Entscheidung und löst keine externe Änderung aus',async()=>{
  const local=await newContact('Muster Auftragsservice Zentrale');
  const remoteId=crypto.randomUUID();
  let remote={id:remoteId,name:local.name,email:local.email,telefon:'',archived:false};
  let writes=0;
  const stored=()=>first(db,'SELECT name,email,phone,haben_id,haben_origin,haben_baseline FROM contacts WHERE id=$1',[local.id]);
  await withHaben(async request=>{
    if(request.method!=='GET') {
      writes++;
      remote={...remote,...await request.json() as object};
    }
    return Response.json(remote);
  },async(origin)=>{
    const link_id=remoteId;
    expect(await syncContact(local.id,{link_id})).toEqual({action:'linked'});
    await saveCore('contacts',{email:'desk-alt@example.test'},local.id);
    remote.email='haben-alt@example.test';
    const initial=await syncContact(local.id,{link_id});
    if(initial.action!=='conflict') throw new Error('Kontaktvergleich fehlt');
    const confirm=(prefer:'desk'|'haben',expected_comparison:{desk:typeof initial.desk;haben:typeof initial.haben})=>
      syncContact(local.id,{link_id,prefer,expected_origin:origin,expected_comparison:{
        desk:expected_comparison.desk,haben:expected_comparison.haben,
      }});
    remote.email='haben-neu@example.test';
    const afterRemote=await confirm('desk',initial);
    expect(afterRemote).toMatchObject({action:'conflict',comparison_changed:true,haben:{email:remote.email}});
    if(afterRemote.action!=='conflict') throw new Error('Aktualisierter Kontaktvergleich fehlt');
    await saveCore('contacts',{email:'desk-neu@example.test'},local.id);
    const beforeDecision=await stored();
    const afterLocal=await confirm('haben',afterRemote);
    expect(afterLocal).toMatchObject({action:'conflict',comparison_changed:true,desk:{email:'desk-neu@example.test'}});
    expect(await stored()).toEqual(beforeDecision);
    expect(writes).toBe(0);

    await saveCore('contacts',{email:remote.email},local.id);
    const beforeEqual=await stored();
    const equal=await confirm('haben',afterRemote);
    expect(equal).toMatchObject({action:'conflict',comparison_changed:true,desk:{email:remote.email},haben:{email:remote.email}});
    expect(await stored()).toEqual(beforeEqual);
    expect(writes).toBe(0);
    if(equal.action!=='conflict') throw new Error('Aktualisierter Kontaktvergleich fehlt');
    expect(await confirm('haben',equal)).toEqual({action:'linked'});
  });
});

test('Bei einer vorbereiteten Erstverknüpfung gilt der Vergleich auch nach dem zweiten Haben-Abruf',async()=>{
  const local=await newContact('Muster Erstverknüpfung mit Vergleich');
  const link_id=crypto.randomUUID();
  let remote={id:link_id,name:'Haben Altname',email:'haben@example.test',telefon:'123',archived:false};
  let reads=0;
  let writes=0;
  await withHaben(async request=>{
    if(request.method==='GET') {
      if(++reads===3) remote.telefon='456';
    } else {
      writes++;
      remote={...remote,...await request.json() as object};
    }
    return Response.json(remote);
  },async(origin)=>{
    const comparison=await syncContact(local.id,{link_id});
    if(comparison.action!=='conflict') throw new Error('Kontaktvergleich fehlt');
    const confirm=(current:typeof comparison)=>syncContact(local.id,{
      link_id,prefer:'desk',expected_origin:origin,expected_comparison:{desk:current.desk,haben:current.haben},
    });
    const changed=await confirm(comparison);
    expect(changed).toMatchObject({action:'conflict',comparison_changed:true,haben:{phone:'456'}});
    expect(await first(db,'SELECT haben_id,haben_origin,haben_baseline,name,email,phone FROM contacts WHERE id=$1',[local.id]))
      .toEqual({haben_id:link_id,haben_origin:origin,haben_baseline:null,name:local.name,email:local.email,phone:''});
    expect(writes).toBe(0);
    if(changed.action!=='conflict') throw new Error('Aktualisierter Kontaktvergleich fehlt');
    expect(await confirm(changed)).toEqual({action:'pushed'});
    expect(writes).toBe(1);
    expect(remote).toMatchObject({name:local.name,email:local.email,telefon:''});
  });
});

test('Ein abweichender Originalname verhindert auch bei passenden E-Mail- und Telefonwerten das Verknüpfen',async()=>{
  const local=await newContact('Muster Neuer Name');
  const link_id=crypto.randomUUID();
  const remote={id:link_id,name:'Muster Haben',email:'',telefon:'',archived:false};
  let writes=0;
  await withHaben(request=>{
    if(request.method!=='GET') writes++;
    return Response.json(remote);
  },async(origin)=>{
    const comparison=await syncContact(local.id,{link_id});
    if(comparison.action!=='conflict') throw new Error('Kontaktvergleich fehlt');
    await saveCore('contacts',{name:'Muster Korrigierter Name'},local.id);
    const result=await syncContact(local.id,{link_id,prefer:'haben',expected_origin:origin,
      expected_comparison:{desk:comparison.desk,haben:comparison.haben}});
    expect(result).toMatchObject({action:'conflict',comparison_changed:true,desk:{name:'Muster Korrigierter Name'}});
    expect(await contactState(local.id)).toMatchObject({name:'Muster Korrigierter Name',haben_id:null,haben_origin:null});
    expect(writes).toBe(0);
    if(result.action!=='conflict') throw new Error('Aktualisierter Kontaktvergleich fehlt');
    expect(await syncContact(local.id,{link_id,prefer:'haben',expected_origin:origin,
      expected_comparison:{desk:result.desk,haben:result.haben}})).toEqual({action:'pulled'});
  });
});
