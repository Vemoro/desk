import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { planningResponse,reservationPeriodResponse } from '../src/server/contracts';
import { db,first } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1';
async function emptyPlanningWeek() {
  // The other database tests may already have scheduled bookings in this fixture period.
  const row=required(await first<{day:string}>(db, `
    SELECT to_char(week.day,'YYYY-MM-DD') AS day
    FROM generate_series(timestamp '2088-07-12',timestamp '2100-07-12',interval '7 days') AS week(day)
    WHERE NOT EXISTS (
      SELECT 1 FROM reservations r
      WHERE r.status IN ('tentative','firm')
        AND r.starts_at<((week.day+interval '7 days') AT TIME ZONE 'UTC')
        AND r.ends_at>(week.day AT TIME ZONE 'UTC')
    )
    ORDER BY week.day LIMIT 1
  `),'Für die Wochenplanprüfung ist kein freies Testfenster verfügbar.');
  const midnight=Date.parse(`${row.day}T00:00:00Z`);
  return (dayOffset:number,time:string)=>
    new Date(midnight+dayOffset*86_400_000).toISOString().slice(0,10)+'T'+time;
}
const bookingId=(index:number)=>`ffffffff-ffff-4fff-bfff-${String(index).padStart(12,'0')}`;

test('Wochenplanung setzt nach einer Terminverschiebung am letzten Bezeichner fort',async()=>{
  const timestamp=await emptyPlanningWeek();
  const interval={from:timestamp(0,'02:00:00+02:00'),to:timestamp(7,'02:00:00+02:00')};
  const account=required(await createAccount({role:'admin',name:'Muster Disposition',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
  const reader=await createToken(account,{label:'Woche lesen',scope:'read'});
  const writer=await createToken(account,{label:'Termin verschieben',scope:'write'});
  const contact=crypto.randomUUID();
  const project=crypto.randomUUID();
  const other=crypto.randomUUID();
  const item=crypto.randomUUID();
  const location=crypto.randomUUID();
  const list=(params:Record<string,string>)=>endpoint+'/planning/reservations?'+new URLSearchParams({...interval,...params});
  const periodPath=endpoint+'/reservations/'+bookingId(1)+'/period';

  async function page(params:Record<string,string>) {
    const response=await handle(new Request(list(params),{headers:{Authorization:`Bearer ${reader.token}`}}));
    expect(response.status).toBe(200);
    return planningResponse.parse(await response.json());
  }

  async function shift(starts_at:string,ends_at:string) {
    const current=await handle(new Request(periodPath,{headers:{Authorization:`Bearer ${reader.token}`}}));
    expect(current.status).toBe(200);
    const {revision}=reservationPeriodResponse.parse(await current.json());
    const body=JSON.stringify({revision,starts_at,ends_at});
    const patch=(token:string)=>handle(new Request(periodPath,{
      method:'PATCH',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body,
    }));
    expect((await patch(reader.token)).status).toBe(403);
    const moved=await patch(writer.token);
    expect(moved.status).toBe(200);
    expect(reservationPeriodResponse.parse(await moved.json()).revision).not.toBe(revision);
  }

  try {
    expect((await handle(new Request(list({cursor:'start'})))).status).toBe(401);
    expect(await page({cursor:'start'})).toEqual([]);
    await db.unsafe('INSERT INTO contacts(id,name) VALUES($1,$2)',[contact,'Muster Auftragsservice']);
    await db.unsafe('INSERT INTO projects(id,name,contact_id) VALUES($1,$2,$3),($4,$5,$3)',
      [project,'Büroinstallation',contact,other,'Veranstaltungsbetreuung']);
    await db.unsafe('INSERT INTO items(id,name,code,kind,inventory_number) VALUES($1,$2,$3,$4,$5)',
      [item,'Mustergerät',item,'equipment','M-001']);
    await db.unsafe('INSERT INTO locations(id,name) VALUES($1,$2)',[location,'Musterlager '+location]);
    await db.unsafe(`INSERT INTO reservations(id,project_id,user_id,item_id,location_id,quantity,starts_at,ends_at,status)
      SELECT ('ffffffff-ffff-4fff-bfff-' || lpad(n::text,12,'0'))::uuid,
        CASE WHEN n%2=1 THEN $1::uuid ELSE $2::uuid END,
        CASE WHEN n%2=1 THEN $3::uuid END,CASE WHEN n%2=0 THEN $4::uuid END,CASE WHEN n%2=0 THEN $5::uuid END,1,
        CASE n WHEN 1 THEN $6::timestamptz-interval '100 microseconds'
          WHEN 202 THEN $7::timestamptz WHEN 203 THEN $6::timestamptz-interval '1 hour'
          ELSE $6::timestamptz+(CASE WHEN n=3 THEN 2 ELSE n END)*interval '1 minute'+interval '123456 microseconds' END,
        CASE n WHEN 1 THEN $6::timestamptz+interval '100 microseconds'
          WHEN 202 THEN $7::timestamptz+interval '1 hour' WHEN 203 THEN $6::timestamptz
          ELSE $6::timestamptz+n*interval '1 minute'+interval '1 hour' END,
        CASE WHEN n=204 THEN 'released' WHEN n=2 THEN 'firm' ELSE 'tentative' END
      FROM generate_series(1,204) AS n`,[project,other,account.id,item,location,interval.from,interval.to]);

    const expected=Array.from({length:201},(_,index)=>bookingId(index+1));
    const firstPage=await page({limit:'200',cursor:'start'});
    expect(firstPage).toHaveLength(200);
    expect(firstPage.slice(0,2)).toMatchObject([
      {id:bookingId(1),project_id:project,resource_id:account.id,resource_kind:'person',
        starts_at:timestamp(-1,'23:59:59.999900Z'),ends_at:timestamp(0,'00:00:00.000100Z')},
      {id:bookingId(2),project_id:other,resource_id:item,resource_kind:'item',location_id:location,
        inventory_number:'M-001',starts_at:timestamp(0,'00:02:00.123456Z'),status:'firm'},
    ]);

    const delayedStart=timestamp(5,'10:00:00.765432Z');
    await shift(delayedStart,timestamp(5,'11:00:00Z'));
    const secondPage=await page({limit:'200',cursor:firstPage.at(-1)!.id});
    expect(secondPage.map(row=>row.id)).toEqual([bookingId(201)]);
    expect([...firstPage,...secondPage].map(row=>row.id)).toEqual(expected);
    expect(await page({limit:'200',cursor:bookingId(201)})).toEqual([]);

    const offsetFirst=await page({limit:'3',offset:'0'});
    expect(offsetFirst.map(row=>row.id)).toEqual(expected.slice(1,4));
    expect(await page({limit:'2',offset:'1'})).toEqual(offsetFirst.slice(1));
    const offsetTail=await page({limit:'2',offset:'199'});
    expect(offsetTail.map(row=>row.id)).toEqual([bookingId(201),bookingId(1)]);
    const refreshed=await page({limit:'1',cursor:'start',offset:'0'});
    expect(refreshed).toEqual(offsetTail.slice(1));
    expect(refreshed[0].starts_at).toBe(delayedStart);

    await shift(timestamp(7,'00:00:00Z'),timestamp(7,'01:00:00Z'));
    const fullPage=await page({limit:'200',cursor:'start'});
    expect(fullPage.map(row=>row.id)).toEqual(expected.slice(1));
    expect(await page({limit:'200',cursor:fullPage.at(-1)!.id})).toEqual([]);
    const invalidQueries:Record<string,string>[]=[{cursor:'unbekannt'},{cursor:'start',offset:'1'}];
    for(const query of invalidQueries){
      const response=await handle(new Request(list(query),{headers:{Authorization:`Bearer ${reader.token}`}}));
      expect(response.status).toBe(400);
    }
  } finally {
    await db.unsafe('DELETE FROM reservations WHERE project_id IN ($1,$2)',[project,other]);
    await db.unsafe('DELETE FROM projects WHERE id IN ($1,$2)',[project,other]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact]);
    await db.unsafe('DELETE FROM items WHERE id=$1',[item]);
    await db.unsafe('DELETE FROM locations WHERE id=$1',[location]);
    await db.unsafe('DELETE FROM api_tokens WHERE id IN ($1,$2)',[reader.id,writer.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[account.id]);
  }
});
