import { expect,test,type Page } from '@playwright/test';
import { projectByName,signIn } from './session';

const office='Büroinstallation Westflügel';
const event='Veranstaltungsbetreuung im Kulturhaus';
const bookingField=(page:Page)=>page.getByLabel('Projektreservierung',{exact:true});
const quantityField=(page:Page)=>page.getByRole('spinbutton',{name:'Menge',exact:true});
const prepareIssue=(page:Page,article:string)=>page.getByRole('row').filter({hasText:article})
  .getByRole('link',{name:'Ausgabe vorbereiten',exact:true});

async function write(page:Page,path:string,data:object,method='POST') {
  const result=await page.request.fetch('/api/v1/'+path,{method,headers:{Origin:new URL(page.url()).origin},data});
  expect(result.ok(),await result.text()).toBeTruthy();
  return result.json();
}

async function setup(page:Page,{expired=false,future=false}={}) {
  await signIn(page);
  const projects=[await projectByName(page,office),await projectByName(page,event)];
  const suffix=crypto.randomUUID().slice(0,8);
  const item=await write(page,'items',{name:'Musterkoffer '+suffix,code:'A-'+suffix,kind:'equipment'});
  const location=await write(page,'locations',{name:'Musterlager '+suffix});
  await write(page,'movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:8});
  const now=Date.now();
  const times={starts_at:new Date(now+(future?10:-10)*60_000).toISOString(),
    ends_at:new Date(now+(expired?-5:60)*60_000).toISOString()};
  const reservations=[];
  for(const project of projects) {
    const reservation=await write(page,'reservations',{project_id:project.id,item_id:item.id,location_id:location.id,quantity:3,...times});
    await write(page,'reservations/'+reservation.id,{status:'firm'},'PATCH');
    reservations.push(reservation);
  }
  return {projects,reservations,item,location};
}

async function openPlanning(page:Page,projectId:string) {
  await page.goto('/?ausgabe=1#projects/'+projectId+'/planning');
}

test('Direkte Geräteausgabe übernimmt die richtige Reservierung und nach Teilausgabe die Restmenge',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {projects,reservations,item,location}=await setup(page);
  const booked:{reservation_id:string;quantity:number;action:string}[]=[];
  page.on('request',req=>{
    if(req.method()==='POST' && new URL(req.url()).pathname==='/api/v1/movements') booked.push(req.postDataJSON());
  });
  await openPlanning(page,projects[1].id);
  await prepareIssue(page,item.name).press('Enter');
  await expect(page.getByLabel('Bewegungsart',{exact:true})).toHaveValue('issue');
  await expect(bookingField(page)).toHaveValue(reservations[1].id);
  await expect(bookingField(page)).toHaveAccessibleDescription(new RegExp(event+'.*'+item.name+'.*'+location.name));
  await expect(quantityField(page)).toBeFocused();
  await expect(quantityField(page)).toHaveAccessibleDescription('Noch 3 buchbar');
  expect(booked).toEqual([]);

  await quantityField(page).fill('2');
  await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
  expect(booked).toEqual([{action:'issue',reservation_id:reservations[1].id,quantity:2}]);
  await page.goBack();
  await prepareIssue(page,item.name).click();
  await expect(quantityField(page)).toHaveAccessibleDescription('Noch 1 buchbar');
});

test('Direkte Geräteausgabe lädt fremde Änderungen und behandelt Abruffehler ohne alte Auswahl',async({page,browser})=>{
  const {projects,reservations,item}=await setup(page);
  await openPlanning(page,projects[0].id);
  await expect(prepareIssue(page,item.name)).toBeVisible();
  const context=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    const other=await context.newPage();
    await signIn(other);
    await write(other,'reservations/'+reservations[0].id,{status:'released'},'PATCH');
  } finally { await context.close(); }
  await prepareIssue(page,item.name).click();
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für eine Geräteausgabe verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await expect(bookingField(page).locator('option[value="'+reservations[1].id+'"]')).toHaveCount(1);

  await openPlanning(page,projects[1].id);
  await expect(prepareIssue(page,item.name)).toBeVisible();
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503}));
  await prepareIssue(page,item.name).click();
  await expect(page.getByText('Aktuelle Reservierung konnte nicht geladen werden.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await page.unroute('**/api/v1/reservations?*');
  await page.getByRole('button',{name:'Reservierung erneut laden',exact:true}).click();
  await expect(bookingField(page)).toHaveValue(reservations[1].id);
  await expect(quantityField(page)).toBeFocused();
});

