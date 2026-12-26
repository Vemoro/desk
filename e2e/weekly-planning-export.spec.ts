import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { holdRoute,projectByName,settleResponse,signIn } from './session';

const bookingsRoute='**/api/v1/planning/reservations?*';
const week='2028-10-23';
const weekFrom='2028-10-22T22:00:00.000Z';
const actionName='Wochenbuchungen als CSV herunterladen';
const office='Büroinstallation Westflügel';
const venue='Veranstaltungsbetreuung im Kulturhaus';
const searchTerm='Montage';
const baseBooking={
  id:'a-crossing',project_id:'office',project_name:office,resource_id:'case',resource_name:'Montagekoffer',
  resource_kind:'item',inventory_number:'MUSTER-031',location_id:'warehouse',location_name:'Hauptlager',
  starts_at:'2028-10-22T21:45:00.000000Z',ends_at:'2028-10-22T22:15:00.000000Z',quantity:1,status:'firm',
};

function downloadAction(page:Page) {
  return page.getByRole('button',{name:actionName,exact:true});
}

function search(page:Page) {
  return page.getByRole('searchbox',{name:'Buchungen suchen'});
}

async function openWeek(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  const planning=page.getByRole('button',{name:'Wochenplanung',exact:true});
  if(mobile) await planning.tap();
  else await planning.press('Enter');
  await page.getByLabel('Datum der Woche').fill(week);
}

async function downloadedText(page:Page,activate:()=>Promise<void>,selectedWeek=week) {
  const wait=page.waitForEvent('download');
  await activate();
  const download=await wait;
  expect(download.suggestedFilename()).toBe(`wochenplanung-${selectedWeek}.csv`);
  const path=await download.path();
  expect(path).toBeTruthy();
  return readFile(path!,'utf8');
}

test('Wochen-CSV exportiert gefilterte Buchungen aus allen Seiten mit ihren echten Zeitpunkten',async({page})=>{
  await signIn(page);
  const next=holdRoute();
  const starts={
    ...baseBooking,id:'b-overnight',project_name:'=Büro;"Nord"',resource_name:'Montageband',
    inventory_number:null,starts_at:'2028-10-28T21:30:45.123456Z',ends_at:'2028-10-29T01:15:00.654321Z',quantity:2,
  };
  const sharedStart={
    ...baseBooking,id:'c-tie',project_id:'venue',project_name:venue,resource_kind:'person',
    resource_id:'person',resource_name:'Montageleitung',inventory_number:null,location_id:null,location_name:null,
    starts_at:'2028-10-29T00:15:00.000000Z',ends_at:'2028-10-29T01:15:00.000000Z',status:'tentative',
  };
  const fillers=Array.from({length:197},(_,index)=>({
    ...baseBooking,id:`f-${String(index).padStart(3,'0')}`,resource_id:'other',resource_name:'Klappstuhl',
    inventory_number:null,starts_at:'2028-10-25T09:00:00.000000Z',ends_at:'2028-10-25T10:00:00.000000Z',
  }));
  const requests:string[]=[];
  const writes:string[]=[];
  await page.route(bookingsRoute,route=>{
    requests.push(route.request().url());
    const params=new URL(route.request().url()).searchParams;
    if(params.get('from')!==weekFrom) return route.fulfill({json:[]});
    if(params.get('cursor')==='start') return route.fulfill({json:[baseBooking,starts,sharedStart,...fillers]});
    expect(params.get('cursor')).toBe('f-196');
    next.resolve(route);
  });
  page.on('request',request=>{
    if(request.url().includes('/api/v1/') && request.method()!=='GET') writes.push(request.method());
  });
  await openWeek(page);
  await search(page).fill(searchTerm);
  const held=await next.request;
  await expect(downloadAction(page)).toBeDisabled();
  await settleResponse(page,held,[{...sharedStart,id:'z-tie',project_id:'office',project_name:office,resource_name:'Montageteam'}]);
  await expect(downloadAction(page)).toBeEnabled();
  await expect(page.getByRole('heading',{name:'Klappstuhl',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'=Büro;"Nord"',exact:true})).toHaveCount(2);
  const reads=requests.length;
  await search(page).press('Tab');
  await expect(page.getByRole('button',{name:'Suche zurücksetzen',exact:true})).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(downloadAction(page)).toBeFocused();
  const text=await downloadedText(page,()=>downloadAction(page).press('Enter'));
  expect(text).toBe([
    '\uFEFFProjekt;Ressourcentyp;Ressource;Inventarnummer;Lagerort;Beginn;Ende;Menge;Status',
    '"Büroinstallation Westflügel";"Inventar";"Montagekoffer";"MUSTER-031";"Hauptlager";"2028-10-22T23:45:00+02:00";"2028-10-23T00:15:00+02:00";1;"Fest reserviert"',
    '"\'=Büro;""Nord""";"Inventar";"Montageband";"";"Hauptlager";"2028-10-28T23:30:45.123456+02:00";"2028-10-29T02:15:00.654321+01:00";2;"Fest reserviert"',
    '"Veranstaltungsbetreuung im Kulturhaus";"Personal";"Montageleitung";"";"";"2028-10-29T02:15:00+02:00";"2028-10-29T02:15:00+01:00";1;"Vorgemerkt"',
    '"Büroinstallation Westflügel";"Personal";"Montageteam";"";"";"2028-10-29T02:15:00+02:00";"2028-10-29T02:15:00+01:00";1;"Vorgemerkt"',
  ].join('\r\n'));
  expect(requests).toHaveLength(reads);
  expect(writes).toEqual([]);
});

