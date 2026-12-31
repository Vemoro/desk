import { test, expect, type Locator, type Page } from '@playwright/test';
import { holdRoute, projectByName, signIn } from './session';

type Entry = {id:string;name:string};

async function create(page:Page,path:string,data:object) {
  const response=await page.request.post('/api/v1/'+path,{
    headers:{Origin:new URL(page.url()).origin},data,
  });
  expect(response.status(),await response.text()).toBe(201);
  return await response.json() as Entry;
}

async function createProject(page:Page) {
  const sample=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const response=await page.request.get('/api/v1/projects/'+sample.id);
  expect(response.ok()).toBe(true);
  const {contact_id}=await response.json() as {contact_id:string};
  return create(page,'projects',{name:'Positionsprüfung '+crypto.randomUUID().slice(0,8),contact_id});
}

function createLine(page:Page,project:Entry,name:string,kind:'buy'|'sell'='buy',unit_cents=1000) {
  return create(page,'lines',{project_id:project.id,name,kind,quantity:2,unit_cents});
}

function calculation(page:Page) {
  return page.getByRole('region',{name:'Kalkulation',exact:true});
}

function lineRow(page:Page,name:string) {
  return calculation(page).getByRole('row').filter({has:page.getByText(name,{exact:true})});
}

async function openCalculation(page:Page,project:Entry) {
  await page.goto('/#projects/'+project.id+'/planning');
  await page.reload();
  await expect(page.getByRole('heading',{name:project.name,exact:true})).toBeVisible();
  await expect(calculation(page)).toBeVisible();
}

function saveButton(row:Locator) {
  return row.getByRole('button',{name:'Position aktualisieren',exact:true});
}

async function editLine(page:Page,line:Entry) {
  const row=lineRow(page,line.name);
  await row.getByText('Position bearbeiten',{exact:true}).press('Enter');
  await expect(saveButton(row)).toBeVisible();
  return row;
}

function requestPath(url:string) {
  return new URL(url).pathname;
}

async function saveLine(page:Page,row:Locator,line:Entry,status=200) {
  const result=page.waitForResponse(response=>
    response.request().method()==='PATCH' && requestPath(response.url())==='/api/v1/lines/'+line.id,
  );
  await saveButton(row).press('Enter');
  const response=await result;
  expect(response.status(),await response.text()).toBe(status);
  return {patch:response.request().postDataJSON(),fields:await response.json()};
}

test('Ein veralteter Verkaufspreis bleibt bis zum bewussten Speichern als Entwurf erhalten',async({page,browser,baseURL})=>{
  await page.setViewportSize({width:390,height:900});
  await signIn(page);
  const project=await createProject(page);
  const line=await createLine(page,project,'Verkauf Montage','sell',10000);
  const second=await browser.newContext({baseURL});
  try {
    const coworker=await second.newPage();
    await signIn(coworker,'noah@example.test');
    await openCalculation(page,project);
    const row=await editLine(page,line);
    const price=row.getByLabel('Einzelpreis netto in Euro');
    await price.fill('110,00');
    const headers={Origin:new URL(page.url()).origin};
    const setPrice=(unit_cents:number)=>coworker.request.patch('/api/v1/lines/'+line.id,{headers,data:{unit_cents}});
    expect((await setPrice(12500)).ok()).toBe(true);
    const held=holdRoute();
    await page.route('**/api/v1/lines/'+line.id,held.resolve,{times:1});
    const result=saveLine(page,row,line,409);
    const route=await held.request;
    const quantity=row.getByLabel('Menge');
    await quantity.focus();
    await route.fulfill({response:await route.fetch()});
    const conflict=await result;
    expect(conflict.patch).toEqual({unit_cents:11000,expected_fields:{unit_cents:10000}});
    expect(conflict.fields).toMatchObject({code:'calculation_fields_conflict',current_fields:{unit_cents:12500}});
    await expect(price).toHaveValue('110,00');
    await expect(row.getByRole('alert')).toContainText('125,00');
    await expect(calculation(page).getByRole('group',{name:'Kalkulationssummen'}).locator('strong').last()).toHaveText('250,00 €');
    const savedPrice=async()=>await (await page.request.get('/api/v1/projects/'+project.id+'/offer-positions')).json();
    expect(await savedPrice()).toEqual([{name:line.name,quantity:2,unit_cents:12500}]);

    const adopt=row.getByRole('button',{name:'Aktuellen Stand als Grundlage verwenden',exact:true});
    await expect(saveButton(row)).toBeDisabled();
    await expect(quantity).toBeFocused();
    await adopt.press('Enter');
    await expect(saveButton(row)).toBeFocused();
    expect(await savedPrice()).toEqual([{name:line.name,quantity:2,unit_cents:12500}]);

    expect((await setPrice(13000)).ok()).toBe(true);
    const repeated=await saveLine(page,row,line,409);
    expect(repeated.patch).toEqual({unit_cents:11000,expected_fields:{unit_cents:12500}});
    await expect(adopt).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(saveButton(row)).toBeFocused();
    await price.fill('100,00');
    const saved=await saveLine(page,row,line);
    expect(saved.patch).toEqual({unit_cents:10000,expected_fields:{unit_cents:13000}});
    expect(await savedPrice()).toEqual([{name:line.name,quantity:2,unit_cents:10000}]);
  } finally { await second.close(); }
});

