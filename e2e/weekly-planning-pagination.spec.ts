import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { holdRoute,settleResponse,signIn } from './session';

const week='2099-05-18';
const followingWeek='2099-05-25';
const apiPath='/api/v1/planning/reservations';
const weekStart='2099-05-17T22:00:00.000Z';
const pageSize=200;
const morning=Date.parse(week+'T08:00:00Z');
const errorMessage='Musterfehler auf der Folgeseite.';
type Booking = {id:string;starts_at:string};

async function seedPlanning(count:number) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contactId=crypto.randomUUID();
  const itemId=crypto.randomUUID();
  const locationId=crypto.randomUUID();
  const projectIds=Array.from({length:5},()=>crypto.randomUUID());
  const marker='Musterwoche '+contactId.slice(0,8);
  const names=['Planung','Gleichstand Früh','Gleichstand C','Gleichstand B','Suchziel'].map(name=>marker+' '+name);
  const device=marker+' Gerät';
  const bookings=Array.from({length:count},(_,index)=>{
    const projectIndex=index>=1 && index<=3 ? index : index===count-1 ? 4 : 0;
    const tiedStart=index>=1 && index<=3;
    return {
      id:contactId.slice(0,24)+String(count-index).padStart(12,'0'),
      project_id:projectIds[projectIndex],
      item:index%2===1 || tiedStart || projectIndex===4,
      starts_at:tiedStart ? week+`T08:04:00.${index===1?'100001':'100002'}Z`
        : new Date(morning+index*60_000).toISOString(),
      ends_at:new Date(morning+(index+20)*60_000).toISOString(),
    };
  });
  await client.connect();
  try {
    await client.query('begin');
    await client.query('insert into contacts (id,name) values ($1,$2)',[contactId,marker]);
    await client.query('insert into projects(id,name,contact_id) select id,name,$3 from unnest($1::uuid[],$2::text[]) as p(id,name)',
      [projectIds,names,contactId]);
    await client.query("insert into items(id,name,code,kind) values ($1,$2,$3,'equipment')",[itemId,device,marker]);
    await client.query('insert into locations(id,name) values ($1,$2)',[locationId,marker+' Lager']);
    await client.query(`
      insert into reservations(id,project_id,user_id,item_id,location_id,quantity,starts_at,ends_at)
      select r.id,r.project_id,case when not r.item then u.id end,
        case when r.item then $2::uuid end,case when r.item then $3::uuid end,1,r.starts_at,r.ends_at
      from jsonb_to_recordset($1::jsonb) as r(id uuid,project_id uuid,item boolean,starts_at timestamptz,ends_at timestamptz)
      cross join users u where u.email='noah@example.test'
    `,[JSON.stringify(bookings),itemId,locationId]);
    await client.query('commit');
  } catch(error) {
    await client.end();
    throw error;
  }
  return {
    bookings,names,device,
    async cleanup() {
      try {
        await client.query('delete from reservations where project_id=any($1::uuid[])',[projectIds]);
        await client.query('delete from projects where id=any($1::uuid[])',[projectIds]);
        await client.query('delete from contacts where id=$1',[contactId]);
        await client.query('delete from items where id=$1',[itemId]);
        await client.query('delete from locations where id=$1',[locationId]);
      } finally { await client.end(); }
    },
  };
}

function isWeekPage(url:URL) {
  return url.pathname===apiPath && url.searchParams.get('from')===weekStart;
}

function isFirstPage(url:URL) {
  const params=url.searchParams;
  return params.get('cursor')==='start' || (!params.has('cursor') && params.get('offset')==='0');
}

function selectedDate(page:Page) {
  return page.getByLabel('Datum der Woche');
}

async function openWeek(page:Page) {
  await page.getByRole('button',{name:'Wochenplanung',exact:true}).click();
  await selectedDate(page).fill(week);
}

