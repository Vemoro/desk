import { expect,test,type Page } from '@playwright/test';
import { holdRoute,projectByName,settleResponse,signIn } from './session';

const office='Büroinstallation Westflügel';
const week='2028-05-15';
const bookingsRoute='**/api/v1/planning/reservations?*';
const reservationsRoute='**/api/v1/reservations?*';
const selected= (page:Page)=>page.locator('[data-linked-reservation]');
const search=(page:Page)=>page.getByRole('searchbox',{name:'Buchungen suchen'});
const timeLink=(page:Page,time:string)=>page.getByRole('link',{name:new RegExp(`^${time} · Reservierung`)});
const reservationHash=(project:string,booking:string)=>`#projects/${project}/planning/${booking}`;

async function book(page:Page,project:string,start:string,end:string,warehouse='Hauptlager') {
  const headers={Origin:new URL(page.url()).origin};
  const items=await (await page.request.get('/api/v1/items')).json();
  const locations=await (await page.request.get('/api/v1/locations')).json();
  const response=await page.request.post('/api/v1/reservations',{headers,data:{
    project_id:project,item_id:items.find((row:{code:string})=>row.code==='GER-02').id,
    location_id:locations.find((row:{name:string})=>row.name===warehouse).id,
    starts_at:`${start}:00+02:00`,ends_at:`${end}:00+02:00`,quantity:1,
  }});
  expect(response.status(),await response.text()).toBe(201);
  return await response.json() as {id:string;location_id:string};
}

async function openWeek(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  await page.getByRole('button',{name:'Wochenplanung',exact:true}).click();
  await page.getByLabel('Datum der Woche').fill(week);
  await search(page).fill('Montagekoffer');
}

function catchWrite(page:Page) {
  const writes:string[]=[];
  page.on('request',request=>{
    if(request.method()!=='GET' && /\/api\/v1\/reservations(?:\/|$)/.test(new URL(request.url()).pathname)) writes.push(request.method());
  });
  return writes;
}

for(const mobile of [false,true]) {
  test.describe(mobile?'Smartphone':'Desktop',()=>{
    if(mobile) test.use({hasTouch:true,viewport:{width:375,height:812}});
    test('Buchungslink führt zur passenden Zeile und zurück',async({page})=>{
      await signIn(page);
      const project=await projectByName(page,office);
      const day=mobile?'2028-05-18':'2028-05-15';
      const nextDay=mobile?'2028-05-19':'2028-05-16';
      const single=await book(page,project.id,`${day}T08:30`,`${day}T09:30`);
      const overnight=await book(page,project.id,`${day}T21:15`,`${nextDay}T01:15`);
      const writes=catchWrite(page);
      await openWeek(page,mobile);

      const ownFirst=page.locator(`a[href="${reservationHash(project.id,single.id)}"]`).and(timeLink(page,'08:30–09:30'));
      const evening=page.locator(`a[href="${reservationHash(project.id,overnight.id)}"]`).and(timeLink(page,'21:15–24:00'));
      const morning=page.locator(`a[href="${reservationHash(project.id,overnight.id)}"]`).and(timeLink(page,'00:00–01:15'));
      await expect(evening).toBeVisible();
      await expect(morning).toBeVisible();
      if(mobile) {
        const target=await ownFirst.boundingBox();
        expect(target?.height).toBeGreaterThanOrEqual(44);
        expect(target?.width).toBeGreaterThanOrEqual(44);
        await ownFirst.tap();
      } else await ownFirst.press('Enter');
      await expect(page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true})).toHaveAttribute('aria-current','page');
      await expect(selected(page)).toBeFocused();
      await expect(selected(page)).toBeInViewport();
      await expect(selected(page)).toContainText('08:30');

      await page.goBack();
      await expect(ownFirst).toBeFocused();
      await expect(search(page)).toHaveValue('Montagekoffer');
      await expect(page.getByLabel('Datum der Woche')).toHaveValue(week);
      await morning.click();
      await expect(selected(page)).toBeFocused();
      await expect(selected(page)).toContainText('21:15');
      await selected(page).locator('xpath=ancestor::tr').getByRole('button',{name:'Zeitraum ändern'}).click();
      await expect(page.getByRole('dialog',{name:'Zeitraum ändern'})).toBeVisible();
      await page.goBack();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await expect(evening).toBeFocused();
      await evening.locator('..').getByRole('button',{name:office,exact:true}).click();
      await expect(page.getByRole('link',{name:'Überblick',exact:true})).toHaveAttribute('aria-current','page');
      await page.evaluate(hash=>{location.hash=hash;},reservationHash(project.id,overnight.id));
      await expect(selected(page)).toBeFocused();
      await page.reload();
      await expect(selected(page)).toBeFocused();
      await expect(selected(page)).toContainText('21:15');
      expect(writes).toEqual([]);
    });
  });
}

