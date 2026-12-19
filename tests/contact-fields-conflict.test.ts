import { expect,test } from 'bun:test';

if(!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const {handle}=await import('../src/server/api');
const {createAccount,createToken}=await import('../src/server/auth');
const {saveCore}=await import('../src/server/core');
const {db,first}=await import('../src/server/db');
const {required}=await import('../src/server/errors');

const origin=process.env.DESK_ORIGIN || 'http://desk.local';
const password='muster-test-passwort';
const original={name:'Kontor Muster',email:'kontakt@example.test',phone:'+49 30 555 0100',notes:'Rückruf am Vormittag.'};
type ContactFields=typeof original;
type Contact=ContactFields & {id:string;haben_id:string|null};
type Headers=Record<string,string>;

function request(path:string,headers:Headers={},method='GET',body?:object) {
  return handle(new Request(origin+'/api/v1'+path,{
    method,headers:{Origin:origin,...headers,...(body && {'Content-Type':'application/json'})},
    body:body && JSON.stringify(body),
  }));
}

async function saved(response:Response,contact:Contact) {
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(contact);
}

async function conflicted(response:Response,current_fields:Partial<ContactFields>) {
  expect(response.status).toBe(409);
  expect(await response.json()).toEqual({error:expect.any(String),code:'contact_fields_conflict',current_fields});
}

async function withMemberSession(run:(session:Headers)=>Promise<void>) {
  const member=required(await createAccount({email:crypto.randomUUID()+'@example.test',name:'Muster Teammitglied',role:'member',password}));
  try {
    const login=await request('/login',{},'POST',{email:member.email,password});
    expect(login.status).toBe(200);
    const cookie=login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value));
    if(!cookie) throw new Error('Sitzungscookie fehlt.');
    await run({Cookie:cookie.split(';')[0]});
  } finally {
    await db.unsafe('DELETE FROM users WHERE id=$1',[member.id]);
  }
}

