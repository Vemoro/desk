import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { project,signIn } from './session';

const action='Ist-Kosten der Auswahl als CSV herunterladen';
const projectName='Musterinstallation';
const emptyProject='Musterauftrag ohne Belege';
const heading='Belegreferenz;Bezeichnung;Quelle;Netto in Euro';
const credit='"GS-M-24";"\'=Montage; ""Korrektur""";"haben-export";-1234,05';
const material='"RE-M-25";"Montagebügel";"haben-export";45,60';
const transport='"RE-26";"Transport Montage";"manual";12,30';
const service='"RE-27";"Wartung";"haben-export";0,00';

async function openControlling(page:Page,name:string) {
  await project(page,name);
  await page.getByRole('link',{name:'Controlling',exact:true}).click();
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Belegbezogene Ist-Kosten',exact:true})});
}

async function start(page:Page) {
  const office={id:'office',name:projectName,stage:'planning'};
  const other={id:'other',name:'Musterbetreuung',stage:'planning'};
  const empty={id:'empty',name:emptyProject,stage:'planning'};
  const pages=[
    [
      {id:'a',project_id:office.id,reference:'GS-M-24',name:'=Montage; "Korrektur"',source:'haben-export',cents:-123405},
      {id:'b',project_id:office.id,reference:'RE-26',name:'Transport Montage',source:'manual',cents:1230},
      {id:'c',project_id:office.id,reference:'RE-27',name:'Wartung',source:'haben-export',cents:0},
      ...Array.from({length:197},(_,index)=>({
        id:'other-'+index,project_id:other.id,reference:'RE-FREMD-'+index,
        name:'Montage Fremdprojekt',source:'haben-export',cents:8900,
      })),
    ],
    [{id:'d',project_id:office.id,reference:'RE-M-25',name:'Montagebügel',source:'haben-export',cents:4560}],
  ];
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[office,other,empty]}));
  await page.route('**/api/v1/lines?*',route=>route.fulfill({json:[]}));
  await page.route('**/api/v1/costs?*',route=>{
    const cursor=new URL(route.request().url()).searchParams.get('cursor');
    expect(['start','other-196']).toContain(cursor);
    return route.fulfill({json:cursor==='start'?pages[0]:pages[1]});
  });
  await signIn(page);
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.click();
  return openControlling(page,projectName);
}

test('Beleg-CSV erhält Projektgrenze, Treffer, Reihenfolge und negative Centbeträge',async({page})=>{
  const panel=await start(page);
  const button=panel.getByRole('button',{name:action,exact:true});
  const search=panel.getByRole('searchbox',{name:'Belege suchen'});
  const source=panel.getByLabel('Kostenquelle filtern');
  const references=panel.locator('tbody tr td:first-child');

  await search.fill('  montage  ');
  await source.selectOption('haben-export');
  await expect(references).toHaveText(['GS-M-24','RE-M-25']);
  await expect(button).toBeEnabled();

  await page.getByRole('link',{name:'Verlauf',exact:true}).focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  const filteredDownload=page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const filtered=await filteredDownload;
  expect(filtered.suggestedFilename()).toBe('ist-kosten.csv');
  expect(await readFile((await filtered.path())!,'utf8')).toBe('\uFEFF'+[heading,credit,material].join('\r\n'));

  await search.clear();
  await source.selectOption('');
  await expect(references).toHaveText(['GS-M-24','RE-M-25','RE-26','RE-27']);
  const fullDownload=page.waitForEvent('download');
  await button.click();
  expect(await readFile((await (await fullDownload).path())!,'utf8')).toBe('\uFEFF'+[heading,credit,material,transport,service].join('\r\n'));

  await search.fill('unbekannter Beleg');
  await expect(panel.getByText('Keine Belege für diese Filter.')).toBeVisible();
  await expect(button).toBeDisabled();
  const empty=await openControlling(page,emptyProject);
  await expect(empty.getByRole('button',{name:action,exact:true})).toBeDisabled();
});

for (const theme of ['light','dark'] as const) {
  test.describe(theme,()=>{
    test.use({viewport:{width:390,height:844},hasTouch:true});

    test('Beleg-CSV lässt sich auf dem Smartphone herunterladen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      const panel=await start(page);
      const button=panel.getByRole('button',{name:action,exact:true});
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ratio:1});
      const download=page.waitForEvent('download');
      await button.tap();
      expect(await readFile((await (await download).path())!,'utf8')).toBe('\uFEFF'+[heading,credit,material,transport,service].join('\r\n'));
    });
  });
}
