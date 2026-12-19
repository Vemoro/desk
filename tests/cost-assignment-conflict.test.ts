import { expect,test } from 'bun:test';

if(!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const {handle}=await import('../src/server/api');
const {createAccount,createToken}=await import('../src/server/auth');
const {importCosts,saveCore}=await import('../src/server/core');
const {db,first}=await import('../src/server/db');

type Assignment = { project_id:string|null; auto_assignment_blocked:boolean };
const assignment=(project_id:string|null,auto_assignment_blocked=false):Assignment=>({project_id,auto_assignment_blocked});
const endpoint='http://desk.local/api/v1';

function patch(id:string,token:string|undefined,body:object) {
  const headers=new Headers({'Content-Type':'application/json',Origin:process.env.DESK_ORIGIN || 'http://desk.local'});
  if(token) headers.set('Authorization',`Bearer ${token}`);
  return handle(new Request(`${endpoint}/costs/${id}`,{method:'PATCH',headers,body:JSON.stringify(body)}));
}

async function saved(response:Response,expected:Assignment) {
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject(expected);
}

async function conflicted(response:Response,expected:Assignment) {
  expect(response.status).toBe(409);
  expect(await response.json()).toMatchObject({
    error:expect.any(String),code:'cost_assignment_conflict',current_assignment:expected,
  });
}

const stored=(id:string)=>first<Assignment & {name:string;cents:number}>(db,
  'SELECT project_id,auto_assignment_blocked,name,cents FROM costs WHERE id=$1',[id]);

async function total(project:string,token:string) {
  const response=await handle(new Request(`${endpoint}/projects/${project}/controlling`,{
    headers:{Authorization:`Bearer ${token}`},
  }));
  expect(response.status).toBe(200);
  return (await response.json()).actual;
}

async function withCost(run:(fixture:{
  id:string; projectA:string; projectB:string;
  token:(scope?:'read'|'write')=>Promise<string>;
})=>Promise<void>,initiallyAssigned=true) {
  const source=crypto.randomUUID();
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const actor=await createAccount({email:source+'@example.test',name:'Muster Kostenverteilung',role:'admin',password:'muster-test-passwort'});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  const token=async (scope:'read'|'write'='write')=>(await createToken(actor,{label:'Muster Kostenverteilung',scope})).token;
  try {
    const projectA=await saveCore('projects',{name:'Muster Westflügel',contact_id:contact.id});
    const projectB=await saveCore('projects',{name:'Muster Lager',contact_id:contact.id});
    const [cost]=await importCosts([{
      source,reference:'MUSTER-001',name:'Montagematerial',cents:3400,
      ...(initiallyAssigned ? {project_id:projectA.id} : {}),
    }]);
    if(!cost) throw new Error('Testbeleg konnte nicht angelegt werden.');
    await run({id:cost.id,projectA:projectA.id,projectB:projectB.id,token});
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM projects WHERE contact_id=$1',[contact.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[actor.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
}

test('Eine veraltete Zuordnung überschreibt eine Aufhebung nicht und verändert keine Projektsumme',()=>withCost(async ({id,projectA,projectB,token})=>{
  const [firstWriter,secondWriter]=await Promise.all([token(),token()]);
  const initial=assignment(projectA);
  const detached=assignment(null,true);
  expect(await total(projectA,firstWriter)).toBe(3400);
  await saved(await patch(id,firstWriter,{project_id:null}),detached);
  await conflicted(await patch(id,secondWriter,{project_id:projectB,expected_assignment:initial}),detached);
  expect(await stored(id)).toMatchObject(detached);
  expect(await total(projectA,firstWriter)).toBe(0);
  expect(await total(projectB,secondWriter)).toBe(0);

  await saved(await patch(id,secondWriter,{project_id:projectB,expected_assignment:detached}),assignment(projectB));
  expect(await total(projectB,secondWriter)).toBe(3400);
  await saved(await patch(id,secondWriter,{project_id:null,expected_assignment:assignment(projectB)}),detached);
  expect(await total(projectB,secondWriter)).toBe(0);
}));

test('Eine zwischenzeitliche Umzuordnung ändert allein die erwartete Projekt-ID',()=>withCost(async ({id,projectA,projectB,token})=>{
  const writer=await token();
  await saved(await patch(id,writer,{project_id:projectB}),assignment(projectB));
  await conflicted(await patch(id,writer,{project_id:null,expected_assignment:assignment(projectA)}),assignment(projectB));
  expect(await stored(id)).toMatchObject(assignment(projectB));
}));

test('Bei leerer Projekt-ID genügt ein Wechsel der automatischen Zuordnungssperre für einen Konflikt',()=>withCost(async ({id,projectA,token})=>{
  const writer=await token();
  expect(await stored(id)).toMatchObject(assignment(null));
  await saved(await patch(id,writer,{project_id:null}),assignment(null,true));
  await conflicted(await patch(id,writer,{project_id:projectA,expected_assignment:assignment(null)}),assignment(null,true));
  expect(await stored(id)).toMatchObject(assignment(null,true));
},false));

async function patchDuringCostUpdate(
  statement:string,parameters:unknown[],send:()=>Promise<Response>,
) {
  const held=Promise.withResolvers<number>();
  const release=Promise.withResolvers<void>();
  const updating=db.begin(async transaction=>{
    const locker=await first<{pid:number}>(transaction,'SELECT pg_backend_pid() AS pid');
    await transaction.unsafe(statement,parameters);
    held.resolve(locker!.pid);
    await release.promise;
  });
  let writing:Promise<Response>|undefined;
  try {
    const locker=await Promise.race([held.promise,updating.then(()=>{throw new Error('Testtransaktion vorzeitig beendet.');})]);
    let finished:number|undefined;
    writing=send().then(response=>{finished=response.status; return response;});
    for(let attempt=0;attempt<80;attempt++){
      if(finished!==undefined) throw new Error(`PATCH endete vor dem konkurrierenden Schreibvorgang mit HTTP ${finished}.`);
      const blocking=await first<{waiting:boolean}>(db,`SELECT EXISTS (
        SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock'
        AND $1::integer=ANY(pg_blocking_pids(pid))
      ) AS waiting`,[locker]);
      if(blocking?.waiting) {
        release.resolve();
        await updating;
        return await writing;
      }
      await Bun.sleep(20);
    }
    throw new Error('PATCH wartete nicht auf den konkurrierenden Schreibvorgang.');
  } finally {
    release.resolve();
    await Promise.allSettled([updating,writing]);
  }
}

test('PATCH vergleicht den Zuordnungsstand auch nach einer konkurrierenden Sperre der Belegzeile',()=>withCost(async ({id,projectA,projectB,token})=>{
  const writer=await token();
  const response=await patchDuringCostUpdate('UPDATE costs SET project_id=NULL,auto_assignment_blocked=true WHERE id=$1',
    [id],()=>patch(id,writer,{project_id:projectB,expected_assignment:assignment(projectA)}));
  await conflicted(response,assignment(null,true));
  expect(await stored(id)).toMatchObject(assignment(null,true));
}),10_000);

test('Parallele Änderungen von Betrag und Bezeichnung bleiben bei passender Zuordnung erhalten',()=>withCost(async ({id,projectA,projectB,token})=>{
  const writer=await token();
  const name='Korrigiertes Montagematerial';
  const cents=5700;
  const response=await patchDuringCostUpdate('UPDATE costs SET name=$2,cents=$3 WHERE id=$1',
    [id,name,cents],()=>patch(id,writer,{project_id:projectB,expected_assignment:assignment(projectA)}));
  await saved(response,assignment(projectB));
  expect(await stored(id)).toEqual({...assignment(projectB),name,cents});
}),10_000);

test('Die Kosten-Zuordnung bleibt mit Schreib-Token abwärtskompatibel und für Lese-Token gesperrt',()=>withCost(async ({id,projectA,projectB,token})=>{
  const [writer,reader]=await Promise.all([token(),token('read')]);
  const input={project_id:projectB,expected_assignment:assignment(projectA)};
  expect((await patch(id,undefined,input)).status).toBe(401);
  expect((await patch(id,reader,input)).status).toBe(403);
  expect(await stored(id)).toMatchObject(assignment(projectA));

  await saved(await patch(id,writer,{project_id:projectB}),assignment(projectB));
  await saved(await patch(id,writer,{project_id:null}),assignment(null,true));
  expect((await patch(crypto.randomUUID(),writer,{project_id:projectB})).status).toBe(404);
}));

test('PATCH prüft beide Angaben des erwarteten Zuordnungsstands',()=>withCost(async ({id,projectA,projectB,token})=>{
  const writer=await token();
  for(const expected_assignment of [
    null,{},{project_id:projectA},{auto_assignment_blocked:false},
    {project_id:'kein UUID',auto_assignment_blocked:false},
    {project_id:projectA,auto_assignment_blocked:'false'},
  ]) {
    const response=await patch(id,writer,{project_id:projectB,expected_assignment});
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({code:'invalid_input'});
  }
  expect(await stored(id)).toMatchObject(assignment(projectA));
}));
