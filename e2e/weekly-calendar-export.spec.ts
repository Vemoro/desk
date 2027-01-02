import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import type { PlanningBooking } from '../src/server/contracts';
import { holdRoute,settleResponse,signIn } from './session';

const routePattern='**/api/v1/planning/reservations?*';
const week='2028-10-23';
const weekFrom='2028-10-22T22:00:00.000Z';
const actionName='Eigene feste Einsätze als Kalenderdatei herunterladen';
const office='Büroinstallation Westflügel';

function id(number:number) {
  return 'f4ce545e-d070-4def-bf85-'+String(number).padStart(12,'0');
}

async function ownBooking(page:Page):Promise<PlanningBooking> {
  const account=await (await page.request.get('/api/v1/me')).json();
  return {
    id:id(1),project_id:id(999),project_name:office,resource_id:account.id,resource_name:'Mira Muster',
    resource_kind:'person',inventory_number:null,location_id:null,location_name:null,quantity:1,status:'firm',
    starts_at:'2028-10-22T21:45:00.000000Z',ends_at:'2028-10-23T07:15:00.000000Z',
  };
}

function action(page:Page) {
  return page.getByRole('button',{name:actionName,exact:true});
}

async function openWeek(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  const planning=page.getByRole('button',{name:'Wochenplanung',exact:true});
  if(mobile) await planning.tap();
  else await planning.press('Enter');
  await page.getByLabel('Datum der Woche').fill(week);
}

test('Der Kalender enthält nur eigene feste Treffer aus allen Seiten',async({page})=>{
  await signIn(page);
  const own=await ownBooking(page);
  const next=holdRoute();
  const fillers=Array.from({length:196},(_,i)=>({...own,id:id(100+i),resource_id:id(3),project_name:'Andere'}));
  await page.route(routePattern,route=>{
    const params=new URL(route.request().url()).searchParams;
    if(params.get('from')!==weekFrom) return route.fulfill({json:[]});
    if(params.get('cursor')!=='start') return next.resolve(route);
    return route.fulfill({json:[own,{...own,id:id(2),resource_id:id(3)}, {...own,id:id(4),resource_kind:'item'},
      {...own,id:id(5),status:'tentative'},...fillers]});
  });
  await openWeek(page);
  await page.getByRole('searchbox',{name:'Buchungen suchen'}).fill(office);
  await expect(action(page)).toBeDisabled();
  await settleResponse(page,await next.request,[
    {...own,id:id(10),starts_at:'2028-10-29T00:15:00Z',ends_at:'2028-10-29T01:15:00Z'},
    {...own,id:id(11),project_name:'Ein anderes Projekt'},
  ]);
  await expect(action(page)).toBeEnabled();
  const wait=page.waitForEvent('download');
  await action(page).press('Enter');
  const download=await wait;
  expect(download.suggestedFilename()).toBe('einsatzplanung-2028-10-23.ics');
  const content=await readFile((await download.path())!,'utf8');
  expect(content.match(/^UID:.*$/gm)).toEqual(['UID:'+id(1),'UID:'+id(10)]);
  expect(content).toContain('DTSTART:20281022T214500Z\r\nDTEND:20281023T071500Z');
  expect(content).toContain('DTSTART:20281029T001500Z\r\nDTEND:20281029T011500Z');
  expect(content).not.toContain('Mira Muster');
});

test('Beim Wochenwechsel wird ein noch vorbereiteter Download verworfen',async({page})=>{
  await signIn(page);
  const own=await ownBooking(page);
  await page.route(routePattern,route=>route.fulfill({
    json:new URL(route.request().url()).searchParams.get('from')===weekFrom?[own]:[],
  }));
  await openWeek(page);
  await expect(action(page)).toBeEnabled();
  const identity=holdRoute();
  await page.route('**/api/v1/me',identity.resolve);
  const downloads:string[]=[];
  page.on('download',download=>downloads.push(download.suggestedFilename()));
  await action(page).press('Enter');
  const held=await identity.request;
  await page.getByRole('button',{name:'Nächste Woche',exact:true}).click();
  await expect(action(page)).toBeDisabled();
  await settleResponse(page,held,{id:own.resource_id});
  expect(downloads).toEqual([]);
});

test('Eine ausgetauschte Anmeldung kann im alten Tab keinen Kalender herunterladen',async({page})=>{
  await signIn(page);
  const own=await ownBooking(page);
  await page.route(routePattern,route=>route.fulfill({json:[own]}));
  await openWeek(page);
  await expect(action(page)).toBeEnabled();
  await page.route('**/api/v1/me',route=>route.fulfill({json:{id:id(2)}}));
  const downloads:string[]=[];
  page.on('download',download=>downloads.push(download.suggestedFilename()));
  await action(page).press('Enter');
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  expect(downloads).toEqual([]);
});