test('Buchungslink lädt Projekt und Buchung aus einer zweiten Sitzung und hebt nur blockierende Filter auf',async({page,browser})=>{
  await signIn(page);
  const external=await browser.newContext();
  try {
    const other=await external.newPage();
    await signIn(other);
    const contact=await (await other.request.get('/api/v1/contacts')).json();
    const response=await other.request.post('/api/v1/projects',{headers:{Origin:new URL(other.url()).origin},
      data:{name:'Musterprojekt aus zweiter Sitzung',contact_id:contact[0].id}});
    expect(response.status(),await response.text()).toBe(201);
    const project=await response.json();
    const first=await book(other,project.id,'2028-05-17T10:30','2028-05-17T11:30');
    const second=await book(other,project.id,'2028-05-17T13:30','2028-05-17T14:30');
    const line=await other.request.post('/api/v1/lines',{headers:{Origin:new URL(other.url()).origin},
      data:{project_id:project.id,kind:'sell',name:'Montagepauschale',quantity:1,unit_cents:5000}});
    expect(line.status(),await line.text()).toBe(201);

    await openWeek(page);
    await timeLink(page,'10:30–11:30').click();
    await expect(page.getByRole('heading',{name:project.name,exact:true})).toBeVisible();
    await expect(selected(page)).toBeFocused();
    await expect(selected(page)).toContainText('10:30');
    await selected(page).locator('xpath=ancestor::tr').getByRole('button',{name:'Zeitraum ändern'}).click();
    await expect(page.getByRole('dialog',{name:'Zeitraum ändern'})).toBeVisible();
    const changeHash=async(id:string)=>page.evaluate(hash=>{location.hash=hash;},reservationHash(project.id,id));
    await changeHash(second.id);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(selected(page)).toBeFocused();
    await expect(selected(page)).toContainText('13:30');

    await page.getByText('Position bearbeiten',{exact:true}).click();
    await page.getByRole('button',{name:'Position entfernen',exact:true}).click();
    await expect(page.getByRole('dialog',{name:'Kalkulationsposition entfernen'})).toBeVisible();
    await changeHash(first.id);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(selected(page)).toBeFocused();
    await expect(page.getByText('Montagepauschale',{exact:true})).toBeVisible();
    await page.getByRole('button',{name:'Angebotspositionen exportieren'}).click();
    await expect(page.getByRole('dialog',{name:'Angebotspositionen'})).toBeVisible();
    await changeHash(second.id);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(selected(page)).toBeFocused();

    const location=page.getByRole('combobox',{name:'Lagerort',exact:true});
    await location.selectOption(first.location_id);
    const status=page.getByLabel('Status filtern');
    await status.selectOption('released');
    await expect(selected(page)).toHaveCount(0);
    await changeHash(first.id);
    await expect(selected(page)).toBeFocused();
    await expect(status).toHaveValue('');
    await expect(location).toHaveValue(first.location_id);
    await status.focus();
    await status.selectOption('released');
    await expect(status).toBeFocused();
    await expect(selected(page)).toHaveCount(0);
    await status.selectOption('');
    await expect(status).toBeFocused();
  } finally { await external.close(); }
});