test('Wochen-CSV lässt freigegebene Buchungen und beide Wochenrandkontakte aus',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,office);
  const person=await (await page.request.get('/api/v1/me')).json();
  const headers={Origin:new URL(page.url()).origin};
  async function book(starts_at:string,ends_at:string) {
    const data={project_id:project.id,user_id:person.id,quantity:1,starts_at,ends_at};
    const response=await page.request.post('/api/v1/reservations',{headers,data});
    expect(response.status(),await response.text()).toBe(201);
    return (await response.json()).id as string;
  }
  await book('2029-01-07T22:00:00Z','2029-01-07T23:00:00Z');
  await book('2029-01-14T23:00:00Z','2029-01-15T00:00:00Z');
  const released=await book('2029-01-08T12:00:00Z','2029-01-08T13:00:00Z');
  const release=await page.request.patch(`/api/v1/reservations/${released}`,{headers,data:{status:'released'}});
  expect(release.status(),await release.text()).toBe(200);
  await book('2029-01-08T15:00:00Z','2029-01-08T15:30:00Z');

  const selectedWeek='2029-01-08';
  await page.getByRole('button',{name:'Wochenplanung',exact:true}).click();
  await page.getByLabel('Datum der Woche').fill(selectedWeek);
  await search(page).fill(office);
  await expect(downloadAction(page)).toBeEnabled();
  const rows=(await downloadedText(page,()=>downloadAction(page).click(),selectedWeek)).split('\r\n');
  expect(rows).toHaveLength(2);
  expect(rows[1]).toContain('"2029-01-08T16:00:00+01:00";"2029-01-08T16:30:00+01:00";1;"Vorgemerkt"');
});

test.describe('Wochen-CSV mit historischem Offset',()=>{
  test.use({timezoneId:'Asia/Colombo'});

  test('erhält neben der Ortszeit auch die Sekunden des UTC-Offsets',async({page})=>{
    await signIn(page);
    await page.route(bookingsRoute,route=>route.fulfill({json:[{
      ...baseBooking,starts_at:'1879-12-31T18:41:28.123456Z',ends_at:'1879-12-31T19:40:28.000000Z',
    }]}));
    const historicalWeek='1879-12-29';
    await page.getByRole('button',{name:'Wochenplanung',exact:true}).click();
    await page.getByLabel('Datum der Woche').fill(historicalWeek);
    await expect(downloadAction(page)).toBeEnabled();
    const text=await downloadedText(page,()=>downloadAction(page).click(),historicalWeek);
    expect(text).toContain('"1880-01-01T00:01:00.123456+05:19:32";"1880-01-01T01:00:00+05:19:32"');
  });
});

test.describe('Wochen-CSV auf dem Smartphone',()=>{
  test.use({hasTouch:true,viewport:{width:375,height:812}});

  for(const [theme,label] of [['light','Hell'],['dark','Dunkel']] as const) {
    test(`lädt per Touch in ${label} und bleibt ohne vollständige Treffer gesperrt`,async({page})=>{
      await page.addInitScript(color=>localStorage.setItem('desk-theme',color),theme);
      await signIn(page);
      const later=holdRoute();
      await page.route(bookingsRoute,route=>{
        const from=new URL(route.request().url()).searchParams.get('from');
        if(from===weekFrom) return route.fulfill({json:[baseBooking]});
        if(from==='2028-10-29T23:00:00.000Z') later.resolve(route);
        else return route.fulfill({json:[]});
      });
      let count=0;
      page.on('download',()=>{count++;});
      await openWeek(page,true);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      await expect(downloadAction(page)).toBeEnabled();
      await search(page).fill('Keine passenden Daten');
      await expect(downloadAction(page)).toBeDisabled();
      await search(page).fill(searchTerm);
      expect(await downloadedText(page,()=>downloadAction(page).tap())).toBe([
        '\uFEFFProjekt;Ressourcentyp;Ressource;Inventarnummer;Lagerort;Beginn;Ende;Menge;Status',
        '"Büroinstallation Westflügel";"Inventar";"Montagekoffer";"MUSTER-031";"Hauptlager";"2028-10-22T23:45:00+02:00";"2028-10-23T00:15:00+02:00";1;"Fest reserviert"',
      ].join('\r\n'));
      await page.getByRole('button',{name:'Nächste Woche',exact:true}).tap();
      const held=await later.request;
      await expect(downloadAction(page)).toBeDisabled();
      await settleResponse(page,held,{error:'Wochenplanung vorübergehend nicht verfügbar.'},503);
      await expect(page.getByRole('alert')).toHaveText('Wochenplanung vorübergehend nicht verfügbar.');
      await expect(downloadAction(page)).toBeDisabled();
      await page.getByRole('button',{name:'Nächste Woche',exact:true}).tap();
      await expect(page.getByRole('status')).toHaveText('Keine Reservierungen in dieser Woche.');
      await expect(downloadAction(page)).toBeDisabled();
      expect(count).toBe(1);
    });
  }
});
