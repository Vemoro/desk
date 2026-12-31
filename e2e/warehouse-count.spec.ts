import { readFile } from 'node:fs/promises';
import { expect,test,type Locator,type Page,type Route } from '@playwright/test';
import type { StockCountEntry,StockCountResult,StockCountState } from '../src/server/stock-count-contracts';
import { holdRoute,settleResponse,signIn } from './session';

type Entity={id:string;name:string};

async function warehouseApi<T>(page:Page,path:string,method='GET',data?:object,headers?:Record<string,string>):Promise<T> {
  const response=await page.request.fetch('/api/v1/'+path,{method,data,headers:{Origin:new URL(page.url()).origin,...headers}});
  expect(response.ok(),await response.text()).toBeTruthy();
  return response.json();
}

async function fixture(page:Page) {
  const suffix=crypto.randomUUID().slice(0,8);
  const item=await warehouseApi<Entity>(page,'items','POST',{name:'Kabelbinder '+suffix,code:'KB-'+suffix,kind:'consumable'});
  const device=await warehouseApi<Entity>(page,'items','POST',{
    name:'Einzelgerät '+suffix,code:'MG-'+suffix,kind:'equipment',inventory_number:'INV-'+suffix,
  });
  const empty=await warehouseApi<Entity>(page,'locations','POST',{name:'Werkstatt '+suffix});
  const stocked=await warehouseApi<Entity>(page,'locations','POST',{name:'Hauptlager '+suffix});
  const path=(location:Entity)=>`stock/counts/${item.id}/${location.id}`;
  function receive(location:Entity,quantity:number) {
    return warehouseApi(page,'movements','POST',{action:'receive',item_id:item.id,location_id:location.id,quantity});
  }
  return {item,device,empty,stocked,path,receive};
}

async function openWarehouse(page:Page) {
  await page.goto('/#warehouse');
  await page.reload();
  const stock=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
  const journal=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
  const trigger=stock.getByRole('button',{name:'Bestand abgleichen',exact:true});
  await expect(trigger).toBeVisible();
  const dialog=page.getByRole('dialog',{name:'Bestand abgleichen',exact:true});
  const preview=page.getByRole('dialog',{name:'Zählung bestätigen',exact:true});
  return {stock,journal,trigger,dialog,preview,
    item:dialog.getByRole('combobox',{name:'Artikel',exact:true}),
    location:dialog.getByRole('combobox',{name:'Lagerort',exact:true}),
    quantity:dialog.getByRole('spinbutton',{name:'Gezählte Menge',exact:true}),
    reason:dialog.getByRole('textbox',{name:'Begründung',exact:true}),
    review:dialog.getByRole('button',{name:'Abweichung prüfen',exact:true}),
    confirm:preview.getByRole('button',{name:'Zählung speichern',exact:true}),
  };
}

function activate(button:Locator,phone=false) {
  return phone ? button.tap() : button.press('Enter');
}

async function chooseArticle(page:Page,dialog:Locator,label:string,phone=false) {
  const field=dialog.getByRole('combobox',{name:'Artikel',exact:true});
  await activate(field,phone);
  const picker=page.getByRole('dialog',{name:'Artikel wählen',exact:true});
  const search=picker.getByRole('searchbox',{name:'Einträge suchen'});
  await search.fill(label);
  if(phone) await picker.getByRole('button',{name:new RegExp(label)}).tap();
  else await search.press('Enter');
  await expect(picker).toBeHidden();
  await expect(field).toHaveValue(label);
}

async function openCountHistory(page:Page,ui:Awaited<ReturnType<typeof openWarehouse>>,item:Entity,phone=false) {
  await activate(ui.stock.getByRole('button',{name:'Zählverlauf',exact:true}),phone);
  const history=page.getByRole('dialog',{name:'Zählverlauf',exact:true});
  await chooseArticle(page,history,item.name,phone);
  return history;
}

async function enterCount(page:Page,ui:Awaited<ReturnType<typeof openWarehouse>>,item:Entity,location:Entity,
  amount:number,reason:string,phone=false) {
  await activate(ui.trigger,phone);
  await chooseArticle(page,ui.dialog,item.name,phone);
  await ui.location.selectOption(location.id);
  await ui.quantity.fill(String(amount));
  await ui.reason.fill(reason);
  await activate(ui.review,phone);
  await expect(ui.preview).toBeVisible();
}

