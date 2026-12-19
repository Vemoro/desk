import { expect,test } from 'bun:test';

if(!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const {handle}=await import('../src/server/api');
const {createAccount,createToken}=await import('../src/server/auth');
const {saveCore}=await import('../src/server/core');
const {db,first}=await import('../src/server/db');

const origin=process.env.DESK_ORIGIN || 'http://desk.local';
const original={name:'Montagematerial',cents:1200,cost_center:'Muster'};
const password='muster-test-passwort';

async function write(path:string,body:object,token?:string,method='POST',cookie?:string) {
  const headers=new Headers({Origin:origin,'Content-Type':'application/json'});
  if(token) headers.set('Authorization',`Bearer ${token}`);
  if(cookie) headers.set('Cookie',cookie);
  return handle(new Request(`${origin}/api/v1${path}`,{method,headers,body:JSON.stringify(body)}));
}

async function withWriter(run:(fixture:{source:string;writer:string;reader:string})=>Promise<void>) {
  const source=crypto.randomUUID();
  const actor=await createAccount({email:source+'@example.test',name:'Muster Kostenimport',role:'admin',password});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  try {
    const [writer,reader]=await Promise.all([
      createToken(actor,{label:'Muster Schreibzugriff',scope:'write'}),
      createToken(actor,{label:'Muster Lesezugriff',scope:'read'}),
    ]);
    await run({source,writer:writer.token,reader:reader.token});
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source IN ($1,$2)',[source,source+'-partner']);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[actor.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
}

const entry=(source:string,reference:string)=>({source,reference,...original});
const checked=(entries:unknown[],token?:string)=>write('/costs/import/checked',{entries},token);
const unchecked=(entries:unknown[],writer:string)=>write('/costs',{entries},writer);
const stored=(source:string,reference:string)=>first(db,
  'SELECT id,project_id,auto_assignment_blocked,name,cents,cost_center FROM costs WHERE source=$1 AND reference=$2',
  [source,reference]);

async function conflicted(response:Response,source:string,reference:string,current:typeof original|null) {
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({
    error:expect.any(String),code:'cost_import_conflict',source,reference,current_document:current,
  });
}

test('REST-Kostenimport ohne Vorschau übernimmt Belegdaten in Eingabereihenfolge',()=>withWriter(async ({source,writer})=>{
  const document=entry(source,'B-1');
  expect((await unchecked([document],writer)).status).toBe(201);
  expect((await unchecked([{...document,cents:3000}],writer)).status).toBe(201);
  const response=await unchecked([{...document,cents:2000},entry(source+'-partner','B-1')],writer);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject([{source,cents:2000},{source:source+'-partner',cents:1200}]);
  expect(await stored(source,'B-1')).toMatchObject({...original,cents:2000});
}));

test('Die Importvorschau liest nur die vorhandenen Belege der angeforderten Schlüssel',()=>withWriter(async ({source,writer})=>{
  const first=entry(source,'B-1');
  const partner=entry(source+'-partner','B-1');
  const unrequested=entry(source,'B-2');
  expect((await unchecked([first,partner,unrequested],writer)).status).toBe(201);
  expect((await unchecked([{...partner,cents:4200}],writer)).status).toBe(201);

  const keys=[{source,reference:'B-1'},{source:partner.source,reference:'B-1'},{source,reference:'B-3'}];
  const preview=await write('/costs/import/preview',{entries:keys},writer);
  expect(preview.status,await preview.clone().text()).toBe(200);
  const found=await preview.json() as {source:string;cents:number;reference:string}[];
  expect(found).toHaveLength(2);
  expect(found).toEqual(expect.arrayContaining([
    expect.objectContaining(first),expect.objectContaining({...partner,cents:4200}),
  ]));
  expect(await stored(source,'B-3')).toBeUndefined();
}));

test.each([
  ['geändertem Betrag',{cents:3000}],
  ['geänderter Bezeichnung',{name:'Korrigiertes Material'}],
  ['geänderter Kostenstelle',{cost_center:'Korrigierte Kostenstelle'}],
] as const)('Eine veraltete Vorschau mit %s lässt den gesamten Import unverändert',(_,change)=>withWriter(async ({source,writer})=>{
  const document=entry(source,'B-9');
  const other=entry(source,'B-2');
  const control=entry(source,'B-3');
  const newer={...original,...change};
  expect((await unchecked([document,other,control],writer)).status).toBe(201);
  expect((await unchecked([{...document,...newer},{...other,cents:3000}],writer)).status).toBe(201);

  await conflicted(await checked([
    {...entry(source+'-partner','B-1'),expected_document:null},
    {...control,cents:2000,expected_document:original},
    {...document,cents:2000,expected_document:original},
    {...other,cents:2000,expected_document:original},
  ],writer),source,'B-9',newer);
  expect(await stored(source+'-partner','B-1')).toBeUndefined();
  expect(await stored(source,'B-9')).toMatchObject(newer);
  expect(await stored(source,'B-2')).toMatchObject({cents:3000});
  expect(await stored(source,'B-3')).toMatchObject(original);
}));

test('Geprüfter Import erkennt neu angelegte oder fehlende Belege und verlangt eine vollständige Basis',()=>withWriter(async ({source,writer,reader})=>{
  const document=entry(source,'B-1');
  const proposal={...document,cents:2000};
  const fresh={...proposal,expected_document:null};
  expect((await checked([fresh])).status).toBe(401);
  expect((await checked([fresh],reader)).status).toBe(403);
  for(const payload of [proposal,{...proposal,expected_document:{cents:1200}}]) {
    const response=await checked([payload],writer);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'invalid_input'});
  }
  expect(await stored(source,'B-1')).toBeUndefined();
  await conflicted(await checked([{...proposal,expected_document:original}],writer),source,'B-1',null);
  expect((await unchecked([document],writer)).status).toBe(201);
  await conflicted(await checked([fresh],writer),source,'B-1',original);
  expect(await stored(source,'B-1')).toMatchObject(original);
}));

