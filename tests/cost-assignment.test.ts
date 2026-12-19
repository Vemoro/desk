import { expect,test } from 'bun:test';

if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const {db,first}=await import('../src/server/db');
const {assignCost,controlling,importCosts,saveCore}=await import('../src/server/core');
const {createAccount,createToken}=await import('../src/server/auth');
const {handle}=await import('../src/server/api');

test('REST-Kostenimport weist wiederholte normalisierte Belegschlüssel vor dem Schreiben zurück',async()=>{
  const source=crypto.randomUUID();
  const partnerSource=source+'-partner';
  const entry={source,reference:'MUSTER-001',name:'Montagematerial',cents:1230};
  const control={...entry,reference:'MUSTER-002'};
  const actor=await createAccount({email:source+'@example.test',name:'Muster Kostenimport',role:'admin',password:'muster-test-passwort'});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  try {
    const token=await createToken(actor,{label:'Muster Kostenimport',scope:'write'});
    const post=(entries:unknown[])=>handle(new Request('http://desk.local/api/v1/costs',{
      method:'POST',headers:{Authorization:`Bearer ${token.token}`,'Content-Type':'application/json'},
      body:JSON.stringify({entries}),
    }));
    const initial=await post([entry]);
    expect(initial.status).toBe(201);
    const [existing]=await initial.json() as {id:string}[];

    const repeated=await post([
      control,{...entry,cents:4560},{...entry,source:partnerSource},
      {...entry,source:' '+source+' ',reference:' MUSTER-001 ',cents:5670},
      {...entry,cents:6780},
    ]);
    expect(repeated.status).toBe(400);
    expect(await repeated.json()).toEqual({
      code:'invalid_input',error:expect.stringContaining('Zeilen 2, 4, 5'),
    });
    expect(await db.unsafe('SELECT id,cents FROM costs WHERE source IN ($1,$2)',[source,partnerSource]))
      .toEqual([{id:existing.id,cents:1230}]);

    const distinctSources=await post([{...entry,cents:4200},{...entry,source:partnerSource,cents:9900}]);
    expect(distinctSources.status).toBe(201);
    const [updated,partner]=await distinctSources.json() as {id:string;cents:number}[];
    expect(updated).toMatchObject({id:existing.id,cents:4200});
    expect(partner).toMatchObject({cents:9900});
    expect(partner.id).not.toBe(existing.id);

    const unicodeEntry={...entry,reference:'\uD800'};
    const singleUnicode=await post([unicodeEntry]);
    expect(singleUnicode.status).toBe(201);
    const [storedUnicode]=await singleUnicode.json() as {id:string;reference:string}[];
    expect(storedUnicode.reference).toBe('\uFFFD');
    const unicodeCollision=await post([
      {...unicodeEntry,cents:1110},{...unicodeEntry,reference:'\uFFFD',cents:2220},
    ]);
    expect(unicodeCollision.status).toBe(400);
    expect(await unicodeCollision.json()).toEqual({
      code:'invalid_input',error:expect.stringContaining('Zeilen 1, 2'),
    });
    expect(await db.unsafe('SELECT cents FROM costs WHERE id=$1',[storedUnicode.id])).toEqual([{cents:1230}]);
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source IN ($1,$2)',[source,partnerSource]);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[actor.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});

test('Wiederimport respektiert eine ausdrückliche leere Kosten-Zuordnung',async()=>{
  const suffix=crypto.randomUUID();
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const firstProject=await saveCore('projects',{name:'Büroinstallation Westflügel',contact_id:contact.id,cost_center:suffix});
  const secondProject=await saveCore('projects',{name:'Montage Lager',contact_id:contact.id});
  const entry={source:suffix,reference:'MUSTER-001',cost_center:suffix,name:'Montagematerial',cents:3400};
  try {
    const [initial]=await importCosts([entry]);
    expect(initial).toMatchObject({project_id:firstProject.id,auto_assignment_blocked:false});
    expect(await assignCost(initial!.id,null)).toMatchObject({project_id:null,auto_assignment_blocked:true});
    const [updated]=await importCosts([{...entry,cents:4200}]);
    expect(updated).toMatchObject({id:initial!.id,project_id:null,auto_assignment_blocked:true,cents:4200});
    expect((await controlling(firstProject.id)).actual).toBe(0);

    await importCosts([{...entry,project_id:secondProject.id}]);
    expect((await importCosts([entry]))[0]).toMatchObject({project_id:secondProject.id,auto_assignment_blocked:false});
    await importCosts([{...entry,project_id:null}]);
    expect((await importCosts([entry]))[0]).toMatchObject({project_id:null,auto_assignment_blocked:true});

    const unknown={...entry,reference:'MUSTER-002',cost_center:''};
    expect((await importCosts([unknown]))[0]).toMatchObject({project_id:null,auto_assignment_blocked:false});
    expect((await importCosts([{...unknown,cost_center:suffix}]))[0]).toMatchObject({
      project_id:firstProject.id,auto_assignment_blocked:false,
    });
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[suffix]);
    await db.unsafe('DELETE FROM projects WHERE id=ANY($1::uuid[])',[[firstProject.id,secondProject.id]]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
});

test('Ein parallel gestarteter Import prüft die gespeicherte Aufhebung beim Schreiben',async()=>{
  const suffix=crypto.randomUUID();
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const project=await saveCore('projects',{name:'Büroinstallation',contact_id:contact.id,cost_center:suffix});
  const entry={source:suffix,reference:'MUSTER-003',cost_center:suffix,name:'Montagematerial',cents:5700};
  const held=Promise.withResolvers<void>();
  const release=Promise.withResolvers<void>();
  let blocked:Promise<unknown>|undefined;
  let importing:ReturnType<typeof importCosts>|undefined;
  try {
    const [initial]=await importCosts([entry]);
    blocked=db.begin(async transaction=>{
      await transaction.unsafe(`UPDATE costs SET project_id=NULL,auto_assignment_blocked=true WHERE id=$1`,[initial!.id]);
      held.resolve();
      await release.promise;
    });
    await Promise.race([held.promise,blocked]);
    importing=importCosts([{...entry,cents:7300}]);
    let waiting=false;
    for(let attempt=0;attempt<80;attempt++){
      const locks=await first<{waiting:boolean}>(db,`SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%INSERT INTO costs%'
      ) AS waiting`);
      if(locks?.waiting) { waiting=true; break; }
      await Bun.sleep(20);
    }
    expect(waiting).toBe(true);
    release.resolve();
    await blocked;
    expect((await importing)[0]).toMatchObject({id:initial!.id,project_id:null,auto_assignment_blocked:true,cents:7300});
  } finally {
    release.resolve();
    await Promise.allSettled([blocked,importing]);
    await db.unsafe('DELETE FROM costs WHERE source=$1',[suffix]);
    await db.unsafe('DELETE FROM projects WHERE id=$1',[project.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
},10_000);
