import { expect,test,type Page } from '@playwright/test';
import { projectByName,signIn } from './session';

const office='Büroinstallation Westflügel';
const journal=(page:Page)=>page.locator('section').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
const movementRow=(page:Page,id:string)=>journal(page).getByRole('row').filter({has:page.locator('[id="bewegung-'+id+'"]')});
const reservationLink=(page:Page,id:string)=>movementRow(page,id).getByRole('link',{name:'Reservierung öffnen',exact:true});
const focusedReservation=(page:Page)=>page.locator('[data-linked-reservation]');

async function write(page:Page,path:string,data:object,method='POST') {
  const response=await page.request.fetch('/api/v1/'+path,{method,headers:{Origin:new URL(page.url()).origin},data});
  expect(response.ok(),await response.text()).toBeTruthy();
  return response.json();
}

async function prepareJournal(page:Page) {
  await signIn(page);
  const project=await projectByName(page,office);
  const suffix=crypto.randomUUID().slice(0,8);
  const warehouse=await write(page,'locations',{name:'Musterlager '+suffix});
  const equipment=await write(page,'items',{name:'Musterkoffer '+suffix,code:'G-'+suffix,kind:'equipment'});
  const supply=await write(page,'items',{name:'Musterband '+suffix,code:'V-'+suffix,kind:'consumable'});
  const receipt=await write(page,'movements',{action:'receive',item_id:equipment.id,location_id:warehouse.id,quantity:8,project_id:project.id});
  const correctedReceipt=await write(page,'movements/'+receipt.id+'/corrections',{quantity:1,reason:'Stückzahl korrigiert'});
  await write(page,'movements',{action:'receive',item_id:supply.id,location_id:warehouse.id,quantity:8});
  const now=Date.now();
  const reserve=async(itemId:string,startOffset:number)=>{
    const booking=await write(page,'reservations',{project_id:project.id,item_id:itemId,location_id:warehouse.id,quantity:2,
      starts_at:new Date(now+startOffset).toISOString(),ends_at:new Date(now+3_600_000).toISOString()});
    await write(page,'reservations/'+booking.id,{status:'firm'},'PATCH');
    return booking;
  };
  const similar=await reserve(equipment.id,-30*60_000);
  const target=await reserve(equipment.id,-10*60_000);
  const material=await reserve(supply.id,-10*60_000);
  const issue=await write(page,'movements',{action:'issue',reservation_id:target.id,quantity:1});
  await write(page,'reservations/'+target.id,{status:'released'},'PATCH');
  const returned=await write(page,'movements',{action:'return',reservation_id:target.id,quantity:1});
  const consume=await write(page,'movements',{action:'consume',reservation_id:material.id,quantity:2});
  const correctedConsume=await write(page,'movements/'+consume.id+'/corrections',{quantity:1,reason:'Verbrauch berichtigt'});
  return {project,warehouse,equipment,supply,similar,target,material,receipt,correctedReceipt,issue,returned,consume,correctedConsume};
}