for(const {width,height,theme,phone} of [
  {width:1440,height:950,theme:'light',phone:false},
  {width:1440,height:950,theme:'dark',phone:false},
  {width:390,height:844,theme:'light',phone:true},
  {width:390,height:844,theme:'dark',phone:true},
]) {
  test.describe(`Bestandsabgleich bei ${width} px im Design ${theme}`,()=>{
    test.use({viewport:{width,height},isMobile:phone,hasTouch:phone});

    test('Nullzählung und erstmaligen Bestand am Lagerort nachvollziehen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      const {item,empty}=await fixture(page);
      const ui=await openWarehouse(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const stockRow=ui.stock.getByRole('row').filter({hasText:item.name});
      const movement=ui.journal.getByRole('row').filter({hasText:item.name});
      await expect(stockRow).toHaveCount(0);

      await enterCount(page,ui,item,empty,0,'Leeres Fach geprüft',phone);
      await expect(ui.preview.getByRole('button',{name:'Zurück zur Eingabe'})).toBeFocused();
      await expect(ui.preview.getByRole('region')).toContainText('Abweichung: 0');
      await activate(ui.confirm,phone);
      await expect(ui.dialog).toBeHidden();
      await expect(ui.trigger).toBeFocused();
      await expect(stockRow).toHaveCount(0);
      await expect(movement).toHaveCount(0);

      await page.reload();
      const history=page.getByRole('dialog',{name:'Zählverlauf',exact:true});
      await activate(ui.stock.getByRole('button',{name:'Zählverlauf',exact:true}),phone);
      await chooseArticle(page,history,item.name,phone);
      await history.getByRole('combobox',{name:'Lagerort',exact:true}).selectOption(empty.id);
      await expect(history.getByText('Begründung: Leeres Fach geprüft')).toBeVisible();
      await expect(history.getByText('Ohne Lagerbewegung')).toBeVisible();
      await activate(history.getByRole('button',{name:'Schließen',exact:true}),phone);

      await enterCount(page,ui,item,empty,3,'Drei Packungen gefunden',phone);
      const details=ui.preview.getByRole('region');
      await expect(details).toContainText(item.name);
      await expect(details).toContainText(empty.name);
      await expect(details).toContainText('Physischer Buchbestand: 0. Gezählte Menge: 3. Abweichung: +3.');
      await expect(details).toContainText('Begründung: Drei Packungen gefunden');
      await activate(ui.confirm,phone);
      await expect(ui.dialog).toBeHidden();
      await expect(stockRow.locator('[data-label="Physisch"]')).toHaveText('3');
      await expect(movement.getByText('Bestandsabgleich (Zugang)',{exact:true})).toBeVisible();
      await activate(movement.getByRole('button',{name:'Zählung ansehen',exact:true}),phone);
      const entry=page.getByRole('dialog',{name:'Zählung zur Lagerbewegung',exact:true});
      await expect(entry.getByText('Begründung: Drei Packungen gefunden')).toBeVisible();
      await expect(entry.getByText('Mira Muster',{exact:false})).toBeVisible();
      await activate(entry.getByRole('button',{name:'Schließen',exact:true}),phone);
      await expect(movement.getByRole('button',{name:'Zählung ansehen',exact:true})).toBeFocused();
    });

    test('Zählverlauf behält die Seitengrenze bei einer neuen Zählung',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      const {item,empty,stocked,path}=await fixture(page);
      const account=await warehouseApi<Entity>(page,'me');
      async function count(number:number) {
        const state=await warehouseApi<StockCountState>(page,path(stocked));
        await warehouseApi<StockCountResult>(page,path(stocked),'POST',
          {expected_revision:state.revision,counted:0,reason:'Musterzählung '+number},
          {'Desk-Expected-Account':account.id,'Idempotency-Key':crypto.randomUUID()});
      }
      for(let number=1;number<=22;number++) await count(number);

      const ui=await openWarehouse(page);
      const history=await openCountHistory(page,ui,item,phone);
      const location=history.getByRole('combobox',{name:'Lagerort',exact:true});
      const heading=history.getByRole('heading',{name:'Zählungen am gewählten Lagerort'});
      const rows=history.getByRole('listitem');
      const older=history.getByRole('button',{name:'Ältere Zählungen',exact:true});
      const newer=history.getByRole('button',{name:'Neuere Zählungen',exact:true});
      const reason=(number:number)=>history.getByText('Begründung: Musterzählung '+number,{exact:true});

      await location.selectOption(stocked.id);
      await expect(rows).toHaveCount(10);
      await expect(rows.last()).toContainText('Musterzählung 13');
      await count(23);
      await activate(older,phone);
      await expect(heading).toBeFocused();
      await expect(rows.first()).toContainText('Musterzählung 12');
      await expect(reason(13)).toHaveCount(0);
      await activate(older,phone);
      await expect(rows).toHaveCount(2);
      await expect(rows.first()).toContainText('Musterzählung 2');
      await expect(older).toHaveCount(0);
      await activate(newer,phone);
      await expect(rows.first()).toContainText('Musterzählung 12');
      await activate(newer,phone);
      await expect(rows.first()).toContainText('Musterzählung 23');
      await expect(newer).toHaveCount(0);

      await location.selectOption(empty.id);
      await expect(history.getByRole('status')).toContainText('gibt es keine Zählungen');
      await expect(rows).toHaveCount(0);
    });
  });
}

