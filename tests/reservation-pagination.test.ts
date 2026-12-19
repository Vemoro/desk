import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { reservationListResponse,reservationPeriodResponse } from '../src/server/contracts';
import { db } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1';
const fixtureStart='2089-07-12T00:00:00Z';
const reservationId=(index:number)=>`ffffffff-ffff-4fff-bfff-fffffffff${index.toString(16).padStart(3,'0')}`;

test('Reservierungscursor behält die Materialbuchung bei einer parallelen Terminverschiebung',async()=>{
  const account=required(await createAccount({role:'admin',name:'Muster Disposition',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(account,{label:'Reservierungen lesen',scope:'read'});
  const writer=await createToken(account,{label:'Lagerbewegung erfassen',scope:'write'});
  const [contact,staffProject,materialProject,item,location]=Array.from({length:5},()=>crypto.randomUUID());
  const target=reservationId(200);
  const periodPath='/reservations/'+reservationId(1)+'/period';

  function request(path:string,token=reader.token,method='GET',body?:unknown) {
    return handle(new Request(endpoint+path,{method,headers:{Authorization:`Bearer ${token}`,
      ...(body===undefined?{}:{'Content-Type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}));
  }

  async function page(params:Record<string,string>) {
    const response=await request('/reservations?'+new URLSearchParams(params));
    expect(response.status).toBe(200);
    return reservationListResponse.parse(await response.json());
  }

  try {
    expect((await handle(new Request(endpoint+'/reservations?cursor=start'))).status).toBe(401);
    expect(await page({cursor:reservationId(0)})).toEqual([]);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contact,'Muster Auftragsservice']);
    await db.unsafe('INSERT INTO projects(id,name,contact_id) VALUES($1,$2,$3),($4,$5,$3)',
      [staffProject,'Muster Veranstaltungsbetreuung',contact,materialProject,'Muster Büroinstallation']);
    await db.unsafe('INSERT INTO items(id,name,code,kind) VALUES($1,$2,$3,$4)',[item,'Muster Montageband',item,'consumable']);
    await db.unsafe('INSERT INTO locations(id,name) VALUES($1,$2)',[location,'Musterlager '+location]);
    const receipt={action:'receive',item_id:item,location_id:location,quantity:5};
    expect((await request('/movements',writer.token,'POST',receipt)).status).toBe(201);
    await db.unsafe(`INSERT INTO reservations(id,project_id,user_id,item_id,location_id,quantity,starts_at,ends_at,status)
      SELECT ('ffffffff-ffff-4fff-bfff-fffffffff' || lpad(to_hex(n),3,'0'))::uuid,
        CASE WHEN n=200 THEN $1::uuid ELSE $2::uuid END,CASE WHEN n<>200 THEN $3::uuid END,
        CASE WHEN n=200 THEN $4::uuid END,CASE WHEN n=200 THEN $5::uuid END,CASE WHEN n=200 THEN 3 ELSE 1 END,
        $6::timestamptz+CASE WHEN n>=198 THEN interval '201 minutes'
          +CASE WHEN n<=199 THEN interval '123455 microseconds' ELSE interval '123456 microseconds' END
          ELSE n*interval '1 minute' END,
        $6::timestamptz+interval '4 hours 123789 microseconds',
        CASE WHEN n=200 THEN 'firm' ELSE 'tentative' END
      FROM generate_series(1,201) AS n`,[materialProject,staffProject,account.id,item,location,fixtureStart]);

    const firstPage=await page({limit:'200',cursor:reservationId(0)});
    expect(firstPage).toHaveLength(200);
    const current=await request(periodPath);
    expect(current.status).toBe(200);
    const {revision}=reservationPeriodResponse.parse(await current.json());
    const shift={revision,starts_at:'2089-07-13T10:00:00.765432Z',ends_at:'2089-07-13T11:00:00Z'};
    expect((await request(periodPath,reader.token,'PATCH',shift)).status).toBe(403);
    expect((await request(periodPath,writer.token,'PATCH',shift)).status).toBe(200);

    const secondPage=await page({limit:'200',cursor:firstPage.at(-1)!.id});
    expect([...firstPage,...secondPage].map(row=>row.id)).toEqual(Array.from({length:201},(_,index)=>reservationId(index+1)));
    const targetRow=firstPage.at(-1);
    expect(targetRow).toMatchObject({id:target,project_id:materialProject,item_id:item,location_id:location,
      status:'firm',quantity:3,bookable_quantity:3,checked_out:0,starts_at:'2089-07-12T03:21:00.123Z',
      starts_at_submillisecond:456,ends_at_submillisecond:789});

    const earlier=await db.unsafe(`SELECT count(*)::integer AS total FROM reservations
      WHERE starts_at < $1::timestamptz + interval '201 minutes 123455 microseconds'`,[fixtureStart]);
    const legacy=await page({limit:'4',offset:String(earlier[0].total)});
    expect(legacy.map(row=>row.id)).toEqual([198,199,201,200].map(reservationId));
    expect(legacy.map(row=>row.starts_at_submillisecond)).toEqual([455,455,456,456]);
    expect(legacy.at(-1)).toEqual(targetRow!);

    const consumption={action:'consume',reservation_id:target,quantity:1};
    expect((await request('/movements',reader.token,'POST',consumption)).status).toBe(403);
    expect((await request('/movements',writer.token,'POST',consumption)).status).toBe(201);
    const [remaining]=await page({limit:'1',cursor:reservationId(199),offset:'0'});
    expect(remaining).toEqual({...targetRow!,bookable_quantity:2});
    const stock=await request('/stock');
    expect(stock.status).toBe(200);
    expect(await stock.json()).toContainEqual(expect.objectContaining({item_id:item,location_id:location,physical:4}));

    const refreshed=await page({limit:'1',cursor:reservationId(0)});
    expect(refreshed[0]).toMatchObject({id:reservationId(1),starts_at:'2089-07-13T10:00:00.765Z',starts_at_submillisecond:432});
    await db.unsafe('DELETE FROM reservations WHERE id=$1',[reservationId(2)]);
    const fullPage=await page({limit:'200',cursor:reservationId(0)});
    expect(fullPage).toHaveLength(200);
    expect(await page({limit:'200',cursor:fullPage.at(-1)!.id})).toEqual([]);

    for(const query of ['cursor=unbekannt','cursor=start&offset=1']){
      expect((await request('/reservations?'+query)).status).toBe(400);
    }
  } finally {
    await db.unsafe('DELETE FROM movements WHERE item_id=$1',[item]);
    await db.unsafe('DELETE FROM reservations WHERE project_id IN ($1,$2)',[staffProject,materialProject]);
    await db.unsafe('DELETE FROM projects WHERE id IN ($1,$2)',[staffProject,materialProject]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact]);
    await db.unsafe('DELETE FROM items WHERE id=$1',[item]);
    await db.unsafe('DELETE FROM locations WHERE id=$1',[location]);
    await db.unsafe('DELETE FROM api_tokens WHERE id IN ($1,$2)',[reader.id,writer.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[account.id]);
  }
});
