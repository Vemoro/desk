import { expect,test,type Page } from '@playwright/test';
import { holdRoute,signIn } from './session';

type Line={id:string;project_id:string;kind:'buy'|'sell';name:string;quantity:number;unit_cents:number};
const label='Positionen aus Projekt übernehmen';
const dialog=(page:Page)=>page.getByRole('dialog',{name:label,exact:true});
const open=(page:Page)=>page.getByRole('button',{name:label,exact:true});
const sourceChoice=(page:Page)=>dialog(page).getByLabel('Quellprojekt');
const save=(page:Page)=>dialog(page).getByRole('button',{name:'Ausgewählte Positionen übernehmen',exact:true});
const picker=(page:Page)=>page.getByRole('dialog',{name:'Quellprojekt wählen',exact:true});

async function chooseSource(page:Page,name:string,mobile=false) {
  if(mobile) await sourceChoice(page).tap();
  else await sourceChoice(page).press('Enter');
  const search=picker(page).getByRole('searchbox',{name:'Einträge suchen'});
  await search.fill(name);
  if(mobile) await picker(page).getByRole('button',{name:new RegExp(name)}).tap();
  else await search.press('Enter');
  await expect(picker(page)).toHaveCount(0);
  await expect(sourceChoice(page)).toBeFocused();
}

async function fixture(page:Page){
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contact=(await (await page.request.get('/api/v1/contacts')).json())[0];
  const suffix=crypto.randomUUID().slice(0,8);
  async function createProject(name:string) {
    const response=await page.request.post('/api/v1/projects',{headers,data:{name:`${name} ${suffix}`,contact_id:contact.id}});
    expect(response.status()).toBe(201);
    return await response.json() as {id:string;name:string};
  }
  async function createLine(project:string,kind:Line['kind'],name:string,quantity:number,unit_cents:number) {
    const response=await page.request.post('/api/v1/lines',{headers,data:{project_id:project,kind,name,quantity,unit_cents}});
    expect(response.status()).toBe(201);
    return await response.json() as Line;
  }
  const [source,target,empty]=await Promise.all([
    createProject('Veranstaltungsbetreuung'),createProject('Neue Büroinstallation'),createProject('Frühere Büroinstallation'),
  ]);
  const first=await createLine(source.id,'buy','Montagematerial',3,725);
  const second=await createLine(source.id,'sell','Anfahrt',1,0);
  const ignored=await createLine(source.id,'sell','Zusätzlicher Aufbau',5,8900);
  const existing=await createLine(target.id,'sell','Einweisung',2,3700);
  await page.goto(`/#projects/${target.id}/planning`);
  await page.reload();
  await expect(page.getByRole('heading',{name:target.name,exact:true})).toBeVisible();
  return {source,target,empty,first,second,ignored,existing,headers};
}

async function targetLines(page:Page,target:string) {
  const lines:Line[]=[];
  let cursor='start';
  for (;;) {
    const response=await page.request.get('/api/v1/lines',{params:{cursor,limit:200,project_id:target}});
    expect(response.status()).toBe(200);
    const pageRows=await response.json() as Line[];
    lines.push(...pageRows);
    if(pageRows.length<200) return lines;
    cursor=pageRows.at(-1)!.id;
  }
}

test.describe('Kalkulationsübernahme am Smartphone',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true});
  test('prüft, bricht ab und übernimmt nur bestätigte Einkaufs- und Verkaufspositionen',async({page})=>{
    const {source,target,empty,existing}=await fixture(page);
    await open(page).press('Enter');
    await expect(sourceChoice(page)).toBeFocused();
    await chooseSource(page,empty.name);
    await expect(dialog(page).getByText('Dieses Projekt hat keine Kalkulationspositionen.')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await sourceChoice(page).press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(open(page)).toBeFocused();
    expect((await targetLines(page,target.id)).map(line=>line.id)).toEqual([existing.id]);

    await open(page).tap();
    await chooseSource(page,source.name,true);
    await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).tap();
    await dialog(page).getByRole('button',{name:'Abbrechen',exact:true}).tap();
    await expect(dialog(page)).toHaveCount(0);
    await expect(open(page)).toBeFocused();
    expect((await targetLines(page,target.id)).map(line=>line.id)).toEqual([existing.id]);

    await open(page).tap();
    await chooseSource(page,source.name,true);
    const buy=dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/});
    const sell=dialog(page).getByRole('checkbox',{name:/Anfahrt Verkauf/});
    await expect(dialog(page).getByText(/Menge 3.*7,25.*21,75/)).toBeVisible();
    await expect(dialog(page).getByText(/Einzelpreis 0,00.*Gesamt 0,00/)).toBeVisible();
    await buy.tap();
    await sell.press('Space');
    await save(page).tap();
    await expect(dialog(page)).toHaveCount(0);
    await expect(open(page)).toBeFocused();
    await expect(page.getByText('2 Positionen übernommen.',{exact:true})).toBeVisible();
    expect((await targetLines(page,target.id)).map(line=>line.name).sort()).toEqual(['Anfahrt','Einweisung','Montagematerial']);
    await page.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).tap();
    const offer=page.getByRole('dialog',{name:'Angebotspositionen',exact:true});
    await expect(offer.getByText('Anfahrt',{exact:true})).toBeVisible();
    await expect(offer.getByText('Einweisung',{exact:true})).toBeVisible();
    await expect(offer.getByText('Montagematerial',{exact:true})).toHaveCount(0);
    await expect(offer.getByText('Zusätzlicher Aufbau',{exact:true})).toHaveCount(0);
  });
});

