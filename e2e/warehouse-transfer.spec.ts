import { readFile } from 'node:fs/promises';
import { expect,test } from '@playwright/test';
import { chooseObject,signIn } from './session';

test('Umlagerung nach verlorener Antwort erneut senden und im gefilterten Journal nachvollziehen',async({page})=>{
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const origin=new URL(page.url()).origin;
  async function create(path:string,data:object) {
    const response=await page.request.post('/api/v1/'+path,{data,headers:{Origin:origin}});
    expect(response.ok(),await response.text()).toBeTruthy();
    return response.json();
  }
  const source=await create('locations',{name:'Quelllager '+suffix});
  const destination=await create('locations',{name:'Ziellager '+suffix});
  const itemName='Muster Umlagerung '+suffix;
  const item=await create('items',{name:itemName,code:'UT-'+suffix,kind:'consumable'});
  await create('movements',{action:'receive',item_id:item.id,location_id:source.id,quantity:4});

  await page.reload();
  const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
  await navigation.getByRole('button',{name:'Projektlager',exact:true}).click();
  await page.getByText('Bestand umlagern',{exact:true}).press('Enter');
  const article=page.getByRole('combobox',{name:'Artikel für Umlagerung',exact:true});
  await chooseObject(page,article,itemName);
  const from=page.getByLabel('Quelllager',{exact:true});
  const to=page.getByLabel('Ziellager',{exact:true});
  const amount=page.getByLabel('Umlagerungsmenge');
  const save=page.getByRole('button',{name:'Umlagerung buchen'});
  const retry=page.getByRole('button',{name:'Letzten Vorgang erneut senden'});
  await from.selectOption(source.id);
  await to.selectOption(source.id);
  await save.press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Quell- und Ziellager müssen verschieden sein.');
  await expect(from).toHaveValue(source.id);
  await expect(to).toHaveValue(source.id);
  await expect(retry).toHaveCount(0);

  const attempts:{key:string;account:string;body:unknown;result:unknown}[]=[];
  await page.route('**/api/v1/stock/transfers',async route=>{
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    const headers=route.request().headers();
    attempts.push({key:headers['idempotency-key'],account:headers['desk-expected-account'],
      body:route.request().postDataJSON(),result:await response.json()});
    if (attempts.length===1) await route.abort('failed');
    else await route.fulfill({response});
  });
  await to.selectOption(destination.id);
  await amount.fill('3');
  await save.click();
  await expect(retry).toBeVisible();

  await navigation.getByRole('button',{name:'Übersicht',exact:true}).click();
  await navigation.getByRole('button',{name:'Projektlager',exact:true}).click();
  await expect(retry).toBeVisible();
  await page.reload();
  await expect(retry).toBeVisible();
  await expect(from).toHaveValue(source.id);
  await expect(to).toHaveValue(destination.id);
  await expect(amount).toHaveValue('3');
  await retry.click();
  await expect(page.getByText('Umlagerung gebucht.',{exact:true})).toBeVisible();
  expect(attempts).toHaveLength(2);
  expect(attempts[0].key).toBeTruthy();
  expect(attempts[0].account).toBeTruthy();
  expect(attempts[1]).toEqual(attempts[0]);

  const stock=page.locator('section').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
  const sourceStock=stock.getByRole('row').filter({hasText:itemName}).filter({hasText:source.name});
  const destinationStock=stock.getByRole('row').filter({hasText:itemName}).filter({hasText:destination.name});
  await expect(sourceStock.getByRole('cell').nth(2)).toHaveText('1');
  await expect(destinationStock.getByRole('cell').nth(2)).toHaveText('3');

  const ledger=page.locator('section').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
  await ledger.getByLabel('Lagerbewegungen suchen').fill(itemName);
  const outgoing=ledger.getByRole('row').filter({hasText:'Umlagerung (Abgang)'});
  const incoming=ledger.getByRole('row').filter({hasText:'Umlagerung (Zugang)'});
  await expect(outgoing).toHaveCount(1);
  await expect(incoming).toHaveCount(1);
  const downloaded=page.waitForEvent('download');
  await ledger.getByRole('button',{name:'CSV herunterladen'}).click();
  const csv=await readFile((await (await downloaded).path())!,'utf8');
  expect(csv.startsWith('\uFEFFZeitpunkt (UTC);Bewegung;Artikel;Lagerort;Projekt;Menge;Lieferschein;Erfasst durch\r\n')).toBe(true);
  expect(csv).toContain('"Umlagerung (Abgang)";"'+itemName+'";"'+source.name+'";"–";3;"–"');
  expect(csv).toContain('"Umlagerung (Zugang)";"'+itemName+'";"'+destination.name+'";"–";3;"–"');

  await ledger.getByLabel('Lagerort filtern').selectOption(source.id);
  await expect(outgoing).toContainText('Nach '+destination.name);
  await expect(incoming).toHaveCount(0);
  await ledger.getByLabel('Lagerort filtern').selectOption(destination.id);
  await expect(incoming).toContainText('Aus '+source.name);
  await expect(outgoing).toHaveCount(0);
});
