import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

type Cost = {
  id:string; project_id:string|null; source:string; reference:string; cost_center:string;
  name:string; cents:number; auto_assignment_blocked:boolean; haben_linked?:boolean;
};
const endpoint='http://desk.local/api/v1/costs';
const costId=(index:number)=>`ffffffff-ffff-4fff-bfff-${String(index).padStart(12,'0')}`;

test('Projektfilter begrenzt Belegseiten vor dem Cursor und meldet unbekannte Projekte',async()=>{
  const origin=process.env.DESK_ORIGIN || 'http://desk.local';
  const email=`${crypto.randomUUID()}@example.test`;
  const password='muster-test-passwort';
  const member=required(await createAccount({role:'member',name:'Muster Projektleitung',email,password}));
  const contact=crypto.randomUUID();
  const project=crypto.randomUUID();
  const other=crypto.randomUUID();
  const source=`muster-projektbelege-${crypto.randomUUID()}`;
  try {
    const session=await handle(new Request(origin+'/api/v1/login',{
      method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},
      body:JSON.stringify({email,password}),
    }));
    expect(session.status).toBe(200);
    const cookie=session.headers.get('set-cookie')!.split(';')[0];
    const request=(filter:string,query='',authenticated=true)=>handle(new Request(
      `${origin}/api/v1/costs?project_id=${filter}${query}`,{headers:authenticated?{Cookie:cookie}:{}}));
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contact,'Muster Auftragsservice']);
    await db.unsafe('INSERT INTO projects(id,name,contact_id) VALUES($1,$2,$3),($4,$5,$3)',
      [project,'Büroinstallation',contact,other,'Veranstaltungsbetreuung']);
    expect((await request(project,'',false)).status).toBe(401);
    expect((await request('ungültig')).status).toBe(400);
    expect((await request(crypto.randomUUID())).status).toBe(404);
    const empty=await request(other);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual([]);
    await db.unsafe(`INSERT INTO costs(project_id,source,reference,name,cents)
      SELECT CASE WHEN n<=3 THEN $1::uuid WHEN n%2=0 THEN $2::uuid END,$3,n::text,
        'Materialbeleg ' || n,CASE WHEN n=2 THEN -500 ELSE 1000 END
      FROM generate_series(1,1700) AS n`,[project,other,source]);
    const first=await request(project,'&limit=2&cursor=start&include=haben-links');
    expect(first.status).toBe(200);
    const firstPage=await first.json() as Cost[];
    expect(firstPage).toHaveLength(2);
    await db.unsafe('UPDATE costs SET project_id=NULL WHERE id=$1',[firstPage[0].id]);
    const secondPage=await (await request(project,`&limit=2&include=haben-links&cursor=${firstPage[1].id}`)).json() as Cost[];
    expect(secondPage).toHaveLength(1);
    const entries=[...firstPage,...secondPage];
    expect(entries.map(cost=>cost.reference).sort()).toEqual(['1','2','3']);
    expect(entries.every(cost=>cost.project_id===project && cost.haben_linked===false)).toBe(true);
    expect(entries.find(cost=>cost.reference==='2')?.cents).toBe(-500);
    expect((await (await request(project,'&offset=1')).json()) as Cost[]).toHaveLength(1);
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM projects WHERE id IN ($1,$2)',[project,other]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[member.id]);
  }
});