test('aktualisiert die Vorschau bei Konflikt und wiederholt einen gespeicherten Vorgang ohne Doppelanlage',async({page})=>{
  const {source,target,first,second,existing,headers}=await fixture(page);
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).check();
  await dialog(page).getByRole('checkbox',{name:/Anfahrt Verkauf/}).check();
  expect((await page.request.patch(`/api/v1/lines/${first.id}`,{headers,data:{unit_cents:1890}})).status()).toBe(200);
  await save(page).click();
  await expect(dialog(page).getByText('Die ausgewählten Quellpositionen haben sich geändert. Prüfe die Vorschau erneut.')).toBeVisible();
  expect((await targetLines(page,target.id)).map(line=>line.id)).toEqual([existing.id]);
  await dialog(page).getByRole('button',{name:'Vorschau aktualisieren',exact:true}).click();
  await expect(dialog(page).getByText(/Einzelpreis 18,90/)).toBeVisible();
  await expect(sourceChoice(page)).toBeFocused();
  await expect(save(page)).toBeDisabled();
  await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).check();
  await dialog(page).getByRole('checkbox',{name:/Anfahrt Verkauf/}).check();

  const route=`**/api/v1/projects/${target.id}/calculation/copy`;
  const keys:string[]=[];
  await page.route(route,async current=>{
    keys.push(current.request().headers()['idempotency-key']);
    if(keys.length!==1) return current.continue();
    const saved=await current.fetch();
    expect(saved.status()).toBe(201);
    return current.abort('failed');
  });
  await save(page).click();
  const retry=dialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
  await expect(retry).toBeVisible();
  const saved=await targetLines(page,target.id);
  expect(saved).toHaveLength(3);
  expect((await page.request.delete(`/api/v1/lines/${second.id}`,{headers})).status()).toBe(200);
  await retry.click();
  await expect(dialog(page)).toHaveCount(0);
  expect(keys).toEqual([expect.any(String),keys[0]]);
  expect(await targetLines(page,target.id)).toEqual(saved);
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).check();
  await save(page).click();
  await expect(dialog(page)).toHaveCount(0);
  expect(keys).toHaveLength(3);
  expect(keys[2]).not.toBe(keys[0]);
  expect(await targetLines(page,target.id)).toHaveLength(4);
});

test('Übernahme aus zwei Projekten ändert kopierte Zeilen unabhängig von der Quelle',async({page})=>{
  const {source,target,empty,first,headers}=await fixture(page);
  await open(page).click();
  await chooseSource(page,empty.name);
  await expect(dialog(page).getByText('Dieses Projekt hat keine Kalkulationspositionen.')).toBeVisible();
  const second=await page.request.post('/api/v1/lines',{headers,data:{
    project_id:empty.id,kind:'sell',name:'Versand aus früherer Büroinstallation',quantity:1,unit_cents:4900,
  }});
  expect(second.status()).toBe(201);
  const original=await second.json() as Line;
  await dialog(page).getByRole('button',{name:'Vorschau aktualisieren',exact:true}).click();
  await dialog(page).getByRole('checkbox',{name:/Versand aus früherer Büroinstallation Verkauf/}).check();
  await save(page).click();
  await expect(dialog(page)).toHaveCount(0);
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).check();
  await save(page).click();
  await expect(dialog(page)).toHaveCount(0);
  const targetRows=await targetLines(page,target.id);
  expect(targetRows).toHaveLength(3);
  const copy=targetRows.find(line=>line.name===original.name);
  expect(copy).toBeDefined();
  expect(copy!.id).not.toBe(original.id);
  const row=page.getByRole('row').filter({has:page.getByText(original.name,{exact:true})});
  await row.getByText('Position bearbeiten',{exact:true}).click();
  await row.getByLabel('Einzelpreis netto in Euro').fill('42,00');
  await row.getByRole('button',{name:'Position aktualisieren',exact:true}).click();
  await expect(row.getByText('42,00 €',{exact:true})).toHaveCount(2);
  expect(await (await page.request.get(`/api/v1/lines/${original.id}`)).json()).toMatchObject({unit_cents:4900});
  expect(await (await page.request.get(`/api/v1/lines/${first.id}`)).json()).toMatchObject({unit_cents:725});
});