test('Eine veraltete Löschbestätigung braucht erfolgreich nachgeladene Werte und eine neue Bestätigung',async({page,browser,baseURL})=>{
  await signIn(page);
  const project=await createProject(page);
  const line=await createLine(page,project,'Verkauf Montage','sell',10000);
  const second=await browser.newContext({baseURL});
  try {
    const coworker=await second.newPage();
    await signIn(coworker,'noah@example.test');
    await openCalculation(page,project);
    const row=await editLine(page,line);
    const trigger=row.getByRole('button',{name:'Position entfernen',exact:true});
    const dialog=page.getByRole('dialog',{name:'Kalkulationsposition entfernen'});
    const confirmation=dialog.getByRole('button',{name:'Position entfernen',exact:true});
    await trigger.press('Enter');
    await expect(dialog).toHaveAccessibleDescription(/100,00\s€/);

    const headers={Origin:new URL(page.url()).origin};
    const linePath='/api/v1/lines/'+line.id;
    expect((await coworker.request.patch(linePath,{headers,data:{unit_cents:12500}})).status()).toBe(200);
    const held=holdRoute();
    await page.route('**/api/v1/lines?*',held.resolve,{times:1});

    const removal=()=>page.waitForResponse(response=>response.request().method()==='POST' &&
      requestPath(response.url())===linePath+'/remove');
    const rejected=removal();
    await confirmation.press('Enter');
    expect((await rejected).status()).toBe(409);
    const reload=await held.request;
    await expect(dialog.getByRole('alert')).toContainText('inzwischen geändert');
    await expect(confirmation).toBeDisabled();
    await dialog.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
    await expect(calculation(page)).toBeFocused();
    await expect(trigger).toBeDisabled();
    await reload.fulfill({status:503,json:{error:'Prüfausfall'}});
    const retry=calculation(page).getByRole('button',{name:'Kalkulationspositionen erneut laden',exact:true});
    await expect(retry).toBeVisible();
    await expect(trigger).toBeDisabled();
    await expect(trigger).toHaveAccessibleDescription('Erst nach erfolgreichem Abruf verfügbar.');
    await retry.press('Enter');
    await expect(trigger).toBeEnabled();
    await expect(row.getByRole('cell',{name:'250,00 €',exact:true})).toBeVisible();

    await page.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).press('Enter');
    const offer=page.getByRole('dialog',{name:'Angebotspositionen'});
    await expect(offer.getByText('125,00 €',{exact:true})).toBeVisible();
    await expect(offer.getByText('Netto-Summe')).toContainText('250,00 €');
    await page.keyboard.press('Escape');
    await expect(offer).toBeHidden();

    await trigger.press('Enter');
    await expect(dialog).toHaveAccessibleDescription(/125,00\s€/);
    expect((await coworker.request.patch(linePath,{headers,data:{unit_cents:13000}})).status()).toBe(200);
    const rejectedAgain=removal();
    await confirmation.press('Enter');
    expect((await rejectedAgain).status()).toBe(409);
    await expect(confirmation).toBeDisabled();
    await dialog.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
    await expect(trigger).toBeEnabled();
    await trigger.press('Enter');
    await expect(dialog).toHaveAccessibleDescription(/130,00\s€/);
    const accepted=removal();
    await confirmation.press('Enter');
    expect((await accepted).status()).toBe(200);
    await expect(dialog).toBeHidden();
    await expect(row).toHaveCount(0);
  } finally { await second.close(); }
});

