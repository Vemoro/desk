import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { project,signIn } from './session';

const path='/api/v1/reservations';
const pageSize=200;
const day='2098-06-01';
const targetStart=day+'T10:00:00.100002Z';
const movedStart=day+'T18:00:00.000000Z';
type Reservation={id:string;starts_at:string};

async function seedReservations(mode:'move'|'sort') {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const [contactId,projectId,otherId,materialId,deviceId,locationId]=Array.from({length:6},()=>crypto.randomUUID());
  const tag=projectId.slice(0,8);
  const projectName='Musterinstallation '+tag;
  const materialName='Muster-Verbrauchsmaterial '+tag;
  const deviceName='Mustergerät '+tag;
  const id=(index:number)=>'00000000-'+projectId.slice(9,24)+String(index).padStart(12,'0');
  const targetId=id(1);
  const moveId=id(6);
  const ids=[targetId];
  await client.connect();
  try {
    await client.query('begin');
    const {rows:[counts]}=await client.query<{before:number;during:number;total:number}>(`
      select count(*) filter(where starts_at < $1)::int as before,
        count(*) filter(where starts_at >= $1::date - interval '1 day'
          and starts_at < $1::date + interval '1 day')::int as during,
        count(*)::int as total
      from reservations`,[targetStart]);
    if(counts.during) throw new Error('Das Zeitfenster für den Browserfall ist belegt.');
    const beforeBoundary=pageSize-counts.before%pageSize;
    const {rows:people}=await client.query<{id:string;email:string;name:string}>(
      'select id,email,name from users where email in ($1,$2) order by email',['mira@example.test','noah@example.test']);
    const [mira,noah]=people;
    expect(people).toHaveLength(2);
    await client.query('insert into contacts(id,name) values($1,$2)',[contactId,'Musterkontakt '+tag]);
    await client.query('insert into projects(id,name,contact_id) values($1,$2,$3),($4,$5,$3)',
      [projectId,projectName,contactId,otherId,'Anderes Musterprojekt '+tag]);
    await client.query("insert into items(id,name,code,kind) values($1,$2,$3,'consumable'),($4,$5,$6,'equipment')",
      [materialId,materialName,tag+'-M',deviceId,deviceName,tag+'-G']);
    await client.query('insert into locations(id,name) values($1,$2)',[locationId,'Musterlager '+tag]);
    await client.query("insert into movements(item_id,location_id,actor_id,action,quantity) values($1,$2,$3,'receive',5)",
      [materialId,locationId,mira.id]);
    await client.query(`insert into reservations(id,project_id,item_id,location_id,quantity,starts_at,ends_at,status)
      values($1,$2,$3,$4,3,$5,$5::timestamptz + interval '1 hour','firm')`,[targetId,projectId,materialId,locationId,targetStart]);
    if(mode==='sort') {
      await client.query(`insert into reservations(id,project_id,user_id,item_id,location_id,quantity,starts_at,ends_at)
        values($1,$5,null,$6,$7,1,$8,$10),($2,$5,$11,null,null,1,$8,$10),
          ($3,$5,$12,null,null,1,$8,$10),($4,$5,null,$6,$7,1,$9,$10)`,
      [id(2),id(3),id(4),id(5),projectId,deviceId,locationId,targetStart,day+'T10:00:00.100001Z',day+'T11:00:00Z',noah.id,mira.id]);
    }
    // On the legacy order the target starts on the next page. Moving a row
    // from the fetched page forward makes the next OFFSET skip the target.
    const count=mode==='move'?pageSize:2*pageSize-counts.total%pageSize-5;
    const personnel=Array.from({length:count},(_,index)=>{
      const starts_at=index<beforeBoundary?day+'T08:00:00Z':day+'T12:00:00Z';
      return {id:id(index+6),starts_at};
    });
    ids.push(...personnel.map(row=>row.id));
    await client.query(`insert into reservations(id,project_id,user_id,quantity,starts_at,ends_at)
      select id,$1,$2,1,starts_at,starts_at+interval '1 hour'
      from jsonb_to_recordset($3::jsonb) as row(id uuid,starts_at timestamptz)`,[otherId,noah.id,JSON.stringify(personnel)]);
    await client.query('commit');
    return {projectId,projectName,materialName,moveId,targetId,ids,order:[deviceName,noah.name,mira.name,materialName,deviceName],
      async cleanup(){
        try {
          await client.query("delete from stock_write_requests where request_data->>'reservation_id'=$1",[targetId]);
          await client.query('delete from movements where item_id=$1',[materialId]);
          await client.query('delete from reservations where project_id=any($1::uuid[])',[[projectId,otherId]]);
          await client.query('delete from projects where id=any($1::uuid[])',[[projectId,otherId]]);
          await client.query('delete from contacts where id=$1',[contactId]);
          await client.query('delete from items where id=any($1::uuid[])',[[materialId,deviceId]]);
          await client.query('delete from locations where id=$1',[locationId]);
        } finally { await client.end(); }
      },
    };
  } catch(error) {
    await client.end();
    throw error;
  }
}

function isReservationPage(url:URL) {
  return url.pathname===path && url.searchParams.has('limit');
}

function isFirstPage(route:Route) {
  const params=new URL(route.request().url()).searchParams;
  return params.get('cursor')==='start' || (!params.has('cursor') && params.get('offset')==='0');
}