async function withContact(run:(fixture:{
  contact:Contact;writer:Headers;path:string;
  token:(scope?:'read'|'write')=>Promise<Headers>;
  patch:(body:object,headers?:Headers)=>Promise<Response>;
  read:()=>Promise<Response>;
  stored:()=>Promise<Contact & {version:string}>;
})=>Promise<void>) {
  const suffix=crypto.randomUUID();
  const actor=required(await createAccount({email:suffix+'@example.test',name:'Muster API',role:'admin',password}));
  const contact:Contact={...original,id:crypto.randomUUID(),haben_id:null};
  const {id}=contact;
  try {
    await db.unsafe('INSERT INTO contacts(id,name,email,phone,notes) VALUES($1,$2,$3,$4,$5)',
      [id,contact.name,contact.email,contact.phone,contact.notes]);
    const token=async (scope:'read'|'write'='write')=>({
      Authorization:'Bearer '+(await createToken(actor,{label:'Muster Kontaktprüfung',scope})).token,
    });
    const writer=await token();
    const path='/contacts/'+id;
    await run({contact,writer,path,token,
      patch:(body,headers=writer)=>request(path,headers,'PATCH',body),
      read:()=>request(path,writer),
      stored:async ()=>required(await first<Contact & {version:string}>(db,
        'SELECT id,name,email,phone,notes,haben_id,xmin::text AS version FROM contacts WHERE id=$1',[id])),
    });
  } finally {
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[id]);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[actor.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
}

test('Zwei nachweislich überlappende bedingte Kontakt-PATCHes speichern genau eine Rückrufnotiz',()=>withContact(async ({
  contact,writer,patch,read,
})=>withMemberSession(async secondWriter=>{
  const targets=['Rückruf am Donnerstag um 14 Uhr.','Rückruf am Freitag um 10 Uhr.'];
  const locked=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  const locking=db.begin(async transaction=>{
    const locker=required(await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid'));
    await transaction.unsafe('SELECT id FROM contacts WHERE id=$1 FOR UPDATE',[contact.id]);
    locked.resolve(locker.pid);
    await release.promise;
  });
  const pending:Promise<Response>[]=[];
  try {
    const locker=await Promise.race([locked.promise,locking.then(()=>{throw new Error('Testsperre vorzeitig beendet.');})]);
    const finished:number[]=[];
    for(const [index,headers] of [writer,secondWriter].entries()) {
      pending.push(patch({notes:'  '+targets[index]+'  ',expected_fields:{notes:contact.notes}},headers).then(response=>{
        finished.push(response.status);
        return response;
      }));
    }

    // Ein Aufruf kann auf den zweiten warten. Beide müssen in der Sperrkette stehen.
    let waiting=0;
    for(let attempt=0;attempt<80 && waiting!==2;attempt++) {
      if(finished.length) throw new Error('PATCH endete vor Freigabe der Testsperre mit HTTP '+finished.join(', ')+'.');
      const state=required(await first<{waiting:number}>(db,`WITH RECURSIVE blocked(pid) AS (
        SELECT $1::integer
        UNION
        SELECT activity.pid FROM pg_stat_activity activity JOIN blocked
          ON blocked.pid=ANY(pg_blocking_pids(activity.pid))
        WHERE activity.datname=current_database() AND activity.wait_event_type='Lock'
      ) SELECT count(*)::integer - 1 AS waiting FROM blocked`,[locker]));
      waiting=state.waiting;
      if(waiting!==2) await Bun.sleep(20);
    }
    expect(waiting).toBe(2);
    release.resolve();
    await locking;

    const responses=await Promise.all(pending);
    expect(responses.map(response=>response.status).sort()).toEqual([200,409]);
    const winner=responses.findIndex(response=>response.status===200);
    await saved(responses[winner],{...contact,notes:targets[winner]});
    await conflicted(responses[1-winner],{notes:targets[winner]});
    await saved(await read(),{...contact,notes:targets[winner]});
  } finally {
    release.resolve();
    await Promise.allSettled([locking,...pending]);
  }
})),10_000);

test('Bedingte Kontakt-PATCHes verbinden getrennte Änderungen aus demselben Ausgangsstand',()=>withContact(async ({
  contact,patch,read,
})=>withMemberSession(async secondWriter=>{
  const phone='+49 30 555 0101';
  const notes='Rückruf am Donnerstag.';
  await saved(await patch({phone,expected_fields:{phone:contact.phone}}),{...contact,phone});
  await saved(await patch({notes,expected_fields:{notes:contact.notes}},secondWriter),{...contact,phone,notes});
  await saved(await read(),{...contact,phone,notes});
})));

test('Ein Mehrfeldkonflikt meldet nur kollidierende Felder und lässt die gesamte Kontaktzeile unverändert',()=>withContact(async ({
  contact,patch,read,stored,
})=>{
  const current={...contact,name:'Kontor Muster GmbH',phone:'+49 30 555 0111',notes:'Rückruf am Donnerstag.'};
  await saved(await patch({name:current.name,phone:current.phone,notes:current.notes}),current);
  const before=await stored();
  await conflicted(await patch({
    name:' '+current.name+' ',email:'',phone:'+49 30 555 0122',notes:'Rückruf am Freitag.',
    expected_fields:{name:contact.name,email:contact.email,phone:contact.phone,notes:contact.notes},
  }),{phone:current.phone,notes:current.notes});
  expect(await stored()).toEqual(before);
  await saved(await read(),current);
}));

test('Ein erneut gesendeter Kontakt-PATCH mit bereits erreichten normalisierten Zielwerten schreibt nicht erneut',()=>withContact(async ({
  contact,patch,read,stored,
})=>{
  const before=await stored();
  const name='Kontor Muster GmbH';
  const notes='Rückruf am Donnerstag.';
  const input={name:'  '+name+'  ',notes:'\n'+notes+'\n',expected_fields:{name:contact.name,notes:contact.notes}};
  expect((await patch(input)).status).toBe(200);
  const after=await stored();
  expect(after.version).not.toBe(before.version);
  expect(after).toMatchObject({name,notes});

  await saved(await patch(input),{...contact,name,notes});
  expect(await stored()).toEqual(after);

  const phone='+49 30 555 0103';
  await saved(await patch({...input,phone,expected_fields:{...input.expected_fields,phone:contact.phone}}),
    {...contact,name,notes,phone});
  await saved(await read(),{...contact,name,notes,phone});
}));

test('Bedingte Kontakt-PATCHes prüfen historische Telefonnummern mit Zeilenumbruch exakt',()=>withContact(async ({
  contact,patch,read,stored,
})=>{
  const legacy='+49 30\n555 0100';
  await db.unsafe('UPDATE contacts SET phone=$2 WHERE id=$1',[contact.id,legacy]);
  const current={...contact,phone:legacy};
  await saved(await read(),current);
  const before=await stored();
  const phone='+49 30 555 0110';
  await conflicted(await patch({phone,expected_fields:{phone:legacy.replace('\n','')}}),{phone:legacy});
  expect(await stored()).toEqual(before);
  await saved(await patch({phone,expected_fields:{phone:legacy}}),{...contact,phone});
  await saved(await read(),{...contact,phone});
}));

test('Bedingte Kontakt-PATCHes verlangen exakt die Zielfelder und gespeicherte Originalwerte als Strings',()=>withContact(async ({
  contact,patch,stored,
})=>{
  const notes='Rückruf am Donnerstag.';
  const invalid=[
    {notes,expected_fields:{}},
    {notes,phone:'',expected_fields:{notes:contact.notes}},
    {notes,expected_fields:{notes:contact.notes,email:contact.email}},
    {notes,expected_fields:{phone:contact.phone}},
    {notes,expected_fields:{notes:contact.notes,haben_id:''}},
    {notes,expected_fields:{notes:contact.notes,['__proto__']:'unerwarteter Schlüssel'}},
    {expected_fields:{notes:contact.notes}},
    {notes,expected_fields:{notes:null}},
    {notes,expected_fields:{notes:123}},
    {notes,expected_fields:null},
    {notes,expected_fields:[]},
    {notes,expected_fields:contact.notes},
    {notes:null,expected_fields:{notes:contact.notes}},
  ];
  const before=await stored();
  for(const body of invalid) {
    const response=await patch(body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'invalid_input'});
  }
  await saved(await patch({expected_fields:{}}),contact);
  expect(await stored()).toEqual(before);
}));

test('Kontakt-PATCHes erhalten Schreib-Token, Mitgliedssitzung, die Projektzuordnung und das bisherige leere Objekt',()=>withContact(async ({
  contact,token,patch,read,stored,
})=>withMemberSession(async session=>{
  const project=await saveCore('projects',{name:'Muster Anbau',contact_id:contact.id});
  try {
    const firstNotes='Rückruf am Donnerstag.';
    const current={...contact,notes:firstNotes};
    await saved(await patch({notes:'  '+firstNotes+'  '}),current);
    const before=await stored();
    await saved(await patch({}),current);
    expect(await stored()).toEqual(before);

    const desired={notes:'Rückruf am Freitag.',expected_fields:{notes:contact.notes}};
    const reader=await token('read');
    for(const [headers,status] of [[{},401],[reader,403]] as const) {
      const response=await patch(desired,headers);
      expect(response.status).toBe(status);
      const error=await response.json();
      expect(error).toEqual({error:expect.any(String)});
      expect(error.error).not.toContain(firstNotes);
    }
    await saved(await read(),current);
    expect(await stored()).toEqual(before);

    await saved(await patch({...desired,expected_fields:{notes:firstNotes}},session),
      {...current,notes:desired.notes});
    await saved(await patch({notes:firstNotes},session),current);
    expect(await first(db,'SELECT contact_id FROM projects WHERE id=$1',[project.id])).toEqual({contact_id:contact.id});
  } finally {
    await db.unsafe('DELETE FROM projects WHERE id=$1',[project.id]);
  }
})));

test('Der Haben-Abgleich kollidiert mit einer alten Telefonnummer und lässt eine unabhängige Desk-Notiz zu',()=>withContact(async ({
  contact,path,writer,patch,read,
})=>{
  const remote={id:crypto.randomUUID(),name:contact.name,email:contact.email,telefon:contact.phone,archived:false};
  const service=Bun.serve({hostname:'127.0.0.1',port:0,fetch(incoming){
    if(incoming.method!=='GET' || new URL(incoming.url).pathname!=='/api/v1/kontakte/'+remote.id ||
      incoming.headers.get('Authorization')!=='Bearer muster-haben-kontakt') return new Response(null,{status:404});
    return Response.json(remote);
  }});
  const previousUrl=process.env.HABEN_URL;
  const previousToken=process.env.HABEN_TOKEN;
  try {
    process.env.HABEN_URL='http://127.0.0.1:'+service.port;
    process.env.HABEN_TOKEN='muster-haben-kontakt';
    const linked=await request(path+'/haben',writer,'POST',{link_id:remote.id});
    expect(linked.status).toBe(201);
    expect(await linked.json()).toEqual({action:'linked'});
    await saved(await read(),{...contact,haben_id:remote.id});

    remote.telefon='+49 30 555 0112';
    const synced=await request(path+'/haben',writer,'POST',{});
    expect(synced.status).toBe(201);
    expect(await synced.json()).toEqual({action:'pulled'});
    const current={...contact,phone:remote.telefon,haben_id:remote.id};
    await saved(await read(),current);

    await conflicted(await patch({phone:'+49 30 555 0133',expected_fields:{phone:contact.phone}}),{phone:remote.telefon});
    const notes='Rückruf am Freitag.';
    await saved(await patch({notes,expected_fields:{notes:contact.notes}}),{...current,notes});
    await saved(await read(),{...current,notes});
  } finally {
    if(previousUrl===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previousUrl;
    if(previousToken===undefined) delete process.env.HABEN_TOKEN; else process.env.HABEN_TOKEN=previousToken;
    service.stop(true);
  }
}));