test('Zählverlauf ignoriert verspätete Antworten und erlaubt Wiederholung nach Ladefehler',async({page})=>{
  await signIn(page);
  const {item,empty,stocked,path}=await fixture(page);
  const ui=await openWarehouse(page);
  const history=await openCountHistory(page,ui,item);
  const location=history.getByRole('combobox',{name:'Lagerort',exact:true});
  const first=holdRoute();
  const stale:Route[]=[];
  let failRead=true;
  await page.route('**/api/v1/stock/counts/**/history?*',route=>{
    const routePath=new URL(route.request().url()).pathname;
    if(routePath===`/api/v1/${path(stocked)}/history`) {
      stale.push(route);
      return first.resolve(route);
    }
    if(failRead) return route.fulfill({status:503,json:{error:'Synthetischer Ladefehler'}});
    return route.fulfill({json:[]});
  });
  await location.selectOption(stocked.id);
  await first.request;
  await location.selectOption(empty.id);
  await expect(history.getByRole('alert')).toHaveText('Die Zähldaten konnten nicht geladen werden.');
  await Promise.all(stale.map(route=>settleResponse(page,route,[{
    id:'alter-eintrag',created_at:'2026-01-09T10:00:00Z',physical:0,counted:0,reason:'Verspätete Musterzählung',
  }])));
  await expect(history.getByText('Begründung: Verspätete Musterzählung')).toHaveCount(0);
  await expect(history.getByRole('alert')).toBeVisible();
  failRead=false;
  await activate(history.getByRole('button',{name:'Erneut laden',exact:true}));
  await expect(history.getByRole('status')).toContainText('gibt es keine Zählungen');
});

