import { readFile } from 'node:fs/promises';
import { expect,test,type Locator,type Page } from '@playwright/test';
import { chooseObject,signIn } from './session';

const header='Artikelnummer;Artikel;Inventarnummer;Lagerort;Physisch;Reserviert;Frei;Mindestbestand;Fehlmenge zum Mindestbestand';
const high='"KB-01";"Kabelbinder; ""Groß""";"";"Hauptlager";8;3;5;10;2';
const empty='"KB-01";"Kabelbinder; ""Groß""";"";"Werkstatt";0;0;0;5;5';
const reached='"KB-01";"Kabelbinder; ""Groß""";"";"Depot";10;0;10;10;0';
const untracked='"ART-2";"Montagegerät";"\u0027=1+1";"\u0027@Außenlager";1;0;1;;';

async function openStock(page:Page,phone=false) {
  await signIn(page);
  if(phone) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  const link=page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true});
  if(phone) await link.tap();
  else await link.press('Enter');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
  const csv=panel.getByRole('button',{name:'Sichtbaren Bestand als CSV herunterladen',exact:true});
  return {panel,csv};
}

async function download(page:Page,control:Locator,phone=false) {
  const event=page.waitForEvent('download');
  if(phone) await control.tap();
  else await control.press('Enter');
  const file=await event;
  expect(file.suggestedFilename()).toBe('lagerbestand.csv');
  return readFile(await file.path(),'utf8');
}

async function mockStockNames(page:Page) {
  await page.route('**/api/v1/items?*',route=>route.fulfill({json:[
    {id:'binder',name:'Kabelbinder; "Groß"',code:'KB-01',kind:'consumable'},
    {id:'device',name:'Montagegerät',code:'ART-2',kind:'equipment',inventory_number:'=1+1'},
  ]}));
  await page.route('**/api/v1/locations?*',route=>route.fulfill({json:[
    {id:'main',name:'Hauptlager'},{id:'empty',name:'Werkstatt'},{id:'depot',name:'Depot'},{id:'remote',name:'@Außenlager'},
  ]}));
}

function contents(...rows:string[]) {
  return '\uFEFF'+[header,...rows].join('\r\n');
}

for(const variant of [
  {phone:false,theme:'light',viewport:{width:1440,height:950}},
  {phone:true,theme:'dark',viewport:{width:375,height:812}},
]) {
  const {phone,theme,viewport}=variant;
  test.describe(phone?'Bestands-CSV am Smartphone':'Bestands-CSV am Desktop',()=>{
    test.use({viewport,isMobile:phone,hasTouch:phone});
    test('Datei übernimmt sichtbare Zeilen, Reihenfolge und Werte',async({page})=>{
      await page.addInitScript(color=>localStorage.setItem('desk-theme',color),theme);
      await mockStockNames(page);
      let stockReads=0;
      await page.route('**/api/v1/stock',route=>{
        stockReads++;
        return route.fulfill({json:[
          {item_id:'binder',location_id:'empty',physical:0,reserved:0,free:0,minimum:5,below_minimum:true},
          {item_id:'device',location_id:'remote',physical:1,reserved:0,free:1,minimum:null,below_minimum:false},
          {item_id:'binder',location_id:'main',physical:8,reserved:3,free:5,minimum:10,below_minimum:true},
          {item_id:'binder',location_id:'depot',physical:10,reserved:0,free:10,minimum:10,below_minimum:false},
        ]});
      });
      const {panel,csv}=await openStock(page,phone);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const search=panel.getByRole('searchbox',{name:'Bestand suchen'});
      const place=panel.getByRole('combobox',{name:'Lagerort filtern'});
      const availability=panel.getByRole('checkbox',{name:'Nur mit freiem Bestand'});
      const minimum=panel.getByRole('checkbox',{name:'Unter Mindestbestand'});
      await expect(panel.locator('tbody tr')).toHaveCount(4);
      const beforeDownload=stockReads;
      if(!phone) {
        await minimum.focus();
        await page.keyboard.press('Tab');
        await expect(csv).toBeFocused();
      }
      expect(await download(page,csv,phone)).toBe(contents(empty,untracked,high,reached));

      await search.fill('=1+1');
      expect(await download(page,csv,phone)).toBe(contents(untracked));
      await search.fill('Kabelbinder');
      expect(await download(page,csv,phone)).toBe(contents(empty,high,reached));
      await search.fill('KB-01');
      await minimum.check();
      await expect(panel.locator('tbody tr')).toHaveCount(2);
      expect(await download(page,csv,phone)).toBe(contents(empty,high));
      await place.selectOption('empty');
      expect(await download(page,csv,phone)).toBe(contents(empty));
      await availability.check();
      await expect(csv).toBeDisabled();
      await place.selectOption('main');
      expect(await download(page,csv,phone)).toBe(contents(high));
      expect(stockReads).toBe(beforeDownload);
    });
  });
}

test('Bei fehlgeschlagenem Folgeabruf entspricht der Download weiter dem angezeigten Bestand',async({page})=>{
  await mockStockNames(page);
  let attempts=0;
  let quantity=8;
  let failNextRead=false;
  await page.route('**/api/v1/stock',route=>{
    attempts++;
    if(failNextRead) {
      failNextRead=false;
      return route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}});
    }
    return route.fulfill({json:[
      {item_id:'binder',location_id:'main',physical:quantity,reserved:3,free:quantity-3,minimum:10,below_minimum:true},
    ]});
  });
  await page.route('**/api/v1/movements',route=>{
    if(route.request().method()!=='POST') return route.continue();
    quantity=9;
    failNextRead=true;
    return route.fulfill({status:201,json:{id:'musterzugang'}});
  });
  const {panel,csv}=await openStock(page);
  const row=panel.getByRole('row').filter({hasText:'Kabelbinder'});
  await expect(row.locator('[data-label="Physisch"]')).toContainText('8');
  await page.getByRole('button',{name:'Wareneingang erfassen',exact:true}).click();
  const form=panel.getByRole('combobox',{name:'Artikel',exact:true});
  await chooseObject(page,form,'Kabelbinder; "Groß"');
  await panel.getByRole('combobox',{name:'Lagerort',exact:true}).selectOption('main');
  await panel.getByRole('button',{name:'Wareneingang buchen',exact:true}).click();

  await expect(page.getByText('Die Änderung wurde gespeichert. Die Ansicht konnte nicht aktualisiert werden.')).toBeVisible();
  await expect(row.locator('[data-label="Physisch"]')).toContainText('8');
  const beforeDownload=attempts;
  expect(await download(page,csv)).toBe(contents(high));
  expect(attempts).toBe(beforeDownload);
  await page.getByRole('button',{name:'Ansicht aktualisieren',exact:true}).click();
  await expect(row.locator('[data-label="Physisch"]')).toContainText('9');
  expect(await download(page,csv)).toBe(contents(high.replace(';8;3;5;10;2',';9;3;6;10;1')));
});