test('Buchungslink unterscheidet Fehler, abgelaufene Anmeldung und fehlende Ziele',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,office);
  let mode:'error'|'missing'|'expired'='error';
  await page.route(reservationsRoute,route=>mode==='missing' ? route.continue()
    : route.fulfill({status:mode==='expired'?401:503,json:{error:'Prüfantwort'}}));
  const booking='e5b055d5-3ebe-48c8-9d82-6d3d4c77e2c6';
  let showBooking=true;
  await page.route(bookingsRoute,route=>route.fulfill({json:showBooking?[{
    id:booking,project_id:project.id,project_name:office,resource_id:'case',resource_name:'Montagekoffer',
    resource_kind:'item',inventory_number:'MUSTER-031',location_id:'warehouse',location_name:'Hauptlager',
    starts_at:'2028-05-15T10:00:00.000000Z',ends_at:'2028-05-15T11:00:00.000000Z',quantity:1,status:'firm',
  }]:[]}));
  await openWeek(page);
  await timeLink(page,'12:00–13:00').click();
  await expect(page.getByRole('alert').filter({hasText:'Reservierung konnte nicht geladen werden.'})).toBeFocused();
  mode='missing';
  const retry=page.getByRole('button',{name:'Reservierung erneut laden'});
  await retry.click();
  await expect(page.getByText('Diese Reservierung ist in diesem Projekt nicht verfügbar.',{exact:true})).toBeFocused();

  showBooking=false;
  await page.goBack();
  await expect(search(page)).toBeFocused();
  await expect(search(page)).toHaveValue('Montagekoffer');

  mode='expired';
  const hash=reservationHash('7e38e623-5aa9-44ce-8a8b-e6b95c949da1',booking);
  await page.evaluate(value=>{location.hash=value;},hash);
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  expect(new URL(page.url()).hash).toBe(hash);
  mode='missing';
  await page.getByLabel('E-Mail').fill('mira@example.test');
  await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await expect(page.getByText('Dieses Projekt ist nicht verfügbar.',{exact:true})).toBeFocused();
  expect(new URL(page.url()).hash).toBe(hash);
});

test('Buchungslink nutzt den übernommenen Datenstand einer parallelen Buchung',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,office);
  const booking=await book(page,project.id,'2028-05-17T17:30','2028-05-17T18:30','Werkstatt');
  await page.evaluate(hash=>{location.hash=hash;},reservationHash(project.id,booking.id));
  await expect(selected(page)).toBeFocused();

  const write=holdRoute();
  const lookup=holdRoute();
  await page.route(`**/api/v1/reservations/${booking.id}`,route=>write.resolve(route),{times:1});
  let reads=0;
  await page.route(reservationsRoute,route=>++reads===1 ? lookup.resolve(route) : route.continue());
  await selected(page).locator('xpath=ancestor::tr').getByRole('button',{name:'Fest reservieren',exact:true}).click();
  const pendingWrite=await write.request;
  const missing='b5c5a2a3-c3f2-4ed7-a97d-d3f60e32d5c3';
  await page.evaluate(hash=>{location.hash=hash;},reservationHash(project.id,missing));
  const pendingLookup=await lookup.request;
  await expect(page.getByText('Reservierung wird geladen …',{exact:true})).toBeVisible();

  await pendingWrite.continue();
  await expect(page.getByText('Fest reserviert.',{exact:true})).toBeVisible();
  const result=page.getByText('Diese Reservierung ist in diesem Projekt nicht verfügbar.',{exact:true});
  await expect(result).toBeFocused();
  await settleResponse(page,pendingLookup,[]);
  await expect(result).toBeFocused();
  await expect(page.getByRole('button',{name:'Reservierung erneut laden'})).toHaveCount(0);
});

test('Buchungslink wartet nach erneuter Anmeldung desselben Kontos auf seinen Abruf',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,office);
  const missing='8da52744-4891-4fcb-8b2a-0d8caa60e16a';
  await page.evaluate(hash=>{location.hash=hash;},reservationHash(project.id,missing));
  const result=page.getByText('Diese Reservierung ist in diesem Projekt nicht verfügbar.',{exact:true});
  await expect(result).toBeFocused();
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();

  const lookup=holdRoute();
  let requests=0;
  await page.route(reservationsRoute,route=>++requests===1 ? route.continue() : lookup.resolve(route));
  await page.getByLabel('E-Mail').fill('mira@example.test');
  await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  const pending=await lookup.request;
  await expect(page.getByText('Reservierung wird geladen …',{exact:true})).toBeVisible();
  await expect(result).toHaveCount(0);
  await settleResponse(page,pending,[]);
  await expect(result).toBeFocused();
});
