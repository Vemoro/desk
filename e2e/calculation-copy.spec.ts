import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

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
    createProject('Frühere Büroinstallation'),createProject('Neue Büroinstallation'),createProject('Leeres Projekt'),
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
    const response=await page.request.get('/api/v1/lines',{params:{cursor,limit:200}});
    expect(response.status()).toBe(200);
    const pageRows=await response.json() as Line[];
    lines.push(...pageRows.filter(line=>line.project_id===target));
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
});
