import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const booking=(page:Page)=>page.getByLabel('Projektreservierung',{exact:true});
const quantity=(page:Page)=>page.getByRole('spinbutton',{name:'Menge',exact:true});
const action=(page:Page)=>page.getByLabel('Bewegungsart',{exact:true});
const rowFor=(page:Page,device:string)=>page.getByRole('row').filter({hasText:device});
const prepare=(page:Page,device:string)=>rowFor(page,device).getByRole('link',{name:'Rückgabe vorbereiten',exact:true});
const submit=(page:Page)=>page.getByRole('button',{name:'Bewegung buchen',exact:true});

async function write(page:Page,path:string,data:object,method='POST') {
  const result=await page.request.fetch('/api/v1/'+path,{method,headers:{Origin:new URL(page.url()).origin},data});
  expect(result.ok(),await result.text()).toBeTruthy();
  return result.json();
}

async function setup(page:Page) {
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const contact=await write(page,'contacts',{name:'Muster Auftragsservice '+suffix});
  const item=await write(page,'items',{name:'Musterkoffer '+suffix,code:'R-'+suffix,kind:'equipment'});
  const location=await write(page,'locations',{name:'Musterlager '+suffix});
  await write(page,'movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:8});
  const projects:{id:string;name:string;reservation:string}[]=[];
  for(const name of ['Büroinstallation','Veranstaltungsbetreuung']) {
    const project=await write(page,'projects',{name:name+' '+suffix,contact_id:contact.id,offer_ref:'ANG-'+suffix});
    for(const stage of ['planning','offered','confirmed']) await write(page,'projects/'+project.id+'/stage',{stage},'PATCH');
    const reservation=await write(page,'reservations',{project_id:project.id,item_id:item.id,location_id:location.id,quantity:3,
      starts_at:new Date(Date.now()-60_000).toISOString(),ends_at:new Date(Date.now()+3_600_000).toISOString()});
    await write(page,'reservations/'+reservation.id,{status:'firm'},'PATCH');
    projects.push({id:project.id,name:project.name,reservation:reservation.id});
  }
  return {office:projects[0],event:projects[1],item};
}

const planning=(page:Page,project:{id:string})=>page.goto('/?ausgabe=1#projects/'+project.id+'/planning');
const move=(page:Page,project:{reservation:string},action:string,quantity:number)=>
  write(page,'movements',{action,quantity,reservation_id:project.reservation});

test('Direkte Rückgabe im abgesagten Auftrag übernimmt die richtige Ausgabe und zeigt die Restmenge',async({page})=>{
  await page.setViewportSize({width:390,height:844});
  const {office,event,item}=await setup(page);
  await move(page,office,'issue',3);
  await move(page,event,'issue',2);
  await write(page,'projects/'+office.id+'/stage',{stage:'cancelled'},'PATCH');
  const sent:unknown[]=[];
  page.on('request',request=>{
    if(request.method()==='POST' && new URL(request.url()).pathname==='/api/v1/movements') sent.push(request.postDataJSON());
  });

  await planning(page,office);
  await expect(rowFor(page,item.name).getByText('Freigegeben',{exact:true})).toBeVisible();
  await expect(rowFor(page,item.name).getByRole('link',{name:'Ausgabe vorbereiten'})).toHaveCount(0);
  await page.route('**/api/v1/movements?*',route=>route.fulfill({status:503}));
  await prepare(page,item.name).press('Enter');
  await expect(action(page)).toHaveValue('return');
  await expect(booking(page)).toHaveValue(office.reservation);
  await expect(booking(page)).toHaveAccessibleDescription(new RegExp(office.name));
  await expect(quantity(page)).toBeFocused();
  await expect(quantity(page)).toHaveAccessibleDescription('Noch 3 buchbar');
  await expect(page.getByText('Lagerbewegungen konnten nicht vollständig geladen werden.',{exact:true})).toBeVisible();
  expect(sent).toEqual([]);

  await quantity(page).fill('2');
  await submit(page).click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
  expect(sent).toEqual([{action:'return',reservation_id:office.reservation,quantity:2}]);
  await page.goBack();
  await prepare(page,item.name).click();
  await expect(quantity(page)).toHaveAccessibleDescription('Noch 1 buchbar');
  await planning(page,event);
  await expect(rowFor(page,item.name).getByRole('link',{name:'Ausgabe vorbereiten'})).toBeVisible();
  await prepare(page,item.name).click();
  await expect(booking(page)).toHaveValue(event.reservation);
  await expect(quantity(page)).toHaveAccessibleDescription('Noch 2 buchbar');
});

test('Direkte Rückgabe wählt nach vollständiger Rückgabe oder Abruffehler keine alte Ausgabe vor',async({page,browser})=>{
  const {office,event,item}=await setup(page);
  await move(page,office,'issue',1);
  await move(page,event,'issue',1);
  await planning(page,office);
  await expect(prepare(page,item.name)).toBeVisible();
  const otherSession=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    const other=await otherSession.newPage();
    await signIn(other);
    await move(other,office,'return',1);
  } finally { await otherSession.close(); }
  await prepare(page,item.name).click();
  await expect(page.getByText('Für diese Reservierung ist keine Rückgabe mehr offen.',{exact:true})).toBeFocused();
  await expect(booking(page)).toHaveValue('');
  await expect(booking(page).locator('option[value="'+event.reservation+'"]')).toHaveCount(1);

  await page.goBack();
  await expect(rowFor(page,item.name).getByRole('link',{name:'Ausgabe vorbereiten'})).toBeVisible();
  await expect(prepare(page,item.name)).toHaveCount(0);
  await planning(page,event);
  await expect(prepare(page,item.name)).toBeVisible();
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503}));
  await prepare(page,item.name).click();
  await expect(page.getByText('Aktuelle Reservierung konnte nicht geladen werden.',{exact:true})).toBeFocused();
  await expect(booking(page)).toHaveValue('');
  await page.unroute('**/api/v1/reservations?*');
  await page.getByRole('button',{name:'Reservierung erneut laden'}).click();
  await expect(booking(page)).toHaveValue(event.reservation);
  await expect(quantity(page)).toBeFocused();
});

