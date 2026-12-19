import { readFile } from 'node:fs/promises';
import { expect,test,type Locator,type Page } from '@playwright/test';
import { signIn } from './session';

type Entity={id:string};
type Location=Entity & {name:string};
type AtLocation={location_id:string};

async function warehouseApi<T>(page:Page,path:string,method='GET',data?:object):Promise<T> {
  const response=await page.request.fetch('/api/v1/'+path,{
    method,data,headers:{Origin:new URL(page.url()).origin},
  });
  expect(response.ok(),await response.text()).toBeTruthy();
  return response.json();
}

async function warehouseFixture(page:Page) {
  const suffix=crypto.randomUUID().slice(0,8);
  const create=<T>(path:string,data:object)=>warehouseApi<T>(page,path,'POST',data);
  const location=await create<Location>('locations',{name:'Musterlager Ost '+suffix});
  const empty=await create<Location>('locations',{name:'Musterlager Leer '+suffix});
  const contact=await create<Entity>('contacts',{name:'Musterkontakt '+suffix});
  const project=await create<Entity>('projects',{name:'Musterauftrag '+suffix,contact_id:contact.id,offer_ref:'ANG-'+suffix});
  for(const stage of ['planning','offered','confirmed']) {
    await warehouseApi(page,`projects/${project.id}/stage`,'PATCH',{stage});
  }
  const itemName='Musterkoffer '+suffix;
  const item=await create<Entity>('items',{name:itemName,code:'MK-'+suffix,kind:'equipment'});
  const receipt=await create<Entity>('movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:8});
  const now=Date.now();
  const booking=await create<Entity>('reservations',{
    project_id:project.id,item_id:item.id,location_id:location.id,quantity:3,
    starts_at:new Date(now-60_000).toISOString(),ends_at:new Date(now+3_600_000).toISOString(),
  });
  await warehouseApi(page,`reservations/${booking.id}`,'PATCH',{status:'firm'});
  const issue=await create<Entity>('movements',{action:'issue',reservation_id:booking.id,quantity:1});
  return {location,empty,project,item,itemName,receipt,booking,issue,suffix};
}

const panel=(page:Page,name:string)=>page.locator('section.panel').filter({
  has:page.getByRole('heading',{name,exact:true}),
});
const actionName='Lagerort umbenennen';
const action=(stock:Locator)=>stock.getByRole('button',{name:actionName,exact:true});

function renameControls(page:Page) {
  const dialog=page.getByRole('dialog',{name:actionName,exact:true});
  return {
    dialog,
    location:dialog.getByRole('combobox',{name:'Lagerort',exact:true}),
    name:dialog.getByRole('textbox',{name:'Neuer Name',exact:true}),
    save:dialog.getByRole('button',{name:'Namen speichern',exact:true}),
    close:dialog.getByRole('button',{name:'Schließen',exact:true}),
  };
}

function locationPatches(page:Page) {
  const calls:{path:string;data:unknown}[]=[];
  page.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(request.method()==='PATCH' && path.startsWith('/api/v1/locations/')) {
      calls.push({path,data:request.postDataJSON()});
    }
  });
  return calls;
}

async function locationRows(page:Page,resource:string,ids:string[]) {
  const limit=200;
  const matches:AtLocation[]=[];
  for(let offset=0;;offset+=limit) {
    const query=resource==='stock'?'':`?limit=${limit}&offset=${offset}`;
    const rows=await warehouseApi<AtLocation[]>(page,resource+query);
    matches.push(...rows.filter(row=>ids.includes(row.location_id)));
    if(resource==='stock' || rows.length<limit) {
      return matches.sort((first,second)=>JSON.stringify(first).localeCompare(JSON.stringify(second)));
    }
  }
}

async function locationData(page:Page,...ids:string[]) {
  const [stock,reservations,movements]=await Promise.all(
    ['stock','reservations','movements'].map(resource=>locationRows(page,resource,ids)),
  );
  return {stock,reservations,movements};
}

async function movementCsv(page:Page,history:Locator) {
  const pending=page.waitForEvent('download');
  await history.getByRole('button',{name:'CSV herunterladen',exact:true}).click();
  const download=await pending;
  expect(download.suggestedFilename()).toBe('lagerbewegungen.csv');
  return readFile(await download.path(),'utf8');
}

