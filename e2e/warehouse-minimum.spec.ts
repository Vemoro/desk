import { expect,test,type Locator,type Page } from '@playwright/test';
import { holdRoute,settleResponse,signIn } from './session';

type Entity={id:string;name:string};
type Minimum={minimum:number|null;revision:string|null};
const dialogTitle='Mindestbestand bearbeiten';

async function warehouseApi<T>(page:Page,path:string,method='GET',data?:object):Promise<T> {
  const response=await page.request.fetch('/api/v1/'+path,{method,data,headers:{Origin:new URL(page.url()).origin}});
  expect(response.ok(),await response.text()).toBeTruthy();
  return response.json();
}

async function fixture(page:Page) {
  const suffix=crypto.randomUUID().slice(0,8);
  const code='KB-'+suffix;
  const item=await warehouseApi<Entity>(page,'items','POST',{name:'Kabelbinder '+suffix,code,kind:'consumable'});
  const device=await warehouseApi<Entity>(page,'items','POST',{
    name:'Einzelgerät '+suffix,code:'MG-'+suffix,kind:'equipment',inventory_number:'INV-'+suffix,
  });
  const empty=await warehouseApi<Entity>(page,'locations','POST',{name:'Werkstatt '+suffix});
  const stocked=await warehouseApi<Entity>(page,'locations','POST',{name:'Hauptlager '+suffix});
  await warehouseApi(page,'movements','POST',{action:'receive',item_id:item.id,location_id:stocked.id,quantity:5});
  return {item,device,code,empty,stocked};
}

async function openWarehouse(page:Page) {
  await page.goto('/#warehouse');
  await page.reload();
  const stock=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
  const trigger=stock.getByRole('button',{name:dialogTitle,exact:true});
  await expect(trigger).toBeVisible();
  const dialog=page.getByRole('dialog',{name:dialogTitle,exact:true});
  return {stock,trigger,dialog,
    item:dialog.getByRole('combobox',{name:'Artikel',exact:true}),
    location:dialog.getByRole('combobox',{name:'Lagerort',exact:true}),
    amount:dialog.getByRole('spinbutton',{name:'Mindestbestand in Einheiten',exact:true}),
    save:dialog.getByRole('button',{name:'Mindestbestand speichern',exact:true}),
    remove:dialog.getByRole('button',{name:'Mindestbestand entfernen',exact:true}),
  };
}

async function chooseArticle(page:Page,control:Locator,label:string,phone:boolean) {
  if(phone) await control.tap();
  else await control.press('Enter');
  const picker=page.getByRole('dialog',{name:'Artikel wählen',exact:true});
  const search=picker.getByRole('searchbox',{name:'Einträge suchen'});
  await search.fill(label);
  if(phone) await picker.getByRole('button',{name:new RegExp(label)}).tap();
  else await search.press('Enter');
  await expect(picker).toBeHidden();
  await expect(control).toHaveValue(label);
}