test('Ein späterer direkter Einstieg erhält den gespeicherten Sendeversuch samt Schlüssel',async({page})=>{
  const {projects,reservations,item}=await setup(page);
  await openPlanning(page,projects[0].id);
  await prepareIssue(page,item.name).click();
  await expect(bookingField(page)).toHaveValue(reservations[0].id);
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
  await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
  await expect(page.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toBeVisible();
  await page.goBack();
  await openPlanning(page,projects[1].id);
  await prepareIssue(page,item.name).click();
  await expect(page.getByText('Ausstehende Buchung:',{exact:false})).toBeFocused();
  await expect(bookingField(page)).toHaveValue(reservations[0].id);
  await expect(quantityField(page)).toHaveValue('2');
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[0].key).toBeTruthy();
  expect(calls[1]).toEqual(calls[0]);
  const movements=await (await page.request.get('/api/v1/movements?project_id='+projects[0].id)).json();
  expect(movements.filter((row:{reservation_id:string;action:string})=>row.reservation_id===reservations[0].id && row.action==='issue')).toHaveLength(1);
});

test('Abgelaufene Gerätereservierungen werden nicht vorausgewählt',async({page})=>{
  const {projects,item}=await setup(page,{expired:true});
  await openPlanning(page,projects[0].id);
  await prepareIssue(page,item.name).click();
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für eine Geräteausgabe verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
});

test('Der direkte Einstieg zeigt den inzwischen verschobenen Zeitraum',async({page,browser})=>{
  const {projects,reservations,item}=await setup(page,{future:true});
  await openPlanning(page,projects[0].id);
  await expect(prepareIssue(page,item.name)).toBeVisible();
  const context=await browser.newContext({baseURL:new URL(page.url()).origin});
  const startsAt=new Date(Date.now()+20*60_000);
  const endsAt=new Date(Date.now()+75*60_000);
  try {
    const other=await context.newPage();
    await signIn(other);
    const path='reservations/'+reservations[0].id+'/period';
    const {revision}=await (await other.request.get('/api/v1/'+path)).json();
    await write(other,path,{revision,starts_at:startsAt.toISOString(),ends_at:endsAt.toISOString()},'PATCH');
  } finally { await context.close(); }
  await page.clock.setFixedTime(new Date(startsAt.getTime()+60_000));
  const formatted=await page.evaluate(value=>new Date(value).toLocaleString('de-DE',{dateStyle:'medium',timeStyle:'short'}),startsAt.toISOString());
  await prepareIssue(page,item.name).click();
  await expect(bookingField(page)).toHaveValue(reservations[0].id);
  await expect(page.locator('#warehouse-booking-details')).toContainText(formatted);
});

test('Direkte Auswahl verlangt das richtige Projekt und eine noch verfügbare Menge',async({page})=>{
  const {projects,reservations,item}=await setup(page);
  await page.goto('/?ausgabe=1#warehouse/issue/'+projects[1].id+'/'+reservations[0].id);
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für eine Geräteausgabe verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');

  await openPlanning(page,projects[0].id);
  await expect(prepareIssue(page,item.name)).toBeVisible();
  await write(page,'movements',{action:'issue',reservation_id:reservations[0].id,quantity:3});
  await prepareIssue(page,item.name).click();
  await expect(page.getByText('Diese Reservierung ist derzeit nicht für eine Geräteausgabe verfügbar.',{exact:true})).toBeFocused();
  await expect(bookingField(page)).toHaveValue('');
  await expect(bookingField(page).locator('option[value="'+reservations[1].id+'"]')).toHaveCount(1);
});