async function openWarehouse(page:Page) {
  await page.goto('/#warehouse');
  await page.reload();
  await expect(page.getByRole('heading',{name:'Projektlager',exact:true})).toBeVisible();
  return {
    stock:panel(page,'Bestand je Lagerort'),
    checkouts:panel(page,'Offene Ausgaben'),
    movements:panel(page,'Lagerbewegungen'),
  };
}

test('Ein Teammitglied benennt einen Lagerort mit Bestand, Reservierung und Bewegungen um',async({page})=>{
  await signIn(page,'noah@example.test');
  expect(await warehouseApi(page,'me')).toMatchObject({role:'member'});
  const fixture=await warehouseFixture(page);
  const {stock,checkouts,movements}=await openWarehouse(page);
  const stockRow=stock.getByRole('row').filter({hasText:fixture.itemName});
  const checkoutRow=checkouts.getByRole('row').filter({hasText:fixture.itemName});
  const movementRows=movements.getByRole('row').filter({hasText:fixture.itemName});
  const trigger=action(stock);
  await expect(stockRow.getByRole('cell')).toHaveText([fixture.itemName,fixture.location.name,'7','2','5']);
  await expect(checkoutRow.locator('[data-label="Lagerort"]')).toHaveText(fixture.location.name);
  await expect(movementRows.locator('[data-label="Lagerort"]')).toHaveText([fixture.location.name,fixture.location.name]);
  await expect(trigger).toBeVisible();
  const stockFilter=stock.getByLabel('Lagerort filtern');
  const movementFilter=movements.getByLabel('Lagerort filtern');
  await stockFilter.selectOption(fixture.location.id);
  await movementFilter.selectOption(fixture.location.id);
  const before=await locationData(page,fixture.location.id,fixture.empty.id);
  expect(before.stock).toEqual([
    {item_id:fixture.item.id,location_id:fixture.location.id,physical:7,reserved:2,free:5},
  ]);
  expect(before.reservations).toMatchObject([
    {id:fixture.booking.id,project_id:fixture.project.id,item_id:fixture.item.id,
      location_id:fixture.location.id,quantity:3,status:'firm',checked_out:1},
  ]);
  expect(before.movements).toEqual(expect.arrayContaining([
    expect.objectContaining({id:fixture.receipt.id,item_id:fixture.item.id,
      location_id:fixture.location.id,quantity:8,action:'receive'}),
    expect.objectContaining({id:fixture.issue.id,project_id:fixture.project.id,item_id:fixture.item.id,
      location_id:fixture.location.id,reservation_id:fixture.booking.id,quantity:1,action:'issue'}),
  ]));
  expect(before.movements).toHaveLength(2);
  const csv=await movementCsv(page,movements);
  expect(csv.split(`;"${fixture.location.name}";`)).toHaveLength(3);

  const calls=locationPatches(page);
  const fields=renameControls(page);
  await trigger.press('Enter');
  await expect(fields.location).toBeFocused();
  await fields.location.selectOption(fixture.location.id);
  await expect(fields.name).toHaveValue(fixture.location.name);
  await page.keyboard.press('Tab');
  await expect(fields.name).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(fields.dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(calls).toEqual([]);

  await trigger.click();
  await fields.location.selectOption(fixture.location.id);
  await fields.name.fill('   ');
  await fields.save.click();
  await expect(fields.name).toHaveAttribute('aria-invalid','true');
  await expect(fields.name).toHaveAccessibleDescription('Gib einen Namen mit 1 bis 160 Zeichen ein.');
  await expect(fields.name).toBeFocused();
  expect(calls).toEqual([]);

  const path='/api/v1/locations/'+fixture.location.id;
  const duplicate=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===path);
  await fields.name.fill(fixture.empty.name);
  await fields.save.click();
  expect((await duplicate).status()).toBe(409);
  await expect(fields.name).toHaveAttribute('aria-invalid','true');
  await expect(fields.name).toHaveAccessibleDescription('Dieser Lagerortname ist bereits vergeben.');
  await expect(fields.name).toBeFocused();
  await expect(fields.location).toHaveValue(fixture.location.id);
  await expect(stockRow.getByRole('cell',{name:fixture.location.name,exact:true})).toBeVisible();
  expect(await warehouseApi(page,'locations/'+fixture.location.id)).toMatchObject(fixture.location);

  const newName='Musterlager Nord '+fixture.suffix;
  const saved=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===path);
  await fields.name.fill(newName);
  await expect(fields.name).not.toHaveAttribute('aria-invalid','true');
  await fields.name.press('Enter');
  expect((await saved).ok()).toBeTruthy();
  await expect(fields.dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  expect(calls).toEqual([
    {path,data:{name:fixture.empty.name}},
    {path,data:{name:newName}},
  ]);
  for(const filter of [stockFilter,movementFilter]) {
    await expect(filter).toHaveValue(fixture.location.id);
    await expect(filter.locator('option:checked')).toHaveText(newName);
  }
  await expect(stockRow.getByRole('cell')).toHaveText([fixture.itemName,newName,'7','2','5']);
  await expect(checkoutRow.locator('[data-label="Lagerort"]')).toHaveText(newName);
  await expect(movementRows.locator('[data-label="Lagerort"]')).toHaveText([newName,newName]);
  await stock.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  const reservation=stock.getByRole('combobox',{name:'Projektreservierung'});
  await expect(reservation.locator(`option[value="${fixture.booking.id}"]`)).toContainText(newName);
  expect(await movementCsv(page,movements)).toBe(csv.replaceAll(`;"${fixture.location.name}";`,`;"${newName}";`));
  expect(await warehouseApi(page,'locations/'+fixture.location.id)).toMatchObject({id:fixture.location.id,name:newName});
  expect(await locationData(page,fixture.location.id,fixture.empty.id)).toEqual(before);
});