test('Eine offene Geräteausgabe behält beim Einstieg zur Rückgabe ihre Werte und ihren Schlüssel',async({page})=>{
  const {office,event,item}=await setup(page);
  await move(page,event,'issue',1);
  await planning(page,office);
  await expect(prepare(page,item.name)).toHaveCount(0);
  await rowFor(page,item.name).getByRole('link',{name:'Ausgabe vorbereiten'}).click();
  await expect(booking(page)).toHaveValue(office.reservation);
  const calls:{key:string|undefined;id:string;body:unknown}[]=[];
  await page.route('**/api/v1/movements',async route=>{
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    const result=await response.json();
    calls.push({key:route.request().headers()['idempotency-key'],id:result.id,body:route.request().postDataJSON()});
    if(calls.length===1) await route.abort('failed');
    else await route.fulfill({response});
  });
  await quantity(page).fill('2');
  await submit(page).click();
  const resend=page.getByRole('button',{name:'Letzten Vorgang erneut senden'});
  await expect(resend).toBeVisible();

  await planning(page,event);
  await prepare(page,item.name).click();
  await expect(page.getByText('Ausstehende Buchung:',{exact:false})).toBeFocused();
  await expect(action(page)).toHaveValue('issue');
  await expect(booking(page)).toHaveValue(office.reservation);
  await expect(quantity(page)).toHaveValue('2');
  await resend.click();
  await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[0].key).toBeTruthy();
  expect(calls[0].body).toEqual({action:'issue',reservation_id:office.reservation,quantity:2});
  expect(calls[1]).toEqual(calls[0]);
  const response=await page.request.get('/api/v1/movements');
  expect(response.ok()).toBeTruthy();
  const movements: {action:string;reservation_id:string}[]=await response.json();
  expect(movements.filter(row=>row.reservation_id===event.reservation && row.action==='return')).toHaveLength(0);
  expect(movements.filter(row=>row.reservation_id===office.reservation && row.action==='issue')).toHaveLength(1);
});