test('Journalbewegung führt zur gebuchten Reservierung und erhält die Filter',async({page})=>{
  const data=await prepareJournal(page);
  const writes:string[]=[];
  page.on('request',request=>{
    if(request.method()!=='GET' && /\/api\/v1\/(movements|reservations)(?:\/|$)/.test(new URL(request.url()).pathname)) writes.push(request.method());
  });
  await page.goto('/?journal=1#warehouse');
  const panel=journal(page);
  const location=panel.getByLabel('Lagerort filtern');
  const search=panel.getByRole('searchbox',{name:'Lagerbewegungen suchen'});
  await location.selectOption(data.warehouse.id);
  await search.fill(data.equipment.name);
  const issue=reservationLink(page,data.issue.id);
  const target='#projects/'+data.project.id+'/planning/'+data.target.id;
  await expect(issue).toHaveAttribute('href',target);
  await expect(reservationLink(page,data.returned.id)).toHaveAttribute('href',target);
  await expect(issue).toHaveAccessibleDescription(new RegExp(data.equipment.name));
  for(const receipt of [data.receipt,data.correctedReceipt]){
    await expect(reservationLink(page,receipt.id)).toHaveCount(0);
    await expect(movementRow(page,receipt.id).getByRole('link',{name:office,exact:true})).toHaveAttribute('href','#projects/'+data.project.id);
  }

  await issue.press('Enter');
  await expect(page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true})).toHaveAttribute('aria-current','page');
  await expect(focusedReservation(page)).toBeFocused();
  await expect(focusedReservation(page)).toBeInViewport();
  const focusedRow=focusedReservation(page).locator('xpath=ancestor::tr');
  await expect(focusedRow.getByText('Freigegeben',{exact:true})).toBeVisible();
  await expect(page.locator('a[href="#warehouse/issue/'+data.project.id+'/'+data.similar.id+'"]')).toBeVisible();
  await expect(page.locator('a[href="#warehouse/issue/'+data.project.id+'/'+data.target.id+'"]')).toHaveCount(0);

  await page.goBack();
  await expect(location).toHaveValue(data.warehouse.id);
  await expect(search).toHaveValue(data.equipment.name);
  await expect(movementRow(page,data.issue.id)).toBeVisible();
  await expect(movementRow(page,data.consume.id)).toHaveCount(0);
  await search.clear();
  const correction=movementRow(page,data.correctedConsume.id);
  await correction.getByRole('link',{name:/Original vom/}).click();
  await expect(page.locator('[id="bewegung-'+data.consume.id+'"]')).toBeFocused();
  const consumptionTarget='#projects/'+data.project.id+'/planning/'+data.material.id;
  await expect(reservationLink(page,data.consume.id)).toHaveAttribute('href',consumptionTarget);
  await expect(reservationLink(page,data.correctedConsume.id)).toHaveAttribute('href',consumptionTarget);
  await reservationLink(page,data.correctedConsume.id).click();
  await expect(focusedReservation(page)).toBeFocused();
  await expect(focusedReservation(page).locator('xpath=ancestor::tr').getByText(data.supply.name,{exact:true})).toBeVisible();
  expect(writes).toEqual([]);
});

test.describe('Smartphone',()=>{
  test.use({hasTouch:true,viewport:{width:390,height:844}});
  test('Nicht ladbare Journalreservierung meldet den Fehler auf dem Smartphone',async({page})=>{
    const project={id:crypto.randomUUID(),name:office,stage:'running'};
    const movement={id:'ausgabe',action:'issue',project_id:project.id,reservation_id:'fehlend',item_id:'geraet',
      location_id:'lager',quantity:1,created_at:'2028-05-17T10:00:00Z'};
    const resources={projects:[project],movements:[movement],lines:[],items:[{id:'geraet',name:'Montagekoffer',kind:'equipment'}],
      locations:[{id:'lager',name:'Werkstatt'}]};
    for(const [name,json] of Object.entries(resources)) await page.route('**/api/v1/'+name+'?*',route=>route.fulfill({json}));
    let failRead=false;
    await page.route('**/api/v1/reservations?*',route=>failRead ? route.fulfill({status:503}) : route.fulfill({json:[]}));
    await signIn(page);
    await page.goto('/?journal=1#warehouse');
    const open=reservationLink(page,movement.id);
    await expect(open).toBeVisible();
    const bounds=await open.boundingBox();
    expect(bounds?.width).toBeGreaterThanOrEqual(44);
    expect(bounds?.height).toBeGreaterThanOrEqual(44);
    failRead=true;
    await open.tap();
    await expect(page.getByRole('alert')).toHaveText('Reservierung konnte nicht geladen werden.');
    await expect(page.getByRole('alert')).toBeFocused();
    failRead=false;
    await page.getByRole('button',{name:'Reservierung erneut laden',exact:true}).click();
    await expect(page.getByText('Diese Reservierung ist in diesem Projekt nicht verfügbar.',{exact:true})).toBeFocused();
  });
});