test('Parallele Mengen- und Preisänderungen erreichen Controlling und Angebotsvorschau',async({page,browser,baseURL},info)=>{
  await signIn(page);
  const project=await createProject(page);
  const buy=await createLine(page,project,'Einkauf Material');
  const sell=await createLine(page,project,'Verkauf Montage','sell');
  const second=await browser.newContext({baseURL});
  try {
    const other=await second.newPage();
    await signIn(other,'noah@example.test');
    await Promise.all([openCalculation(page,project),openCalculation(other,project)]);
    for(const line of [buy,sell]) {
      const current=await editLine(page,line);
      const older=await editLine(other,line);
      await expect(older.getByLabel('Menge')).toHaveValue('2');
      await current.getByLabel('Menge').fill('3');
      const quantitySave=await saveLine(page,current,line);
      expect(quantitySave.fields).toMatchObject({quantity:3,unit_cents:1000});
      await older.getByLabel('Einzelpreis netto in Euro').fill('11,00');
      const priceSave=await saveLine(other,older,line);
      await info.attach(line.name,{body:JSON.stringify({quantitySave,priceSave},null,2),contentType:'application/json'});
      expect.soft(priceSave.patch).toEqual({unit_cents:1100,expected_fields:{unit_cents:1000}});
      expect.soft(priceSave.fields).toMatchObject({quantity:3,unit_cents:1100});
    }
    await other.reload();
    const totals=calculation(other).getByRole('group',{name:'Kalkulationssummen'}).locator('strong');
    for(const line of [buy,sell]) {
      const row=lineRow(other,line.name);
      await expect(row.getByRole('cell',{name:'11,00 €',exact:true})).toBeVisible();
      await expect.soft(row.getByRole('cell').nth(2)).toHaveText('3',{timeout:1000});
    }
    await info.attach('Kalkulationssummen',{body:JSON.stringify(await totals.allTextContents()),contentType:'application/json'});
    await expect.soft(totals).toHaveText(['33,00 €','33,00 €'],{timeout:1000});

    await other.getByRole('link',{name:'Controlling',exact:true}).press('Enter');
    const budget=other.locator('.metric').filter({hasText:'Einkauf geplant'}).locator('strong');
    await expect(budget).toBeVisible();
    await info.attach('Controlling',{body:await budget.innerText(),contentType:'text/plain'});
    await expect.soft(budget).toHaveText('33,00 €',{timeout:1000});

    await other.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).press('Enter');
    await other.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).press('Enter');
    const offer=other.getByRole('dialog',{name:'Angebotspositionen',exact:true});
    const sale=offer.getByRole('row').filter({has:other.getByRole('cell',{name:sell.name,exact:true})});
    await expect(sale).toBeVisible();
    await info.attach('Angebotsvorschau',{body:await offer.innerText(),contentType:'text/plain'});
    await expect.soft(sale.getByRole('cell')).toHaveText([sell.name,'3','11,00 €'],{timeout:1000});
    await expect.soft(offer.getByText('Netto-Summe 33,00 €',{exact:true})).toBeVisible({timeout:1000});
    await other.keyboard.press('Escape');
    await expect(offer).toBeHidden();
  } finally {
    await second.close();
  }
});