test('Geprüfter Import nutzt dieselbe Duplikatprüfung und unterscheidet Quellen',()=>withWriter(async ({source,writer})=>{
  const document=entry(source,'B-1');
  const first={...document,expected_document:null};
  const otherSource={...first,source:source+'-partner',cents:8700};
  const duplicates=await checked([first,otherSource,{...first,source:` ${source} `,reference:' B-1 '}],writer);
  expect(duplicates.status).toBe(400);
  expect(await duplicates.json()).toMatchObject({code:'invalid_input',error:expect.stringContaining('Zeilen 1, 3')});
  const unicode={...first,reference:'\uD800'};
  const unicodeCollision=await checked([unicode,{...unicode,reference:'\uFFFD'}],writer);
  expect(unicodeCollision.status).toBe(400);
  expect(await unicodeCollision.json()).toMatchObject({code:'invalid_input',error:expect.stringContaining('Zeilen 1, 2')});
  expect(await stored(source,'B-1')).toBeUndefined();
  expect(await stored(source+'-partner','B-1')).toBeUndefined();

  const response=await checked([otherSource,first],writer);
  expect(response.status).toBe(201);
  expect(await response.json()).toMatchObject([otherSource,first].map(({source,reference,cents})=>({source,reference,cents})));
}));

test('Eine neue oder ausdrücklich entfernte Projektzuordnung bleibt beim geprüften Import erhalten',()=>withWriter(async ({source,writer})=>{
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const document={...entry(source,'B-1'),cost_center:source};
  const {name,cents,cost_center}=document;
  const baseline={name,cents,cost_center};
  try {
    const projectA=await saveCore('projects',{name:'Muster Westflügel',contact_id:contact.id,cost_center});
    const projectB=await saveCore('projects',{name:'Muster Lager',contact_id:contact.id});
    const response=await unchecked([document],writer);
    expect(response.status).toBe(201);
    const [cost]=await response.json();
    expect(cost.project_id).toBe(projectA.id);
    expect((await write(`/costs/${cost.id}`,{project_id:projectB.id},writer,'PATCH')).status).toBe(200);
    expect((await checked([{...document,cents:2000,expected_document:baseline}],writer)).status).toBe(201);
    expect(await stored(source,'B-1')).toMatchObject({cents:2000,project_id:projectB.id,auto_assignment_blocked:false});
    expect((await write(`/costs/${cost.id}`,{project_id:null},writer,'PATCH')).status).toBe(200);
    expect((await checked([{...document,cents:3000,expected_document:{...baseline,cents:2000}}],writer)).status).toBe(201);
    expect(await stored(source,'B-1')).toMatchObject({cents:3000,project_id:null,auto_assignment_blocked:true});
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM projects WHERE contact_id=$1',[contact.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
}));

test('Geprüfter Import ist mit der Sitzung eines Teammitglieds möglich',async()=>{
  const source=crypto.randomUUID();
  const email=source+'@example.test';
  const actor=await createAccount({email,name:'Muster Teammitglied',role:'member',password});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  try {
    const login=await write('/login',{email,password});
    expect(login.status).toBe(200);
    const cookie=login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value));
    if(!cookie) throw new Error('Sitzungscookie fehlt.');
    const response=await write('/costs/import/checked',{
      entries:[{...entry(source,'B-1'),expected_document:null}],
    },undefined,'POST',cookie.split(';')[0]);
    expect(response.status).toBe(201);
    expect(await stored(source,'B-1')).toMatchObject(original);
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});