function panel(page:Page,name:string) {
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name,exact:true})});
}

test('Geänderter Zeitraum zwischen Reservierungsseiten erhält Projektbestand und Verbrauchsbuchung',async({page,request,baseURL},info)=>{
  const data=await seedReservations('move');
  try {
    const origin=new URL(baseURL!).origin;
    const login=await request.post('/api/v1/login',{
      headers:{Origin:origin},data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
    });
    expect(login.status(),await login.text()).toBe(200);
    const periodPath=path+'/'+data.moveId+'/period';
    const period=await request.get(periodPath);
    expect(period.ok(),await period.text()).toBe(true);
    const {revision}=await period.json();
    const pages:Reservation[][]=[];
    let moved=false;
    await page.route(isReservationPage,async route=>{
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      const rows=await response.json() as Reservation[];
      pages.push(rows);
      if(!moved && rows.some(row=>row.id===data.moveId)) {
        expect(rows).toHaveLength(pageSize);
        const change=await request.patch(periodPath,{
          headers:{Origin:origin},data:{revision,starts_at:movedStart,ends_at:day+'T19:00:00.000000Z'},
        });
        expect(change.ok(),await change.text()).toBe(true);
        expect(await change.json()).toMatchObject({starts_at:movedStart});
        moved=true;
      }
      await route.fulfill({response});
    });
    await signIn(page);
    await page.unroute(isReservationPage);
    expect(moved).toBe(true);
    expect(pages.length).toBeGreaterThan(1);
    const ids=new Set(data.ids);
    const received=pages.flat().map(row=>row.id).filter(id=>ids.has(id));
    await info.attach('Reservierungsseiten',{body:JSON.stringify({counts:pages.map(rows=>rows.length),
      missing:data.ids.filter(id=>!received.includes(id)),duplicate:received.filter((id,index)=>received.indexOf(id)!==index)}),
    contentType:'application/json'});
    expect.soft(received.toSorted(),'Alle erstellten Reservierungen kommen genau einmal an').toEqual([...ids].sort());

    await project(page,data.projectName);
    await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
    const planning=panel(page,'Ressourcenplanung');
    await planning.getByRole('searchbox',{name:'Ressourcen suchen'}).fill(data.materialName);
    await planning.getByLabel('Ressourcentyp').selectOption('item');
    await planning.getByLabel('Status filtern').selectOption('firm');
    await planning.getByLabel('Am Datum').fill(day);
    const row=planning.getByRole('row').filter({hasText:data.materialName});
    await expect.soft(row.getByRole('cell').nth(2)).toHaveText('3',{timeout:1500});

    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true}).click();
    const stock=panel(page,'Bestand je Lagerort');
    const stockRow=stock.getByRole('row').filter({hasText:data.materialName});
    await expect(stockRow.getByRole('cell').nth(2)).toHaveText('5');
    await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
    await page.getByRole('combobox',{name:'Bewegungsart',exact:true}).selectOption('consume');
    const booking=page.getByLabel('Projektreservierung',{exact:true});
    await expect(booking.locator('option[value="'+data.targetId+'"]')).toHaveCount(1,{timeout:1500});
    await booking.selectOption(data.targetId);
    const quantity=page.getByRole('spinbutton',{name:'Menge',exact:true});
    await expect(quantity).toHaveAccessibleDescription('Noch 3 buchbar');
    await quantity.fill('1');
    const saved=page.waitForResponse(response=>response.request().method()==='POST'
      && new URL(response.url()).pathname==='/api/v1/movements');
    await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
    const response=await saved;
    expect(response.status(),await response.text()).toBe(201);
    expect(await response.json()).toMatchObject({reservation_id:data.targetId,action:'consume',quantity:1});
    await expect(stockRow.getByRole('cell').nth(2)).toHaveText('4');
    await expect(quantity).toHaveAccessibleDescription('Noch 2 buchbar');
  } finally { await data.cleanup(); }
});

test('Fehler auf einer Reservierungsfolgeseite bleibt sichtbar und erneutes Laden erhält die Ressourcenreihenfolge',async({page})=>{
  const data=await seedReservations('sort');
  try {
    await signIn(page);
    await page.goto('/#projects/'+data.projectId+'/planning');
    const planning=panel(page,'Ressourcenplanung');
    const resources=planning.locator('tbody tr td:first-child');
    await expect(resources).toContainText(data.order);
    await page.route(isReservationPage,route=>isFirstPage(route)
      ? route.continue()
      : route.fulfill({status:503,json:{error:'Musterfehler auf Reservierungsfolgeseite'}}));
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText('Desk-Daten konnten nicht geladen werden.');
    await expect(planning).toBeHidden();
    await page.unroute(isReservationPage);
    const pages:Reservation[][]=[];
    await page.route(isReservationPage,async route=>{
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      pages.push(await response.json() as Reservation[]);
      await route.fulfill({response});
    });
    await page.reload();
    await expect(resources).toContainText(data.order);
    await expect(resources).toHaveCount(data.order.length);
    expect(pages.map(rows=>rows.length)).toEqual([...Array(pages.length-1).fill(pageSize),0]);
    expect(pages.length).toBeGreaterThan(2);
  } finally { await data.cleanup(); }
});