test('Ist-Kosten-Cursor findet alle Belege nach einer neuen Zuordnung an der Seitengrenze',async()=>{
  const account=required(await createAccount({role:'admin',name:'Muster Controllingteam',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(account,{label:'Ist-Kosten lesen',scope:'read'});
  const writer=await createToken(account,{label:'Ist-Kosten zuordnen',scope:'write'});
  const contactId=crypto.randomUUID();
  const targetProject=crypto.randomUUID();
  const otherProject=crypto.randomUUID();
  const source=`muster-belege-${crypto.randomUUID()}`;
  const expectedIds=Array.from({length:201},(_,index)=>costId(index+1));
  const list=(query:string)=>handle(new Request(endpoint+query,{headers:{Authorization:`Bearer ${reader.token}`}}));
  const assign=(token:string)=>handle(new Request(endpoint+'/'+costId(1),{
    method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
    body:JSON.stringify({project_id:otherProject,expected_assignment:{project_id:null,auto_assignment_blocked:false}}),
  }));
  async function page(query:string):Promise<Cost[]> {
    const response=await list(query);
    expect(response.status).toBe(200);
    return response.json();
  }

  try {
    expect((await handle(new Request(endpoint+'?cursor=start'))).status).toBe(401);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contactId,'Muster Auftragsservice']);
    await db.unsafe('INSERT INTO projects(id,name,contact_id) VALUES($1,$2,$3),($4,$5,$3)',
      [targetProject,'Büroinstallation',contactId,otherProject,'Veranstaltungsbetreuung']);
    await db.unsafe(`INSERT INTO costs(id,project_id,source,reference,cost_center,name,cents,auto_assignment_blocked)
      SELECT ('ffffffff-ffff-4fff-bfff-' || lpad(n::text,12,'0'))::uuid,
        CASE WHEN n=201 THEN $1::uuid END,$2,'M-' || lpad(n::text,3,'0'),'K-012',
        CASE WHEN n=201 THEN 'Abrechnung Montage' ELSE 'Materialbeleg ' || lpad(n::text,3,'0') END,
        CASE WHEN n=201 THEN 50000 WHEN n=2 THEN -500 ELSE 1000 END,n=2
      FROM generate_series(1,201) AS n`,[targetProject,source]);

    const firstPage=await page(`?limit=200&cursor=${costId(0)}`);
    expect(firstPage).toHaveLength(200);
    expect(firstPage[1]).toMatchObject({id:costId(2),cents:-500,project_id:null,auto_assignment_blocked:true});
    expect((await assign(reader.token)).status).toBe(403);
    const assigned=await assign(writer.token);
    expect(assigned.status).toBe(200);
    expect(await assigned.json()).toMatchObject({id:costId(1),project_id:otherProject,auto_assignment_blocked:false});

    const secondPage=await page(`?limit=200&cursor=${firstPage.at(-1)!.id}`);
    const target:Cost={id:costId(201),project_id:targetProject,source,reference:'M-201',
      cost_center:'K-012',name:'Abrechnung Montage',cents:50000,auto_assignment_blocked:false};
    expect(secondPage).toEqual([target]);
    expect(await page(`?include=haben-links&limit=200&cursor=${firstPage.at(-1)!.id}`))
      .toEqual([{...target,haben_linked:false}]);
    expect([...firstPage,...secondPage].map(cost=>cost.id)).toEqual(expectedIds);

    expect(await page('?limit=200&offset=1')).toEqual(await rows<Cost>(db,
      'SELECT * FROM costs ORDER BY (project_id IS NULL) DESC,name,id LIMIT 200 OFFSET 1'));
    expect(await page('?limit=2&cursor=start&offset=0')).toEqual(await rows<Cost>(db,'SELECT * FROM costs ORDER BY id LIMIT 2'));
    for(const query of ['?cursor=unbekannt','?cursor=start&offset=1','?cursor=start&limit=201']){
      expect((await list(query)).status).toBe(400);
    }

    await db.unsafe('DELETE FROM costs WHERE id=$1',[target.id]);
    const fullPage=await page(`?limit=200&cursor=${costId(0)}`);
    expect(fullPage.map(cost=>cost.id)).toEqual(expectedIds.slice(0,200));
    expect(fullPage[0]).toMatchObject({project_id:otherProject});
    expect(await page(`?limit=200&cursor=${fullPage.at(-1)!.id}`)).toEqual([]);
  } finally {
    await db.unsafe('DELETE FROM costs WHERE source=$1',[source]);
    await db.unsafe('DELETE FROM projects WHERE id IN ($1,$2)',[targetProject,otherProject]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contactId]);
    await db.unsafe('DELETE FROM api_tokens WHERE id IN ($1,$2)',[reader.id,writer.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[account.id]);
  }
});