test('Ein offener Preisentwurf übersteht die Aktualisierung einer anderen Position',async({page,browser,baseURL},info)=>{
  await signIn(page);
  const project=await createProject(page);
  const line=await createLine(page,project,'Einkauf Material');
  const unrelated=await createLine(page,project,'Einkauf Transport');
  const second=await browser.newContext({baseURL});
  try {
    const other=await second.newPage();
    await signIn(other,'noah@example.test');
    await Promise.all([openCalculation(page,project),openCalculation(other,project)]);
    const quantityEditor=await editLine(page,line);
    const priceEditor=await editLine(other,line);
    const price=priceEditor.getByLabel('Einzelpreis netto in Euro');
    await price.fill('11,00');
    await quantityEditor.getByLabel('Menge').fill('3');
    const remote=await saveLine(page,quantityEditor,line);
    expect(remote.fields).toMatchObject({quantity:3,unit_cents:1000});

    const unrelatedEditor=await editLine(other,unrelated);
    await unrelatedEditor.getByLabel('Menge').fill('4');
    const refresh=await saveLine(other,unrelatedEditor,unrelated);
    expect(refresh.fields).toMatchObject({quantity:4});
    await expect(unrelatedEditor.getByRole('cell').nth(2)).toHaveText('4');
    await expect(price).toBeVisible();
    await expect(price).toHaveValue('11,00');
    await expect(priceEditor.getByRole('cell').nth(2)).toHaveText('3');

    const first=await saveLine(other,priceEditor,line);
    await info.attach('Preis-PATCH nach Aktualisierung',{body:JSON.stringify(first,null,2),contentType:'application/json'});
    expect.soft(first.patch).toEqual({unit_cents:1100,expected_fields:{unit_cents:1000}});
    expect.soft(first.fields).toMatchObject({quantity:3,unit_cents:1100});
    await expect(saveButton(priceEditor)).toBeEnabled();

    await priceEditor.getByLabel('Art').selectOption('sell');
    const next=await saveLine(other,priceEditor,line);
    await info.attach('Folge-PATCH im offenen Editor',{body:JSON.stringify(next,null,2),contentType:'application/json'});
    expect.soft(next.patch).toEqual({kind:'sell',expected_fields:{kind:'buy'}});
    expect.soft(next.fields).toMatchObject({kind:'sell',quantity:3,unit_cents:1100});
    await other.reload();
    await expect(lineRow(other,line.name).getByRole('cell').first()).toHaveText('Verkauf');
    await expect.soft(lineRow(other,line.name).getByRole('cell').nth(4)).toHaveText('33,00 €',{timeout:1000});
  } finally {
    await second.close();
  }
});