test('Terminverschiebung zwischen zwei Seiten lässt die anderen Wochenbuchungen sichtbar',async({page,request,baseURL},info)=>{
  const data=await seedPlanning(pageSize+1);
  try {
    const headers={Origin:new URL(baseURL!).origin};
    const login=await request.post('/api/v1/login',{
      headers,data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
    });
    expect(login.status(),await login.text()).toBe(200);
    const path='/api/v1/reservations/'+data.bookings[0].id+'/period';
    const previous=await request.get(path);
    expect(previous.status(),await previous.text()).toBe(200);
    const {revision}=await previous.json();
    const moved={starts_at:'2099-05-20T08:00:00.000000Z',ends_at:'2099-05-20T08:20:00.000000Z'};
    const responses:Booking[][]=[];
    await page.route(isWeekPage,async route=>{
      const response=await route.fetch();
      expect(response.status(),await response.text()).toBe(200);
      responses.push(await response.json() as Booking[]);
      if(isFirstPage(new URL(route.request().url()))) {
        const change=await request.patch(path,{headers,data:{...moved,revision}});
        expect(change.status(),await change.text()).toBe(200);
        expect(await change.json()).toMatchObject(moved);
      }
      await route.fulfill({response});
    });
    await signIn(page);
    await openWeek(page);
    const bookingCards=page.locator('.week-booking');
    const target=page.getByRole('button',{name:data.names[4],exact:true});
    await expect(bookingCards.first()).toBeVisible();
    await page.unroute(isWeekPage);
    expect(responses.map(bookings=>bookings.length)).toEqual([pageSize,1]);
    const received=responses.flat().map(booking=>booking.id);
    await info.attach('Wochenplanung',{body:JSON.stringify({rows:received.length,unique:new Set(received).size,
      targetVisible:await target.isVisible()}),contentType:'application/json'});
    expect.soft(received.toSorted(),'Alle Wochenbuchungen kommen genau einmal an').toEqual(data.bookings.map(booking=>booking.id).sort());
    await expect.soft(target).toHaveCount(1,{timeout:1000});
    await expect.soft(bookingCards.filter({has:page.getByRole('button',{name:/Gleichstand/})}).getByRole('button'))
      .toHaveText([data.names[1],data.names[3],data.names[2]],{timeout:1000});

    await page.getByRole('searchbox',{name:'Buchungen suchen'}).fill(data.names[4]);
    await expect(bookingCards).toHaveCount(1);
    await expect(target).toBeVisible();
    await expect(bookingCards.first()).toContainText('13:20–13:40');
    await expect(page.getByRole('heading',{name:data.device,exact:true})).toBeVisible();

    await page.getByRole('button',{name:'Suche zurücksetzen',exact:true}).click();
    await page.getByRole('button',{name:'Nächste Woche',exact:true}).click();
    await page.getByRole('button',{name:'Vorige Woche',exact:true}).click();
    const shiftedBooking=page.locator('.week-day').filter({has:page.locator('time[datetime="2099-05-20"]')})
      .locator('.week-booking').filter({has:page.getByRole('button',{name:data.names[0],exact:true})})
      .filter({hasText:'10:00–10:20'});
    await expect(shiftedBooking).toHaveCount(1);
  } finally { await data.cleanup(); }
});

test('Folgeseitenfehler und verspätete Wochenantwort setzen keinen unvollständigen Stand',async({page})=>{
  const data=await seedPlanning(pageSize);
  const bookings=page.locator('.week-booking');
  const delayed=holdRoute();
  let pending:Route|undefined;
  try {
    await signIn(page);
    await page.route(isWeekPage,route=>isFirstPage(new URL(route.request().url()))
      ? route.continue()
      : route.fulfill({status:503,json:{error:errorMessage}}));
    await openWeek(page);
    await expect(page.getByRole('alert')).toHaveText(errorMessage);
    await expect(bookings).toHaveCount(0);
    await page.unroute(isWeekPage);

    const emptyPage=page.waitForResponse(response=>{
      const url=new URL(response.url());
      return isWeekPage(url) && !isFirstPage(url);
    });
    await page.getByRole('button',{name:'Erneut laden',exact:true}).click();
    expect(await (await emptyPage).json()).toEqual([]);
    await expect(bookings).toHaveCount(pageSize);

    const next=page.getByRole('button',{name:'Nächste Woche',exact:true});
    const previous=page.getByRole('button',{name:'Vorige Woche',exact:true});
    const empty=page.getByRole('status').filter({hasText:'Keine Reservierungen in dieser Woche.'});
    await next.click();
    await expect(empty).toBeVisible();
    await page.route(isWeekPage,route=>{
      if(isFirstPage(new URL(route.request().url()))) return route.continue();
      pending=route;
      delayed.resolve(route);
    });
    await previous.click();
    const continuation=await delayed.request;
    const oldResponse=await continuation.fetch();
    expect(await oldResponse.json()).toEqual([]);
    await next.click();
    await expect(selectedDate(page)).toHaveValue(followingWeek);
    await expect(empty).toBeVisible();
    await settleResponse(page,continuation,[]);
    pending=undefined;
    await expect(empty).toBeVisible();
    await expect(bookings).toHaveCount(0);
  } finally {
    await pending?.abort().catch(()=>{});
    await data.cleanup();
  }
});
