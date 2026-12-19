import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

type Contact = { id:string; name:string; email:string; phone:string; notes:string; haben_id:string|null };
const endpoint='http://desk.local/api/v1/contacts';
const contactId=(number:number)=>`ffffffff-ffff-4fff-9fff-${String(number).padStart(12,'0')}`;

test('Kontaktcursor lädt bei einer Umbenennung vollständig und begrenzt die Antwort auf öffentliche Felder',async()=>{
  const actor=required(await createAccount({role:'admin',name:'Muster Kontaktteam',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(actor,{label:'Kontaktseiten lesen',scope:'read'});
  const headers={Authorization:`Bearer ${reader.token}`};
  const list=(query:string)=>handle(new Request(endpoint+query,{headers}));
  const expected=Array.from({length:201},(_,index)=>contactId(index+1));
  const linkedId=crypto.randomUUID();

  async function page(query:string):Promise<Contact[]> {
    const response=await list(query);
    expect(response.status).toBe(200);
    return response.json();
  }

  try {
    expect((await handle(new Request(endpoint+'?cursor=start'))).status).toBe(401);
    await db.unsafe(`INSERT INTO contacts(id,name,email,phone,notes,haben_id,haben_baseline,haben_export_pending)
      SELECT ('ffffffff-ffff-4fff-9fff-' || lpad(n::text,12,'0'))::uuid,
        '000 Kontakt ' || lpad(n::text,3,'0'),'kontakt-' || n || '@example.test',
        '030 1234','Muster Auftragsservice',CASE WHEN n=201 THEN $1::uuid END,
        '{"intern":true}'::jsonb,true
      FROM generate_series(1,201) AS n`,[linkedId]);

    const firstPage=await page(`?limit=200&cursor=${contactId(0)}`);
    await db.unsafe('UPDATE contacts SET name=$1 WHERE id=$2',['Zulieferung Kontakt 001',contactId(1)]);
    const target:Contact={id:contactId(201),name:'000 Kontakt 201',email:'kontakt-201@example.test',
      phone:'030 1234',notes:'Muster Auftragsservice',haben_id:linkedId};
    const secondPage=await page(`?limit=200&cursor=${firstPage.at(-1)!.id}`);
    expect(secondPage).toEqual([target]);
    expect(firstPage.map(contact=>contact.id)).toEqual(expected.slice(0,200));
    expect(firstPage[0]).toEqual({...target,id:contactId(1),name:'000 Kontakt 001',email:'kontakt-1@example.test',haben_id:null});

    const legacy=await page('?limit=2&offset=1');
    const expectedLegacy=await rows<Contact>(db,
      'SELECT id,name,email,phone,notes,haben_id FROM contacts ORDER BY name,id LIMIT 2 OFFSET 1');
    expect(legacy).toEqual(expectedLegacy);
    const start=await page('?limit=2&cursor=start&offset=0');
    const expectedStart=await rows<Contact>(db,'SELECT id,name,email,phone,notes,haben_id FROM contacts ORDER BY id LIMIT 2');
    expect(start).toEqual(expectedStart);
    expect((await list('?cursor=unbekannt')).status).toBe(400);
    expect((await list('?cursor=start&offset=1')).status).toBe(400);
    expect((await list('?cursor=start&limit=201')).status).toBe(400);

    await db.unsafe('DELETE FROM contacts WHERE id=$1',[target.id]);
    const fullPage=await page(`?limit=200&cursor=${contactId(0)}`);
    expect(fullPage.map(contact=>contact.id)).toEqual(expected.slice(0,200));
    expect(await page(`?limit=200&cursor=${fullPage.at(-1)!.id}`)).toEqual([]);

    const replacement=contactId(202);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[replacement,'Muster Neuanlage']);
    const reloaded=await page(`?limit=200&cursor=${contactId(0)}`);
    const continuation=await page(`?limit=200&cursor=${reloaded.at(-1)!.id}`);
    expect(reloaded.map(contact=>contact.id)).toEqual(expected.slice(0,200));
    expect(continuation.map(contact=>contact.id)).toEqual([replacement]);
    expect(await page(`?limit=200&cursor=${replacement}`)).toEqual([]);
  } finally {
    await db.unsafe('DELETE FROM contacts WHERE id BETWEEN $1 AND $2',[contactId(1),contactId(202)]);
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[reader.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});