test.describe('Kalenderexport mit Touch',()=>{
  test.use({hasTouch:true,viewport:{width:375,height:812}});

  test('ohne eigene Treffer gesperrt und bei einem Fehler erneut bedienbar',async({page})=>{
    await signIn(page);
    const own=await ownBooking(page);
    await page.route(routePattern,route=>route.fulfill({json:[own]}));
    await openWeek(page,true);
    const search=page.getByRole('searchbox',{name:'Buchungen suchen'});
    await search.fill('Ohne Treffer');
    await expect(action(page)).toBeDisabled();
    await search.clear();
    await expect(action(page)).toBeEnabled();
    await page.route('**/api/v1/me',route=>route.fulfill({status:503,json:{error:'Nicht erreichbar'}}));
    await action(page).tap();
    await expect(page.getByRole('alert')).toContainText('Der Kalenderdownload ist fehlgeschlagen');
    await expect(action(page)).toBeEnabled();
    await page.unroute('**/api/v1/me');
    const download=page.waitForEvent('download');
    await action(page).tap();
    expect((await download).suggestedFilename()).toBe('einsatzplanung-2028-10-23.ics');
  });
});

test('Ein später Wochenabruf der vorigen Anmeldung gelangt nicht in den Kalender',async({page})=>{
  await signIn(page);
  const old=await ownBooking(page);
  const delay=holdRoute();
  let holdOld=true;
  let latest:PlanningBooking|undefined;
  await page.route(routePattern,route=>{
    if(new URL(route.request().url()).searchParams.get('from')!==weekFrom) return route.fulfill({json:[]});
    if(holdOld) return delay.resolve(route);
    return route.fulfill({json:latest?[latest]:[]});
  });
  await openWeek(page);
  const oldResponse=await delay.request;
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  holdOld=false;
  await page.getByLabel('E-Mail').fill('noah@example.test');
  await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await expect(page.getByLabel('Datum der Woche')).toBeVisible();
  latest={...await ownBooking(page),id:id(12),resource_name:'Noah Beispiel',project_name:'Musterauftrag B'};
  await page.getByLabel('Datum der Woche').fill(week);
  await expect(action(page)).toBeEnabled();
  await settleResponse(page,oldResponse,[old]);
  const wait=page.waitForEvent('download');
  await action(page).press('Enter');
  const content=await readFile((await (await wait).path())!,'utf8');
  expect(content).toContain('SUMMARY:Musterauftrag B');
  expect(content).not.toContain(office);
});

test('Ein Kontowechsel im zweiten Tab verwirft die bereits erzeugte Sitzungsantwort',async({page,context})=>{
  await signIn(page);
  const own=await ownBooking(page);
  await page.route(routePattern,route=>route.fulfill({json:[own]}));
  await openWeek(page);
  await expect(action(page)).toBeEnabled();

  const other=await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  const identity=holdRoute();
  await page.route('**/api/v1/me',async route=>{
    if(route.request().headers()['desk-expected-account']) return route.continue();
    const verified=await route.fetch();
    expect((await verified.json()).id).toBe(own.resource_id);
    identity.resolve(route);
  });
  const downloads:string[]=[];
  page.on('download',download=>downloads.push(download.suggestedFilename()));
  await action(page).press('Enter');
  const held=await identity.request;
  await other.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(other,'noah@example.test');
  expect((await ownBooking(page)).resource_id).not.toBe(own.resource_id);
  await settleResponse(page,held,{id:own.resource_id});
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible({timeout:3000});
  expect(downloads).toEqual([]);
});

test('Ein fehlender Sitzungshinweis bei voller Browser-Quota blockiert den Kalenderexport',async({page})=>{
  await signIn(page);
  const own=await ownBooking(page);
  await page.route(routePattern,route=>route.fulfill({json:[own]}));
  await openWeek(page);
  await expect(action(page)).toBeEnabled();

  await page.evaluate(()=>{
    localStorage.removeItem('desk-session-change');
    const setItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if(key==='desk-session-change') throw new DOMException('Quota überschritten','QuotaExceededError');
      return setItem.call(this,key,value);
    };
  });

  const downloads:string[]=[];
  page.on('download',download=>downloads.push(download.suggestedFilename()));
  await action(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Der Kalenderdownload benötigt verfügbaren Browser-Speicher.');
  expect(downloads).toEqual([]);
});