test.each([['vorhanden',true],['fehlend',false]] as const)(
  'Konkurrierende geprüfte Importe sind atomar (Beleg %s)',(_,exists)=>withWriter(async ({source,writer})=>{
  const document=entry(source,'B-1');
  if(exists) expect((await unchecked([document],writer)).status).toBe(201);
  const expected_document=exists ? original : null;
  const changes=[2000,3000];
  const responses=await Promise.all(changes.map(cents=>checked([
    {...entry(source,`Kontrollbeleg-${cents}`),expected_document:null},
    {...document,cents,expected_document},
  ],writer)));

  expect(responses.map(response=>response.status).sort()).toEqual([201,409]);
  const winner=responses.findIndex(response=>response.status===201);
  const loser=1-winner;
  const savedDocument={...original,cents:changes[winner]!};
  expect(await responses[winner]!.json()).toMatchObject([
    {reference:`Kontrollbeleg-${changes[winner]}`},{reference:'B-1',...savedDocument},
  ]);
  await conflicted(responses[loser]!,source,'B-1',savedDocument);
  expect(await stored(source,'B-1')).toMatchObject(savedDocument);
  expect(await stored(source,`Kontrollbeleg-${changes[winner]}`)).toMatchObject(original);
  expect(await stored(source,`Kontrollbeleg-${changes[loser]}`)).toBeUndefined();
}));

async function waitForBlockedTransaction(locker:number) {
  for(let attempt=0;attempt<80;attempt++){
    const waiting=await first<{pid:number}>(db,`
      SELECT pid FROM pg_stat_activity WHERE datname=current_database() AND $1::integer=ANY(pg_blocking_pids(pid))
    `,[locker]);
    if(waiting) return waiting.pid;
    await Bun.sleep(20);
  }
  throw new Error('Der konkurrierende Import wartete nicht auf die erwartete Transaktion.');
}

test('Geprüfter Import liest den konkurrierend angelegten Beleg nach der Indexsperre',()=>withWriter(async ({source,writer})=>{
  const document=entry(source,'B-1');
  const held=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  const creating=db.begin(async transaction=>{
    const locker=await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid');
    await transaction.unsafe(`
      INSERT INTO costs(source,reference,name,cents,cost_center) VALUES ($1,$2,$3,$4,$5)
    `,[source,document.reference,document.name,document.cents,document.cost_center]);
    held.resolve(locker!.pid);
    await release.promise;
  });
  let importing:Promise<Response>|undefined;
  try {
    const locker=await Promise.race([held.promise,creating.then(()=>{throw new Error('Die Testsperre wurde vorzeitig aufgehoben.');})]);
    importing=checked([
      {...entry(source,'B-2'),expected_document:null},{...document,cents:2000,expected_document:null},
    ],writer);
    await waitForBlockedTransaction(locker);
    release.resolve();
    await conflicted(await importing,source,'B-1',original);
    expect(await stored(source,'B-1')).toMatchObject(original);
    expect(await stored(source,'B-2')).toBeUndefined();
  } finally {
    release.resolve();
    await Promise.allSettled([creating,importing]);
  }
}),10_000);