test('definitive Ablehnung einer zu großen Auswahl lässt den Entwurf bearbeitbar',async({page})=>{
  const {source,target,existing}=await fixture(page);
  await open(page).click();
  await chooseSource(page,source.name);
  const buy=dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/});
  await buy.check();
  await page.route(`**/api/v1/projects/${target.id}/calculation/copy`,route=>route.fulfill({
    status:413,json:{error:'Die Anfrage ist zu groß.'},
  }));
  await save(page).click();
  await expect(dialog(page).getByRole('alert')).toContainText('Die Anfrage ist zu groß.');
  await expect(dialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden'})).toHaveCount(0);
  await buy.uncheck();
  await expect(buy).not.toBeChecked();
  expect((await targetLines(page,target.id)).map(line=>line.id)).toEqual([existing.id]);
});

test('ein Kontowechsel im zweiten Tab legt aus dem alten Dialog keine Position an',async({page,context})=>{
  const {source,target,existing}=await fixture(page);
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/}).check();
  const other=await context.newPage();
  let writes=0;
  page.on('request',request=>{
    if(request.method()==='POST' && request.url().endsWith(`/projects/${target.id}/calculation/copy`)) writes++;
  });
  try {
    await other.goto('/');
    await other.getByRole('button',{name:'Abmelden',exact:true}).click();
    await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await signIn(other,'noah@example.test');
    await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await expect(dialog(page)).toHaveCount(0);
    expect(writes).toBe(0);
    expect((await targetLines(other,target.id)).map(line=>line.id)).toEqual([existing.id]);
  } finally {await other.close();}
});

test('Quellwechsel verwirft den langsamen Abruf und lässt einen neuen Abruf per Tastatur zu',async({page})=>{
  const {source,target,empty,first}=await fixture(page);
  const isSource=(id:string)=>(url:URL)=>url.pathname==='/api/v1/lines' && url.searchParams.get('project_id')===id;
  const requested:string[]=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(url.pathname==='/api/v1/lines' && url.searchParams.get('project_id')!==target.id) requested.push(url.searchParams.get('project_id') ?? '');
  });
  const slow=holdRoute();
  await page.route(isSource(source.id),slow.resolve,{times:1});
  await open(page).press('Enter');
  expect(requested).toEqual([]);
  await chooseSource(page,source.name);
  const request=await slow.request;
  await expect(dialog(page).getByText('Kalkulationspositionen werden geladen …')).toBeVisible();
  await chooseSource(page,empty.name);
  await expect(dialog(page).getByText('Dieses Projekt hat keine Kalkulationspositionen.')).toBeVisible();
  await request.fulfill({json:[first]}).catch(()=>{});
  await expect(dialog(page).getByRole('checkbox',{name:/Montagematerial/})).toHaveCount(0);

  await page.route(isSource(source.id),route=>route.fulfill({status:503}),{times:1});
  await chooseSource(page,source.name);
  await expect(dialog(page).getByText('Die Vorschau konnte nicht aktualisiert werden.')).toBeVisible();
  await dialog(page).getByRole('button',{name:'Vorschau aktualisieren',exact:true}).press('Enter');
  await expect(dialog(page).getByRole('checkbox',{name:/Montagematerial Einkauf/})).toBeVisible();
  await expect(sourceChoice(page)).toBeFocused();
  await sourceChoice(page).press('Escape');
  await expect(open(page)).toBeFocused();
  expect(requested).toEqual([source.id,empty.id,source.id,source.id]);
});