test('Konflikt erhält den Zählentwurf und verlangt eine neue Vorschau',async({page})=>{
  await signIn(page);
  const {item,device,stocked,path,receive}=await fixture(page);
  await receive(stocked,10);
  const initial=await warehouseApi<StockCountState>(page,path(stocked));
  const account=await warehouseApi<Entity>(page,'me');
  const ui=await openWarehouse(page);

  await activate(ui.trigger);
  await expect(ui.item).toBeFocused();
  await activate(ui.item);
  const picker=page.getByRole('dialog',{name:'Artikel wählen',exact:true});
  await picker.getByRole('searchbox',{name:'Einträge suchen'}).fill(device.name);
  await expect(picker.getByText('Keine passenden Einträge.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(ui.item).toBeFocused();
  await chooseArticle(page,ui.dialog,item.name);
  await ui.location.selectOption(stocked.id);
  await ui.quantity.fill('8.5');
  await activate(ui.review);
  await expect(ui.dialog.getByText('Gib eine ganze Zahl von 0 bis 2.147.483.647 ein.')).toBeVisible();
  await expect(ui.quantity).toBeFocused();
  await ui.quantity.fill('8');
  await activate(ui.review);
  await expect(ui.dialog.getByRole('alert')).toHaveText('Gib eine Begründung ein.');
  await expect(ui.reason).toBeFocused();
  await ui.reason.fill('Regal nachgezählt');
  await activate(ui.review);
  await expect(ui.preview.getByRole('region')).toContainText('Abweichung: -2');

  await receive(stocked,2);
  const response=page.waitForResponse(result=>result.request().method()==='POST'
    && new URL(result.url()).pathname===`/api/v1/${path(stocked)}`);
  await activate(ui.confirm);
  const rejected=await response;
  expect(rejected.status()).toBe(409);
  expect(await rejected.request().headerValue('desk-expected-account')).toBe(account.id);
  expect(rejected.request().postDataJSON()).toEqual({expected_revision:initial.revision,counted:8,reason:'Regal nachgezählt'});
  await expect(ui.dialog.getByRole('alert')).toContainText('Aktueller physischer Buchbestand: 12');
  await expect(ui.quantity).toHaveValue('8');
  await expect(ui.reason).toHaveValue('Regal nachgezählt');
  await expect(ui.review).toBeDisabled();
  const accept=ui.dialog.getByRole('button',{name:'Aktuellen Buchstand übernehmen'});
  await expect(accept).toBeFocused();
  await activate(accept);
  await expect(ui.quantity).toBeFocused();
  await expect(ui.preview).toBeHidden();
  expect(await warehouseApi<StockCountEntry[]>(page,path(stocked)+'/history')).toEqual([]);

  await activate(ui.review);
  await expect(ui.preview.getByRole('region')).toContainText('Physischer Buchbestand: 12. Gezählte Menge: 8. Abweichung: -4');
  await activate(ui.confirm);
  await expect(ui.dialog).toBeHidden();
  expect((await warehouseApi<StockCountState>(page,path(stocked))).physical).toBe(8);
  await expect(ui.journal.getByRole('row').filter({hasText:item.name}).getByText('Bestandsabgleich (Abgang)')).toBeVisible();
  const download=page.waitForEvent('download');
  await ui.journal.getByRole('button',{name:'CSV herunterladen'}).click();
  const csv=await readFile(await (await download).path(),'utf8');
  expect(csv).toContain(['Bestandsabgleich (Abgang)',item.name,stocked.name].map(value=>JSON.stringify(value)).join(';'));
});

test('Verlorene Bestätigung lässt sich nach Neuladen mit demselben Vorgang prüfen',async({page})=>{
  await signIn(page);
  const {item,empty,path}=await fixture(page);
  const account=await warehouseApi<Entity>(page,'me');
  const ui=await openWarehouse(page);
  const requests:{key:string|null;account:string|null;body:unknown;result:StockCountResult}[]=[];
  await page.route(`**/api/v1/${path(empty)}`,async route=>{
    const request=route.request();
    if(request.method()!=='POST') return route.continue();
    const response=await route.fetch();
    expect(response.ok(),await response.text()).toBeTruthy();
    requests.push({key:await request.headerValue('idempotency-key'),account:await request.headerValue('desk-expected-account'),
      body:request.postDataJSON(),result:await response.json()});
    if(requests.length===1) await route.abort('failed');
    else await route.fulfill({response});
  });

  await enterCount(page,ui,item,empty,4,'Erste Zählung mit Antwortverlust');
  await activate(ui.confirm);
  const retry=ui.dialog.getByRole('button',{name:'Zählung erneut senden',exact:true});
  await expect(retry).toBeFocused();
  expect(requests).toHaveLength(1);
  expect(requests[0].key).toBeTruthy();
  expect(requests[0].account).toBe(account.id);
  await page.reload();
  await activate(ui.trigger);
  await expect(ui.dialog).toContainText('Erste Zählung mit Antwortverlust');
  await activate(retry);
  await expect(ui.dialog).toBeHidden();
  expect(requests).toEqual([requests[0],requests[0]]);
  expect(await warehouseApi<StockCountEntry[]>(page,path(empty)+'/history')).toEqual([
    expect.objectContaining({id:requests[0].result.id,movement_id:requests[0].result.movement_id,counted:4}),
  ]);
});

test('Verspäteter Buchstand gibt den neu gewählten Lagerort nicht frei',async({page})=>{
  await signIn(page);
  const {item,empty,stocked,path,receive}=await fixture(page);
  await receive(stocked,6);
  const old=await warehouseApi<StockCountState>(page,path(empty));
  const latest=await warehouseApi<StockCountState>(page,path(stocked));
  const ui=await openWarehouse(page);
  const previousRead=holdRoute();
  const currentRead=holdRoute();
  await page.route('**/api/v1/stock/counts/**',route=>{
    if(route.request().method()!=='GET') return route.continue();
    const requestPath=new URL(route.request().url()).pathname;
    if(requestPath===`/api/v1/${path(empty)}`) return previousRead.resolve(route);
    if(requestPath===`/api/v1/${path(stocked)}`) return currentRead.resolve(route);
    return route.continue();
  });
  await activate(ui.trigger);
  await chooseArticle(page,ui.dialog,item.name);
  await ui.location.selectOption(empty.id);
  const previous=await previousRead.request;
  await ui.location.selectOption(stocked.id);
  const current=await currentRead.request;
  await settleResponse(page,previous,old);
  await expect(ui.quantity).toBeDisabled();
  await expect(ui.review).toBeDisabled();
  await settleResponse(page,current,latest);
  await expect(ui.dialog.getByRole('status')).toHaveText('Physischer Buchbestand: 6');
  await expect(ui.quantity).toBeEnabled();
});


test('Abgelehntes Wiederholen gibt die Zählung zur Bearbeitung frei',async({page})=>{
  await signIn(page);
  const {item,stocked,path,receive}=await fixture(page);
  await receive(stocked,10);
  const initial=await warehouseApi<StockCountState>(page,path(stocked));
  const contact=await warehouseApi<Entity>(page,'contacts','POST',{name:'Muster Auftragsservice'});
  const project=await warehouseApi<Entity>(page,'projects','POST',{name:'Muster Büroinstallation',contact_id:contact.id,offer_ref:'ANG-'+crypto.randomUUID()});
  for(const stage of ['planning','offered','confirmed']) {
    await warehouseApi(page,'projects/'+project.id+'/stage','PATCH',{stage});
  }
  const ui=await openWarehouse(page);
  let interrupted=false;
  await page.route('**/api/v1/'+path(stocked),async route=>{
    if(route.request().method()==='POST' && !interrupted) {
      interrupted=true;
      return route.abort('failed');
    }
    await route.continue();
  });
  await enterCount(page,ui,item,stocked,4,'Fach nachgezählt');
  await activate(ui.confirm);
  const retry=ui.dialog.getByRole('button',{name:'Zählung erneut senden',exact:true});
  await expect(retry).toBeFocused();
  const booking=await warehouseApi<Entity>(page,'reservations','POST',{
    project_id:project.id,item_id:item.id,location_id:stocked.id,quantity:8,
    starts_at:'2097-07-12T10:00:00Z',ends_at:'2097-07-12T12:00:00Z',
  });
  await warehouseApi(page,'reservations/'+booking.id,'PATCH',{status:'firm'});
  expect(await warehouseApi<StockCountState>(page,path(stocked))).toEqual(initial);
  await activate(retry);
  await expect(ui.dialog.getByRole('alert')).toContainText('feste Reservierung ungedeckt');
  await expect(retry).toBeHidden();
  await expect(ui.quantity).toHaveValue('4');
  await expect(ui.reason).toHaveValue('Fach nachgezählt');
  expect(await warehouseApi<StockCountEntry[]>(page,path(stocked)+'/history')).toEqual([]);

  await ui.quantity.fill('8');
  await activate(ui.review);
  await activate(ui.confirm);
  await expect(ui.dialog).toBeHidden();
  expect((await warehouseApi<StockCountState>(page,path(stocked))).physical).toBe(8);
});
