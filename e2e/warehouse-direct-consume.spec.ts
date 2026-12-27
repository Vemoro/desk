import { expect,test,type Page } from '@playwright/test';
import { projectByName,signIn } from './session';

const office='Büroinstallation Westflügel';
const event='Veranstaltungsbetreuung im Kulturhaus';
const bookingField=(page:Page)=>page.getByLabel('Projektreservierung',{exact:true});
const quantityField=(page:Page)=>page.getByRole('spinbutton',{name:'Menge',exact:true});
const actionField=(page:Page)=>page.getByLabel('Bewegungsart',{exact:true});
const bookButton=(page:Page)=>page.getByRole('button',{name:'Bewegung buchen',exact:true});
const rowFor=(page:Page,article:string)=>page.getByRole('row').filter({has:page.getByText(article,{exact:true})});
const prepare=(page:Page,article:string)=>rowFor(page,article).getByRole('link',{name:'Verbrauch vorbereiten',exact:true});

async function write(page:Page,path:string,data:object,method='POST') {
  const result=await page.request.fetch('/api/v1/'+path,{method,headers:{Origin:new URL(page.url()).origin},data});
  expect(result.ok(),await result.text()).toBeTruthy();
  return result.json();
}

async function setup(page:Page) {
  await signIn(page);
  const projects=[await projectByName(page,office),await projectByName(page,event)];
  const suffix=crypto.randomUUID().slice(0,8);
  const location=await write(page,'locations',{name:'Musterlager '+suffix});
  const material=await write(page,'items',{name:'Montageband '+suffix,code:'V-'+suffix,kind:'consumable'});
  await write(page,'movements',{action:'receive',item_id:material.id,location_id:location.id,quantity:8});
  const now=Date.now();
  const expired={starts_at:new Date(now-60*60_000).toISOString(),ends_at:new Date(now-10*60_000).toISOString()};
  const reservations=[];
  for(const project of projects) {
    const row=await write(page,'reservations',{project_id:project.id,item_id:material.id,location_id:location.id,quantity:3,...expired});
    await write(page,'reservations/'+row.id,{status:'firm'},'PATCH');
    reservations.push(row);
  }
  return {projects,reservations,material,location};
}

async function openPlanning(page:Page,projectId:string) {
  await page.goto('/?verbrauch=1#projects/'+projectId+'/planning');
}

async function journal(page:Page,projectId:string) {
  const response=await page.request.get('/api/v1/movements');
  expect(response.ok(),await response.text()).toBeTruthy();
  const rows=await response.json() as {id:string;action:string;project_id:string|null;reservation_id:string;quantity:number}[];
  return rows.filter(row=>row.project_id===projectId);
}

test('Direkter Verbrauch verwendet die gebuchte Materialreservierung auch nach Einsatzende',async({page})=>{
  const {projects,reservations,material,location}=await setup(page);
  const writes:unknown[]=[];
  page.on('request',req=>{
    if(req.method()==='POST' && new URL(req.url()).pathname==='/api/v1/movements') writes.push(req.postDataJSON());
  });
  await openPlanning(page,projects[1].id);
  await prepare(page,material.name).press('Enter');
  await expect(actionField(page)).toHaveValue('consume');
  await expect(bookingField(page)).toHaveValue(reservations[1].id);
  await expect(bookingField(page)).toHaveAccessibleDescription(new RegExp(event+'.*'+material.name+'.*'+location.name));
  await expect(quantityField(page)).toBeFocused();
  await expect(quantityField(page)).toHaveAccessibleDescription('Noch 3 buchbar');
  expect(writes).toEqual([]);

  await quantityField(page).fill('2');
  await bookButton(page).click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
  expect(writes).toEqual([{action:'consume',reservation_id:reservations[1].id,quantity:2}]);
  const moves=await journal(page,projects[1].id);
  const consumed=moves.find(row=>row.reservation_id===reservations[1].id && row.action==='consume');
  expect(consumed?.quantity).toBe(2);

  await page.goBack();
  await prepare(page,material.name).click();
  await expect(quantityField(page)).toHaveAccessibleDescription('Noch 1 buchbar');
  await bookButton(page).click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();

  await page.goBack();
  await prepare(page,material.name).click();
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für einen Verbrauch verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await expect(bookingField(page).locator('option[value="'+reservations[0].id+'"]')).toHaveCount(1);

  await write(page,'movements/'+consumed!.id+'/corrections',{quantity:1,reason:'Fehlmenge korrigiert'});
  await page.goBack();
  await prepare(page,material.name).click();
  await expect(bookingField(page)).toHaveValue(reservations[1].id);
  await expect(quantityField(page)).toHaveAccessibleDescription('Noch 1 buchbar');
  expect((await journal(page,projects[0].id)).filter(row=>row.reservation_id===reservations[0].id)).toEqual([]);
});