for(const {width,height,theme,phone} of [
  {width:1440,height:950,theme:'light',phone:false},
  {width:1440,height:950,theme:'dark',phone:false},
  {width:390,height:844,theme:'light',phone:true},
  {width:390,height:844,theme:'dark',phone:true},
]) {
  test.describe(`Mindestbestand bei ${width} px im Design ${theme}`,()=>{
    test.use({viewport:{width,height},isMobile:phone,hasTouch:phone});

    test('Mindestbestand am leeren Lagerort setzen, filtern und entfernen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      const {item,code,empty,stocked}=await fixture(page);
      const ui=await openWarehouse(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const activate=(button:Locator)=>phone ? button.tap() : button.press('Enter');
      const search=ui.stock.getByRole('searchbox',{name:'Bestand suchen'});
      const place=ui.stock.getByLabel('Lagerort filtern');
      const below=ui.stock.getByRole('checkbox',{name:'Unter Mindestbestand',exact:true});
      const free=ui.stock.getByRole('checkbox',{name:'Nur mit freiem Bestand',exact:true});
      const rows=ui.stock.getByRole('row').filter({hasText:item.name});
      const emptyRow=rows.filter({hasText:empty.name});
      await expect(emptyRow).toHaveCount(0);

      await activate(ui.trigger);
      await expect(ui.item).toBeFocused();
      await chooseArticle(page,ui.item,item.name,phone);
      await ui.location.selectOption(empty.id);
      await expect(ui.amount).toBeEnabled();
      await expect(ui.remove).toHaveCount(0);
      await ui.amount.fill('1.5');
      await activate(ui.save);
      await expect(ui.dialog.getByRole('alert')).toHaveText('Gib eine ganze Zahl von 1 bis 1.000.000 ein.');
      await expect(ui.amount).toBeFocused();
      await ui.amount.fill('5');
      if(!phone) {
        await page.keyboard.press('Tab');
        await expect(ui.save).toBeFocused();
      }
      await activate(ui.save);
      await expect(ui.dialog).toBeHidden();
      await expect(ui.trigger).toBeFocused();
      const emptyPhysical=emptyRow.locator('[data-label="Physisch"]');
      await expect(emptyPhysical).toHaveText(/^0/);
      await expect(emptyPhysical.getByText('Mindestbestand: 5',{exact:true})).toBeVisible();
      await expect(emptyPhysical.getByText('Unter Mindestbestand',{exact:true})).toBeVisible();
      await expect(rows.filter({hasText:stocked.name}).locator('[data-label="Physisch"]')).toHaveText('5');

      await page.reload();
      await expect(emptyRow.getByText('Unter Mindestbestand',{exact:true})).toBeVisible();
      await search.fill(code);
      await place.selectOption(empty.id);
      if(phone) await below.tap();
      else await below.press('Space');
      await expect(rows).toHaveCount(1);
      await expect(emptyRow).toBeVisible();
      if(phone) await free.tap();
      else await free.press('Space');
      await expect(emptyRow).toHaveCount(0);
      await expect(ui.stock.getByText('Kein Bestand für diese Filter.')).toBeVisible();
      await activate(ui.stock.getByRole('button',{name:'Filter zurücksetzen',exact:true}));
      await expect(search).toHaveValue('');
      await expect(place).toHaveValue('');
      await expect(below).not.toBeChecked();
      await expect(free).not.toBeChecked();
      await expect(search).toBeFocused();
      await expect(rows).toHaveCount(2);

      await activate(ui.trigger);
      await chooseArticle(page,ui.item,item.name,phone);
      await ui.location.selectOption(empty.id);
      await expect(ui.amount).toHaveValue('5');
      await activate(ui.remove);
      await expect(ui.dialog).toBeHidden();
      await expect(emptyRow).toHaveCount(0);
      await expect(rows).toHaveCount(1);
    });
  });
}