test('Geprüfter Import erhält eine parallel aufgehobene Projektzuordnung',()=>withWriter(async ({source,writer})=>{
  const document={...entry(source,'B-1'),cost_center:source};
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const held=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  let reassigning:Promise<unknown>|undefined;
  let importing:Promise<Response>|undefined;
  try {
    const project=await saveCore('projects',{name:'Muster Westflügel',contact_id:contact.id,cost_center:source});
    const response=await unchecked([document],writer);
    expect(response.status).toBe(201);
    const [cost]=await response.json();
    expect(cost.project_id).toBe(project.id);
    reassigning=db.begin(async transaction=>{
      const locker=await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid');
      await transaction.unsafe('UPDATE costs SET project_id=NULL,auto_assignment_blocked=true WHERE id=$1',[cost.id]);
      held.resolve(locker!.pid);
      await release.promise;
    });
    const locker=await Promise.race([held.promise,reassigning.then(()=>{throw new Error('Die Testsperre wurde vorzeitig aufgehoben.');})]);
    importing=checked([{...document,cents:2000,expected_document:{...original,cost_center:source}}],writer);
    await waitForBlockedTransaction(locker);
    release.resolve();
    expect((await importing).status).toBe(201);
    expect(await stored(source,'B-1')).toMatchObject({cents:2000,project_id:null,auto_assignment_blocked:true});
  } finally {
    release.resolve();
    await Promise.allSettled([reassigning,importing]);
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM projects WHERE contact_id=$1',[contact.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
}),10_000);

test('Überlappende Batches in umgekehrter Belegreihenfolge prüfen ihre Basis nach einer Deadlock-Auflösung',()=>withWriter(async ({source,writer})=>{
  const firstDocument=entry(source,'B-1');
  const secondDocument=entry(source,'B-2');
  const guard=entry(source,'B-3');
  expect((await unchecked([firstDocument,secondDocument,guard],writer)).status).toBe(201);
  const held=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  const guarding=db.begin(async transaction=>{
    const locker=await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid');
    await transaction.unsafe('SELECT id FROM costs WHERE source=$1 AND reference=$2 FOR UPDATE',[source,guard.reference]);
    held.resolve(locker!.pid);
    await release.promise;
  });
  const expected_document=original;
  let firstBatch:Promise<Response>|undefined;
  let secondBatch:Promise<Response>|undefined;
  try {
    const locker=await Promise.race([held.promise,guarding.then(()=>{throw new Error('Die Testsperre wurde vorzeitig aufgehoben.');})]);
    firstBatch=checked([
      {...firstDocument,cents:2000,expected_document},{...guard,expected_document},
      {...secondDocument,cents:2000,expected_document},
    ],writer);
    const firstPid=await waitForBlockedTransaction(locker);
    secondBatch=checked([
      {...secondDocument,cents:3000,expected_document},{...firstDocument,cents:3000,expected_document},
    ],writer);
    await waitForBlockedTransaction(firstPid);
    release.resolve();
    const [responseA,responseB]=await Promise.all([firstBatch,secondBatch]);
    expect([responseA.status,responseB.status].sort()).toEqual([201,409]);
    const firstWon=responseA.status===201;
    const savedDocument={...original,cents:firstWon ? 2000 : 3000};
    await conflicted(firstWon ? responseB : responseA,source,firstWon ? 'B-2' : 'B-1',savedDocument);
    expect(await stored(source,'B-1')).toMatchObject(savedDocument);
    expect(await stored(source,'B-2')).toMatchObject(savedDocument);
    expect(await stored(source,'B-3')).toMatchObject(original);
  } finally {
    release.resolve();
    await Promise.allSettled([guarding,firstBatch,secondBatch]);
  }
}),10_000);
