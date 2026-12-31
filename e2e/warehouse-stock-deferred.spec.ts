import { expect,test,type Page } from '@playwright/test';
import { holdRoute,project,projectByName,signIn } from './session';

const stockPath='**/api/v1/stock';
const projectName='Büroinstallation Westflügel';

function section(page:Page,name:string) {
  return page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name,exact:true});
}

async function openStock(page:Page) {
  await section(page,'Projektlager').click();
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
}

async function create(page:Page,path:string,data:object) {
  const headers={Origin:new URL(page.url()).origin};
  const response=await page.request.post('/api/v1/'+path,{headers,data});
  expect(response.status(),await response.text()).toBe(201);
  return await response.json() as {id:string};
}

test('Bestand lädt erst im Lager und sein Fehler bleibt von Projektarbeit und Journal getrennt',async({page})=>{
  const first=holdRoute();
  let requests=0;
  await page.route(stockPath,route=>{
    requests++;
    return requests===1?first.resolve(route):route.fulfill({json:[]});
  });
  await signIn(page);
  await page.reload();
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  expect(requests).toBe(0);
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  const open=page.getByRole('region',{name:'Offen',exact:true});
  await open.getByText('Karte hinzufügen',{exact:true}).click();
  const task='Musteraufgabe ohne Bestandsabruf';
  await open.getByLabel('Kartentitel',{exact:true}).fill(task);
  await open.getByRole('button',{name:'Karte anlegen',exact:true}).click();
  await expect(open.getByText(task,{exact:true})).toBeVisible();
  expect(requests).toBe(0);

  const panel=await openStock(page);
  const request=await first.request;
  const csv=panel.getByRole('button',{name:'Sichtbaren Bestand als CSV herunterladen',exact:true});
  const empty=panel.getByText('Hier erscheint der gebuchte Bestand je Lagerort.',{exact:true});
  await expect(panel.getByText('Lagerbestand wird geladen …',{exact:true})).toBeVisible();
  await expect(empty).toHaveCount(0);
  await expect(csv).toBeDisabled();
  await request.fulfill({status:503,json:{error:'Simulierter Bestandsausfall'}});
  await expect(panel.getByRole('alert')).toHaveText('Lagerbestand konnte nicht geladen werden.');
  await expect(empty).toHaveCount(0);
  await expect(page.getByRole('heading',{name:'Offene Ausgaben',exact:true})).toBeVisible();
  await expect(page.getByRole('searchbox',{name:'Lagerbewegungen suchen',exact:true})).toBeEnabled();

  const retry=panel.getByRole('button',{name:'Lagerbestand erneut laden',exact:true});
  await retry.press('Enter');
  await expect(panel.getByRole('searchbox',{name:'Bestand suchen',exact:true})).toBeFocused();
  await expect(empty).toBeVisible();
  await expect(csv).toBeDisabled();
  expect(requests).toBe(2);
});

test('Eine feste Materialreservierung verändert den Bestand beim nächsten Lagerbesuch',async({page})=>{
  await signIn(page);
  const selectedProject=await projectByName(page,projectName);
  const suffix=crypto.randomUUID().slice(0,8);
  const article='Musterkabel '+suffix;
  const item=await create(page,'items',{name:article,code:'MUSTER-526-'+suffix,kind:'consumable'});
  const location=await create(page,'locations',{name:'Musterlager '+suffix});
  await create(page,'movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:6});
  const day='2090-06-07';
  await create(page,'reservations',{project_id:selectedProject.id,item_id:item.id,location_id:location.id,
    quantity:2,starts_at:day+'T09:00:00Z',ends_at:day+'T13:00:00Z'});
  await page.reload();
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();

  const panel=await openStock(page);
  const row=panel.getByRole('row').filter({hasText:article});
  await expect(row.locator('[data-label="Reserviert"]')).toHaveText('0');
  await expect(row.locator('[data-label="Frei"]')).toHaveText('6');

  await project(page,projectName);
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  await page.getByLabel('Am Datum').fill(day);
  const reservation=page.getByRole('row').filter({hasText:article});
  await reservation.getByRole('button',{name:'Fest reservieren',exact:true}).click();
  await expect(reservation).toContainText('Fest reserviert');

  await openStock(page);
  await expect(row.locator('[data-label="Reserviert"]')).toHaveText('2');
  await expect(row.locator('[data-label="Frei"]')).toHaveText('4');
});

test('Neue Artikel und Lagerorte benötigen aktuelle Stammdaten vor dem Export',async({page})=>{
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const article='Neuer Musterartikel '+suffix;
  const locationName='Neues Musterlager '+suffix;
  const item=await create(page,'items',{name:article,code:'MUSTER-NEU-'+suffix,kind:'consumable'});
  const location=await create(page,'locations',{name:locationName});
  await create(page,'movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:7});

  const panel=await openStock(page);
  const csv=panel.getByRole('button',{name:'Sichtbaren Bestand als CSV herunterladen',exact:true});
  const retry=panel.getByRole('button',{name:'Stammdaten aktualisieren',exact:true});
  await expect(retry).toBeVisible();
  await expect(csv).toBeDisabled();
  await expect(panel.getByRole('table')).toHaveCount(0);

  await page.route('**/api/v1/items?*',route=>route.fulfill({status:503,json:{error:'Simulierter Stammdatenfehler'}}),{times:1});
  await retry.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText('Stammdaten konnten nicht geladen werden.');
  await expect(csv).toBeDisabled();
  await retry.press('Enter');
  const row=panel.getByRole('row').filter({hasText:article});
  await expect(row.getByRole('cell',{name:locationName,exact:true})).toBeVisible();
  await expect(row.locator('[data-label="Physisch"]')).toHaveText('7');
  await expect(csv).toBeEnabled();
});

test('Ein später Bestandsabruf überschreibt nach Ansichts- und Kontowechsel keine neuen Mengen',async({page})=>{
  await signIn(page);
  const stock=await page.request.get('/api/v1/stock');
  expect(stock.ok()).toBeTruthy();
  const [{item_id,location_id}]=await stock.json() as {item_id:string;location_id:string}[];
  const sample={item_id,location_id,reserved:0,minimum:null,below_minimum:false};
  const old=holdRoute();
  let requests=0;
  await page.route(stockPath,route=>{
    if(++requests===1) return old.resolve(route);
    return route.fulfill({json:[{...sample,physical:21,free:21}]});
  });

  const panel=await openStock(page);
  const pending=await old.request;
  await section(page,'Übersicht').click();
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,'noah@example.test');
  expect(requests).toBe(1);

  await openStock(page);
  const quantity=panel.locator('[data-label="Physisch"]');
  await expect(quantity).toHaveText('21');
  await Promise.allSettled([pending.fulfill({json:[{...sample,physical:99,free:99}]})]);
  await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
  await expect(quantity).toHaveText('21');
  expect(requests).toBe(2);
});
