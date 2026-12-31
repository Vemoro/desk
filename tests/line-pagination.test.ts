import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

type Line = { id:string; project_id:string; kind:'buy'|'sell'; name:string; quantity:number; unit_cents:number };
const endpoint='http://desk.local/api/v1/lines';
const lineId=(number:number)=>`ffffffff-ffff-4fff-afff-${String(number).padStart(12,'0')}`;

test('Kalkulationscursor findet alle Positionen trotz Änderungen an Name und Art',async()=>{
  const actor=required(await createAccount({role:'admin',name:'Muster Kalkulationsteam',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(actor,{label:'Kalkulationsseiten lesen',scope:'read'});
  const headers={Authorization:`Bearer ${reader.token}`};
  const list=(query:string)=>handle(new Request(endpoint+query,{headers}));
  const contactId=crypto.randomUUID();
  const projectId=crypto.randomUUID();
  const expected=Array.from({length:201},(_,index)=>lineId(index+1));

  async function page(query:string):Promise<Line[]> {
    const response=await list(query);
    expect(response.status).toBe(200);
    return response.json();
  }

  try {
    expect((await handle(new Request(endpoint+'?cursor=start'))).status).toBe(401);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contactId,'Muster Auftragsservice']);
    await db.unsafe('INSERT INTO projects(id,name,contact_id) VALUES($1,$2,$3)',[projectId,'Muster Kalkulation',contactId]);
    await db.unsafe(`INSERT INTO lines(id,project_id,kind,name,quantity,unit_cents)
      SELECT ('ffffffff-ffff-4fff-afff-' || lpad(n::text,12,'0'))::uuid,$1::uuid,'buy',
        '000 Einkauf ' || lpad(n::text,3,'0'),1,CASE WHEN n=201 THEN 50000 ELSE 1000 END
      FROM generate_series(1,201) AS n`,[projectId]);

    const firstPage=await page(`?limit=200&cursor=${lineId(0)}`);
    await db.unsafe('UPDATE lines SET name=$1 WHERE id=$2',['Zulieferung Einkauf 001',lineId(1)]);
    await db.unsafe('UPDATE lines SET kind=$1 WHERE id=$2',['sell',lineId(2)]);
    const secondPage=await page(`?limit=200&cursor=${firstPage.at(-1)!.id}`);
    const target:Line={id:lineId(201),project_id:projectId,kind:'buy',name:'000 Einkauf 201',quantity:1,unit_cents:50000};
    expect(secondPage).toEqual([target]);
    expect([...firstPage,...secondPage].map(line=>line.id)).toEqual(expected);
    expect(firstPage[0]).toEqual({...target,id:lineId(1),name:'000 Einkauf 001',unit_cents:1000});

    const scoped=await page(`?project_id=${projectId}&limit=200&cursor=start`);
    expect(scoped.map(line=>line.id)).toEqual(expected.slice(0,200));
    expect(await page(`?project_id=${projectId}&limit=200&cursor=${scoped.at(-1)!.id}`)).toEqual([target]);

    const legacy=await page('?limit=200&offset=1');
    expect(legacy).toEqual(await rows<Line>(db,'SELECT * FROM lines ORDER BY kind,name,id LIMIT 200 OFFSET 1'));
    const start=await page('?limit=2&cursor=start&offset=0');
    expect(start).toEqual(await rows<Line>(db,'SELECT * FROM lines ORDER BY id LIMIT 2'));
    for(const query of ['?cursor=unbekannt','?cursor=start&offset=1','?cursor=start&limit=201']){
      expect((await list(query)).status).toBe(400);
    }

    await db.unsafe('DELETE FROM lines WHERE id=$1',[target.id]);
    const fullPage=await page(`?limit=200&cursor=${lineId(0)}`);
    expect(fullPage.map(line=>line.id)).toEqual(expected.slice(0,200));
    expect(fullPage[0]).toMatchObject({name:'Zulieferung Einkauf 001'});
    expect(fullPage[1]).toMatchObject({kind:'sell'});
    const scopedFull=await page(`?project_id=${projectId}&limit=200&cursor=start`);
    expect(scopedFull).toEqual(fullPage);
    expect(await page(`?project_id=${projectId}&limit=200&cursor=${scopedFull.at(-1)!.id}`)).toEqual([]);
    expect(await page(`?limit=200&cursor=${fullPage.at(-1)!.id}`)).toEqual([]);
  } finally {
    await db.unsafe('DELETE FROM lines WHERE project_id=$1',[projectId]);
    await db.unsafe('DELETE FROM projects WHERE id=$1',[projectId]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contactId]);
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[reader.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});

test('Projektfilter gilt vor beiden Seiteneinteilungen der Kalkulationsliste',async()=>{
  const password='muster-test-passwort';
  const actor=required(await createAccount({role:'member',name:'Muster Kalkulationsteam',
    email:`${crypto.randomUUID()}@example.test`,password}));
  const contactId=crypto.randomUUID();
  const projectIds=Array.from({length:3},()=>crypto.randomUUID());
  const [projectId,otherId,emptyId]=projectIds;
  const origin=process.env.DESK_ORIGIN ?? 'http://127.0.0.1';
  const login=await handle(new Request(origin+'/api/v1/login',{
    method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({email:actor.email,password}),
  }));
  expect(login.status).toBe(200);
  const cookie=login.headers.getSetCookie().find(value=>/^(?:__Secure-)?desk-auth\.session_token=/.test(value));
  expect(cookie).toBeDefined();
  const options={headers:{Cookie:cookie!.split(';')[0]}};
  const query=`?project_id=${projectId}`;
  const list=(suffix:string)=>handle(new Request(origin+'/api/v1/lines'+suffix,options));

  try {
    expect((await handle(new Request(origin+'/api/v1/lines'+query))).status).toBe(401);
    expect((await list('?project_id=unbekannt')).status).toBe(400);
    expect((await list(query)).status).toBe(404);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contactId,'Muster Auftragsservice']);
    await db.unsafe("INSERT INTO projects(id,name,contact_id) SELECT id,'Musterprojekt '||id::text,$2 FROM unnest($1::uuid[]) AS id",
      [projectIds,contactId]);
    await db.unsafe(`INSERT INTO lines(id,project_id,kind,name,quantity,unit_cents) VALUES
      ($1,$5,'sell','Verkauf',1,1),($2,$6,'buy','Fremdposition',1,1),
      ($3,$5,'buy','Z Einkauf',1,1),($4,$5,'buy','A Einkauf',1,1)`,
      [lineId(1),lineId(2),lineId(3),lineId(4),projectId,otherId]);

    const offset=await list(query+'&limit=2&offset=1');
    expect(offset.status).toBe(200);
    expect((await offset.json() as Line[]).map(line=>line.id)).toEqual([lineId(3),lineId(1)]);
    const firstPage=await list(query+'&limit=2&cursor=start');
    expect(firstPage.status).toBe(200);
    expect((await firstPage.json() as Line[]).map(line=>line.id)).toEqual([lineId(1),lineId(3)]);
    const tail=await list(query+`&limit=2&cursor=${lineId(3)}`);
    expect(tail.status).toBe(200);
    expect((await tail.json() as Line[]).map(line=>line.id)).toEqual([lineId(4)]);
    const empty=await list(`?project_id=${emptyId}&cursor=start`);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);
  } finally {
    await db.unsafe('DELETE FROM lines WHERE project_id=ANY($1::uuid[])',[projectIds]);
    await db.unsafe('DELETE FROM projects WHERE id=ANY($1::uuid[])',[projectIds]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contactId]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});