test('Eine neue Mengenänderung nutzt den inzwischen bestätigten Wert',async({page,browser,baseURL},info)=>{
  await signIn(page);
  const project=await createProject(page);
  const line=await createLine(page,project,'Einkauf Material');
  const unrelated=await createLine(page,project,'Einkauf Transport');
  const second=await browser.newContext({baseURL});
  try {
    const coworker=await second.newPage();
    await signIn(coworker,'noah@example.test');
    await openCalculation(page,project);
    const row=await editLine(page,line);
    const quantity=row.getByLabel('Menge');
    await quantity.fill('3');
    const path='/api/v1/lines/'+line.id;
    const remote=await coworker.request.patch(path,{headers:{Origin:new URL(page.url()).origin},data:{quantity:3}});
    expect(remote.ok()).toBe(true);
    const unrelatedRow=await editLine(page,unrelated);
    await unrelatedRow.getByLabel('Menge').fill('4');
    await saveLine(page,unrelatedRow,unrelated);
    await expect(row.getByRole('cell').nth(2)).toHaveText('3');

    const held=holdRoute();
    await page.route('**'+path,held.resolve,{times:1});
    await row.getByLabel('Einzelpreis netto in Euro').fill('11,00');
    await saveButton(row).press('Enter');
    const priceWrite=await held.request;
    expect(priceWrite.request().postDataJSON()).toEqual({unit_cents:1100,expected_fields:{unit_cents:1000}});
    await quantity.fill('2');
    const response=await priceWrite.fetch();
    expect(response.ok()).toBe(true);
    expect(await response.json()).toMatchObject({quantity:3,unit_cents:1100});
    await priceWrite.fulfill({response});
    await expect(saveButton(row)).toBeEnabled();
    await expect(quantity).toBeFocused();
    await expect(quantity).toHaveValue('2');

    const next=await saveLine(page,row,line);
    await expect(row.getByRole('cell').nth(2)).toHaveText('2');
    await info.attach('Folgespeicherung',{body:JSON.stringify(next,null,2),contentType:'application/json'});
    expect(next.patch).toEqual({quantity:2,expected_fields:{quantity:3}});
    expect(next.fields).toMatchObject({quantity:2,unit_cents:1100});
  } finally {
    await second.close();
  }
});

for(const mobile of [false,true]) {
  for(const theme of ['light','dark'] as const) {
    test('Kalkulationsformular normalisiert und validiert per Tastatur · '+(mobile?'Smartphone':'Desktop')+' '+(theme==='light'?'hell':'dunkel'),async({page})=>{
      if(mobile) await page.setViewportSize({width:375,height:812});
      await signIn(page);
      if(theme==='dark') {
        if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).press('Enter');
        await page.getByRole('button',{name:'Dunkles Design',exact:true}).press('Enter');
      }
      const project=await createProject(page);
      const line=await createLine(page,project,'Einkauf Material','buy',1100);
      await openCalculation(page,project);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const row=await editLine(page,line);
      const button=saveButton(row);
      const price=row.getByLabel('Einzelpreis netto in Euro');
      const patches:unknown[]=[];
      const path='/api/v1/lines/'+line.id;
      page.on('request',request=>{
        if(request.method()==='PATCH' && requestPath(request.url())===path) patches.push(request.postDataJSON());
      });

      await expect(price).toHaveValue('11,00');
      await button.press('Enter');
      await expect(button).toBeEnabled();
      await price.fill('11.00');
      await button.press('Enter');
      await expect(button).toBeEnabled();

      const quantity=row.getByLabel('Menge');
      await quantity.fill('0');
      await button.press('Enter');
      await expect(quantity).toBeFocused();
      await expect(quantity).toHaveAttribute('aria-invalid','true');
      await quantity.fill('2');
      await expect(quantity).not.toHaveAttribute('aria-invalid','true');

      await price.fill('-1');
      const rejected=await saveLine(page,row,line,400);
      expect(rejected.fields).toMatchObject({code:'invalid_input'});
      await expect(page.getByRole('alert')).toContainText('unit_cents');
      await expect(price).toHaveValue('-1');
      await expect(button).toBeEnabled();

      await price.fill('12,00');
      const name='Einkauf Kabel';
      await row.getByLabel('Position',{exact:true}).fill(name);
      const corrected=await saveLine(page,row,line);
      expect(corrected.fields).toMatchObject({name,kind:'buy',quantity:2,unit_cents:1200});
      await expect(lineRow(page,name).getByRole('cell').nth(4)).toHaveText('24,00 €');
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(patches).toEqual([{unit_cents:-100,expected_fields:{unit_cents:1100}},{name,unit_cents:1200,expected_fields:{name:'Einkauf Material',unit_cents:1100}}]);
    });
  }
}
