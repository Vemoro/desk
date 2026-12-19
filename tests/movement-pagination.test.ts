import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { db,first,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1';

type Movement = {
  id:string; item_id:string; location_id:string; actor_id:string; action:string; quantity:number; created_at:string;
  project_id:string|null; reservation_id:string|null; corrects_movement_id:string|null; correction_reason:string|null;
  delivery_reference:string|null;
};

function request(path:string,token?:string,input?:object) {
  return handle(new Request(endpoint+path,{
    method:input ? 'POST' : 'GET',
    headers:{...(token && {Authorization:`Bearer ${token}`}),...(input && {'Content-Type':'application/json'})},
    body:input && JSON.stringify(input),
  }));
}

async function createReader() {
  const account=required(await createAccount({role:'admin',name:'Muster Lager',email:`${crypto.randomUUID()}@example.test`,
    password:'muster-test-passwort'}));
  const reader=await createToken(account,{label:'Bewegungen lesen',scope:'read'});
  return {account,reader};
}

test('Bewegungsseiten behalten Reihenfolge und Teilkorrektur bei neuem Wareneingang',async()=>{
  const {account,reader}=await createReader();
  const writer=await createToken(account,{label:'Wareneingänge buchen',scope:'write'});
  const [item,location]=Array.from({length:2},()=>crypto.randomUUID());
  const prefix=item.slice(0,-3);
  const movementId=(number:number)=>prefix+number.toString(16).padStart(3,'0');
  const partial=movementId(1);
  const original=movementId(2);
  const expectedOrder=[...Array.from({length:198},(_,index)=>index+4),3,1,2].map(movementId);

  async function page(query:string):Promise<Movement[]> {
    const response=await request('/movements?'+query,reader.token);
    expect(response.status).toBe(200);
    return response.json();
  }

  try {
    const previousLast=await first<{id:string}>(db,'SELECT id FROM movements ORDER BY created_at ASC,id DESC LIMIT 1');
    if(!previousLast) expect(await page('limit=200&cursor=start')).toEqual([]);
    await db.unsafe('INSERT INTO items(id,name,code,kind) VALUES($1,$2,$3,$4)',[item,'Muster Montageband',item,'consumable']);
    await db.unsafe('INSERT INTO locations(id,name) VALUES($1,$2)',[location,'Musterlager '+location]);
    // The correction and its receipt tie in PostgreSQL. The preceding receipt is one microsecond newer.
    await db.unsafe(`WITH anchor AS (SELECT date_trunc('milliseconds',clock_timestamp()) AS time)
      INSERT INTO movements(id,item_id,location_id,actor_id,action,quantity,created_at,corrects_movement_id,correction_reason)
      SELECT ($1 || lpad(to_hex(n),3,'0'))::uuid,$2,$3,$4,
        CASE WHEN n=1 THEN 'correct_receive' ELSE 'receive' END,CASE WHEN n=2 THEN 2 ELSE 1 END,
        time+CASE WHEN n<=2 THEN interval '456 microseconds' WHEN n=3 THEN interval '457 microseconds'
          ELSE interval '789 microseconds' END,
        CASE WHEN n=1 THEN $5::uuid END,CASE WHEN n=1 THEN 'Erste Teilkorrektur' END
      FROM anchor,generate_series(1,201) AS n`,[prefix,item,location,account.id,original]);

    const legacyFirst=await page('limit=200&offset=0');
    const legacyLast=await page('limit=1&offset=200');
    expect([...legacyFirst,...legacyLast].map(row=>row.id)).toEqual(expectedOrder);
    const legacyPartial=required(legacyFirst.at(-1));
    const legacyOriginal=required(legacyLast[0]);
    expect(legacyFirst.slice(-2).every(row=>row.created_at===legacyOriginal.created_at)).toBe(true);
    expect(legacyPartial).toMatchObject({id:partial,action:'correct_receive',quantity:1,corrects_movement_id:original});
    expect(legacyOriginal.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(legacyOriginal).toEqual({
      id:original,item_id:item,location_id:location,actor_id:account.id,action:'receive',quantity:2,
      created_at:legacyOriginal.created_at,
      project_id:null,reservation_id:null,corrects_movement_id:null,correction_reason:null,delivery_reference:null,
    });

    const initial=await page('cursor=start&limit=200&offset=0');
    expect(initial).toEqual(legacyFirst);
    const receipt={action:'receive',item_id:item,location_id:location,quantity:1};
    expect((await request('/movements',reader.token,receipt)).status).toBe(403);
    const added=await request('/movements',writer.token,receipt);
    expect(added.status).toBe(201);
    const addedRow=await added.json();

    expect(await page('limit=1&offset=200')).toEqual([legacyPartial]);
    const continued=await page('limit=200&cursor='+initial.at(-1)!.id);
    expect(continued[0]?.id).toBe(original);
    const originalRows=[...initial,...continued].filter(row=>row.item_id===item);
    expect(originalRows).toEqual([...legacyFirst,...legacyLast]);
    expect(await page('limit=1&cursor='+movementId(3))).toEqual([legacyPartial]);
    expect(await page('limit=1&cursor=start')).toEqual([addedRow]);

    if(!previousLast) expect(continued).toEqual(legacyLast);
    const [last,penultimate]=await rows<{id:string}>(db,'SELECT id FROM movements ORDER BY created_at ASC,id DESC LIMIT 2');
    expect((await page('limit=1&cursor='+penultimate.id)).map(row=>row.id)).toEqual([last.id]);
    expect(await page('limit=1&cursor='+last.id)).toEqual([]);

    const correctionPath=`/movements/${original}/corrections`;
    const correct=(token:string,quantity:number)=>request(correctionPath,token,{quantity,reason:'Restkorrektur'});
    expect((await correct(reader.token,1)).status).toBe(403);
    expect((await correct(writer.token,2)).status).toBe(409);
    const corrected=await correct(writer.token,1);
    expect(corrected.status).toBe(201);
    expect(await corrected.json()).toMatchObject({action:'correct_receive',quantity:1,corrects_movement_id:original});
    expect((await correct(writer.token,1)).status).toBe(409);
  } finally {
    await db.unsafe('DELETE FROM movements WHERE item_id=$1',[item]);
    await db.unsafe('DELETE FROM items WHERE id=$1',[item]);
    await db.unsafe('DELETE FROM locations WHERE id=$1',[location]);
    await db.unsafe('DELETE FROM api_tokens WHERE user_id=$1',[account.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[account.id]);
  }
});

test('Bewegungscursor benötigt Leserechte und lehnt ungültige Fortsetzungen ab',async()=>{
  const {account,reader}=await createReader();
  try {
    expect((await request('/movements?cursor=start')).status).toBe(401);
    expect((await request('/movements?cursor=start',reader.token)).status).toBe(200);
    const invalid=['cursor=start&offset=1','cursor=unbekannt','cursor='+crypto.randomUUID()];
    const responses=await Promise.all(invalid.map(query=>request('/movements?'+query,reader.token)));
    expect(responses.map(response=>response.status)).toEqual([400,400,400]);
  } finally {
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[reader.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[account.id]);
  }
});