for(const {width,height,theme,phone} of [
  {width:1440,height:950,theme:'light',phone:false},
  {width:1440,height:950,theme:'dark',phone:false},
  {width:390,height:844,theme:'light',phone:true},
  {width:390,height:844,theme:'dark',phone:true},
]) {
  test.describe(`Lagerortdialog bei ${width} px im Design ${theme}`,()=>{
    test.use({viewport:{width,height},isMobile:phone,hasTouch:phone});

    test('Leeren Lagerort auswählen, abbrechen und umbenennen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      const suffix=crypto.randomUUID().slice(0,8);
      const empty=await warehouseApi<Location>(page,'locations','POST',{name:'Musterlager Leer '+suffix});
      const {stock}=await openWarehouse(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const trigger=action(stock);
      const fields=renameControls(page);
      const calls=locationPatches(page);
      const newName='Musterlager Reserve '+suffix;
      const filter=stock.getByLabel('Lagerort filtern');
      await filter.selectOption(empty.id);
      await expect(stock.getByText('Kein Bestand für diese Filter.')).toBeVisible();

      await trigger.press('Enter');
      await expect(fields.location).toBeFocused();
      expect(await fields.location.evaluate(element=>element.tagName)).toBe('SELECT');
      await fields.location.selectOption(empty.id);
      await expect(fields.name).toHaveValue(empty.name);
      for(const field of [fields.dialog,fields.close,fields.location,fields.name,fields.save]) {
        await expect(field).toBeInViewport({ratio:1});
      }
      await page.keyboard.press('Tab');
      await expect(fields.name).toBeFocused();
      await fields.name.fill(newName);
      await page.keyboard.press('Tab');
      await expect(fields.save).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(fields.close).toBeFocused();
      await page.keyboard.press('Shift+Tab');
      await expect(fields.save).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(fields.dialog).toBeHidden();
      await expect(trigger).toBeFocused();

      await trigger.click();
      await fields.location.selectOption(empty.id);
      await expect(fields.name).toHaveValue(empty.name);
      await fields.name.fill(newName);
      await fields.close.click();
      await expect(fields.dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      expect(calls).toEqual([]);
      expect(await warehouseApi(page,'locations/'+empty.id)).toMatchObject(empty);

      await trigger.click();
      await fields.location.selectOption(empty.id);
      await fields.name.fill(newName);
      await fields.save.click();
      await expect(fields.dialog).toBeHidden();
      await expect(trigger).toBeFocused();
      expect(calls).toEqual([{path:'/api/v1/locations/'+empty.id,data:{name:newName}}]);
      await expect(filter).toHaveValue(empty.id);
      await expect(filter.locator('option:checked')).toHaveText(newName);
      await expect(stock.getByText('Kein Bestand für diese Filter.')).toBeVisible();
      expect(await warehouseApi(page,'locations/'+empty.id)).toMatchObject({id:empty.id,name:newName});
      expect(await locationData(page,empty.id)).toEqual({stock:[],reservations:[],movements:[]});
    });
  });
}