test('Direkter Verbrauch lädt die Freigabe und lässt nach einem Abruffehler erneut prüfen',async({page,browser})=>{
  const {projects,reservations,material}=await setup(page);
  const otherContext=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    await openPlanning(page,projects[0].id);
    await expect(prepare(page,material.name)).toBeVisible();
    const other=await otherContext.newPage();
    await signIn(other);
    await write(other,'reservations/'+reservations[0].id,{status:'released'},'PATCH');
  } finally { await otherContext.close(); }
  await prepare(page,material.name).click();
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für einen Verbrauch verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await page.goBack();
  await expect(rowFor(page,material.name).getByText('Freigegeben',{exact:true})).toBeVisible();
  await expect(prepare(page,material.name)).toHaveCount(0);

  await openPlanning(page,projects[1].id);
  await expect(prepare(page,material.name)).toBeVisible();
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503}));
  await prepare(page,material.name).click();
  await expect(page.getByText('Aktuelle Reservierung konnte nicht geladen werden.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await page.unroute('**/api/v1/reservations?*');
  await page.getByRole('button',{name:'Reservierung erneut laden',exact:true}).click();
  await expect(bookingField(page)).toHaveValue(reservations[1].id);
  await expect(quantityField(page)).toBeFocused();
});

test.describe('Smartphone',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  test('Beim Verbrauch bleibt eine offene Wiederholung für eine Geräteausgabe erhalten',async({page})=>{
    const {projects,reservations,material,location}=await setup(page);
    const device=await write(page,'items',{name:'Musterkoffer Verbrauchstest',code:'G-'+crypto.randomUUID(),kind:'equipment'});
    await write(page,'movements',{action:'receive',item_id:device.id,location_id:location.id,quantity:3});
    const deviceReservation=await write(page,'reservations',{project_id:projects[0].id,item_id:device.id,location_id:location.id,quantity:2,
      starts_at:new Date(Date.now()-10*60_000).toISOString(),ends_at:new Date(Date.now()+60*60_000).toISOString()});
    await write(page,'reservations/'+deviceReservation.id,{status:'firm'},'PATCH');

    await openPlanning(page,projects[0].id);
    await expect(prepare(page,device.name)).toHaveCount(0);
    await rowFor(page,device.name).getByRole('link',{name:'Ausgabe vorbereiten',exact:true}).tap();
    await expect(bookingField(page)).toHaveValue(deviceReservation.id);
    const calls:{key:string|undefined;id:string;body:unknown}[]=[];
    await page.route('**/api/v1/movements',async route=>{
      const response=await route.fetch();
      expect(response.status()).toBe(201);
      const result=await response.json();
      calls.push({key:route.request().headers()['idempotency-key'],id:result.id,body:route.request().postDataJSON()});
      if(calls.length===1) await route.abort('failed');
      else await route.fulfill({response});
    });
    await quantityField(page).fill('2');
    await bookButton(page).tap();
    await expect(page.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toBeVisible();

    await openPlanning(page,projects[1].id);
    const link=prepare(page,material.name);
    await expect(link).toBeVisible();
    const bounds=await link.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    await link.tap();
    const pending=page.getByText('Ausstehende Buchung:',{exact:false});
    await expect(pending).toBeFocused();
    await expect(pending).toContainText('Ausgabe · Menge 2');
    await expect(pending).toContainText('Reservierung '+deviceReservation.id);
    await expect(actionField(page)).toHaveValue('issue');
    await expect(bookingField(page).locator('option[value="'+deviceReservation.id+'"]')).toHaveCount(0);
    await expect(quantityField(page)).toHaveValue('2');
    expect(calls).toHaveLength(1);
    await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).tap();
    await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
    expect(calls).toHaveLength(2);
    expect(calls[0].key).toBeTruthy();
    expect(calls[1]).toEqual(calls[0]);
    expect((await journal(page,projects[0].id)).filter(row=>row.reservation_id===deviceReservation.id && row.action==='issue')).toHaveLength(1);
    expect((await journal(page,projects[1].id)).filter(row=>row.reservation_id===reservations[1].id)).toEqual([]);
  });
});