test('Mindestbestandskonflikt erhält den Entwurf und verlangt die Übernahme des aktuellen Stands',async({page})=>{
  await signIn(page);
  const {item,device,stocked}=await fixture(page);
  const account=await warehouseApi<{id:string}>(page,'me');
  const path=`stock/minimums/${item.id}/${stocked.id}`;
  const first=await warehouseApi<Minimum>(page,path,'PATCH',{minimum:5,expected_revision:null});
  const ui=await openWarehouse(page);
  const stockRow=ui.stock.getByRole('row').filter({hasText:item.name}).filter({hasText:stocked.name});
  await expect(stockRow.getByText('Mindestbestand: 5',{exact:true})).toBeVisible();
  await expect(stockRow.getByText('Unter Mindestbestand',{exact:true})).toHaveCount(0);

  await ui.trigger.press('Enter');
  await ui.item.press('Enter');
  const picker=page.getByRole('dialog',{name:'Artikel wählen',exact:true});
  await picker.getByRole('searchbox',{name:'Einträge suchen'}).fill(device.name);
  await expect(picker.getByText('Keine passenden Einträge.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ui.dialog).toBeVisible();
  await chooseArticle(page,ui.item,item.name,false);
  await ui.location.selectOption(stocked.id);
  await expect(ui.amount).toHaveValue('5');
  await ui.amount.fill('8');

  const latest=await warehouseApi<Minimum>(page,path,'PATCH',{minimum:6,expected_revision:first.revision});
  const pending=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===`/api/v1/${path}`);
  await ui.save.press('Enter');
  const rejected=await pending;
  expect(rejected.status()).toBe(409);
  expect(await rejected.request().headerValue('desk-expected-account')).toBe(account.id);
  expect(rejected.request().postDataJSON()).toEqual({minimum:8,expected_revision:first.revision});
  await expect(ui.dialog.getByRole('alert')).toContainText('Aktueller Stand: 6');
  await expect(ui.amount).toHaveValue('8');
  await expect(ui.save).toBeDisabled();
  await expect(ui.remove).toBeDisabled();
  const accept=ui.dialog.getByRole('button',{name:'Aktuellen Stand übernehmen',exact:true});
  await expect(accept).toBeFocused();
  expect(await warehouseApi<Minimum>(page,path)).toEqual(latest);

  await page.keyboard.press('Enter');
  await expect(ui.amount).toBeFocused();
  await expect(ui.amount).toHaveValue('8');
  expect(await warehouseApi<Minimum>(page,path)).toEqual(latest);
  await ui.save.press('Enter');
  await expect(ui.dialog).toBeHidden();
  await expect(stockRow.getByText('Mindestbestand: 8',{exact:true})).toBeVisible();
  await expect(stockRow.getByText('Unter Mindestbestand',{exact:true})).toBeVisible();

  await ui.trigger.press('Enter');
  await chooseArticle(page,ui.item,item.name,false);
  await ui.location.selectOption(stocked.id);
  await expect(ui.amount).toHaveValue('8');
  await ui.remove.press('Enter');
  await expect(ui.dialog).toBeHidden();
  await expect(stockRow.locator('[data-label="Physisch"]')).toHaveText('5');
  const journal=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
  await expect(journal.getByRole('row').filter({hasText:item.name})).toHaveCount(1);
});

test('Ein später Abruf vom vorherigen Lagerort gibt keine Eingabe am neu gewählten Ort frei',async({page})=>{
  await signIn(page);
  const {item,empty,stocked}=await fixture(page);
  const path=(location:Entity)=>`stock/minimums/${item.id}/${location.id}`;
  const old=await warehouseApi<Minimum>(page,path(empty),'PATCH',{minimum:3,expected_revision:null});
  const latest=await warehouseApi<Minimum>(page,path(stocked),'PATCH',{minimum:7,expected_revision:null});
  const ui=await openWarehouse(page);
  const previousRead=holdRoute();
  const currentRead=holdRoute();
  await page.route('**/api/v1/stock/minimums/**',route=>{
    if(route.request().method()!=='GET') return route.continue();
    const requestPath=new URL(route.request().url()).pathname;
    if(requestPath===`/api/v1/${path(empty)}`) return previousRead.resolve(route);
    if(requestPath===`/api/v1/${path(stocked)}`) return currentRead.resolve(route);
    return route.continue();
  });

  await ui.trigger.press('Enter');
  await chooseArticle(page,ui.item,item.name,false);
  await ui.location.selectOption(empty.id);
  const pendingPrevious=await previousRead.request;
  await ui.location.selectOption(stocked.id);
  const pendingCurrent=await currentRead.request;
  await settleResponse(page,pendingPrevious,old);
  await expect(ui.amount).toHaveValue('');
  await expect(ui.amount).toBeDisabled();
  await expect(ui.save).toBeDisabled();
  await expect(ui.remove).toHaveCount(0);

  await settleResponse(page,pendingCurrent,latest);
  await expect(ui.amount).toHaveValue('7');
  await ui.amount.fill('8');
  const pendingWrite=page.waitForRequest(request=>request.method()==='PATCH' && new URL(request.url()).pathname===`/api/v1/${path(stocked)}`);
  await ui.save.press('Enter');
  expect((await pendingWrite).postDataJSON()).toEqual({minimum:8,expected_revision:latest.revision});
  await expect(ui.dialog).toBeHidden();
  expect(await warehouseApi<Minimum>(page,path(empty))).toEqual(old);
});
