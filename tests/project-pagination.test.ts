import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { projectResponse } from '../src/server/contracts';
import { saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1/projects';
const projectId=(number:number)=>`ffffffff-ffff-4fff-bfff-${String(number).padStart(12,'0')}`;

test('Projektcursor setzt nach einer Umbenennung anhand der ID fort',async()=>{
  const actor=required(await createAccount({role:'admin',name:'Muster Projektteam',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(actor,{label:'Projektseiten lesen',scope:'read'});
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const headers={Authorization:`Bearer ${reader.token}`};
  const list=(query:string)=>handle(new Request(endpoint+query,{headers}));

  async function page(cursor:string,limit=200) {
    const response=await list(`?limit=${limit}&cursor=${cursor}`);
    expect(response.status).toBe(200);
    return projectResponse.array().parse(await response.json());
  }

  try {
    expect((await handle(new Request(endpoint+'?cursor=start'))).status).toBe(401);
    expect(await page(projectId(0))).toEqual([]);

    await db.unsafe(`INSERT INTO projects (id,contact_id,name)
      SELECT ('ffffffff-ffff-4fff-bfff-' || lpad(n::text,12,'0'))::uuid,
        $1::uuid, 'Musterauftrag ' || lpad(n::text,3,'0') FROM generate_series(1,201) AS n`,[contact.id]);
    const expected=Array.from({length:201},(_,index)=>projectId(index+1));
    const firstPage=await page(projectId(0));
    await db.unsafe('UPDATE projects SET name=$1 WHERE id=$2',
      ['Zulieferung Musterauftrag 001',projectId(1)]);
    const secondPage=await page(firstPage.at(-1)!.id);
    expect(secondPage.map(row=>row.id)).toEqual([projectId(201)]);
    expect([...firstPage,...secondPage].map(row=>row.id)).toEqual(expected);

    await db.unsafe('DELETE FROM projects WHERE id=$1',[projectId(201)]);
    expect((await page(projectId(0))).map(row=>row.id)).toEqual(expected.slice(0,200));
    expect(await page(projectId(200))).toEqual([]);
    expect((await list('?cursor=unbekannt')).status).toBe(400);
    expect((await list('?cursor=start&offset=1')).status).toBe(400);

    const earliest=await rows<{id:string}>(db,'SELECT id FROM projects ORDER BY id LIMIT 2');
    expect((await page('start',2)).map(row=>row.id)).toEqual(earliest.map(row=>row.id));
    const legacy=await list('?limit=2&offset=1');
    const legacyExpected=await rows<{id:string}>(db,'SELECT id FROM projects ORDER BY name,id LIMIT 2 OFFSET 1');
    expect(legacy.status).toBe(200);
    expect(projectResponse.array().parse(await legacy.json()).map(row=>row.id)).toEqual(legacyExpected.map(row=>row.id));
  } finally {
    await db.unsafe('DELETE FROM projects WHERE contact_id=$1',[contact.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[reader.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});
