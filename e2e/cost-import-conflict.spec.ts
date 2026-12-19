import { expect,test,type Locator,type Page,type Response } from '@playwright/test';
import { signIn } from './session';

type CostData={reference:string;name:string;cents:number;cost_center:string};

const source='haben-export';
const legacyPath='/api/v1/costs';
const checkedPath=legacyPath+'/import/checked';

function waitForImport(page:Page):Promise<Response> {
  return page.waitForResponse(response=>response.request().method()==='POST'
    && [legacyPath,checkedPath].includes(new URL(response.url()).pathname));
}

async function writeCosts(page:Page,...entries:CostData[]) {
  const response=await page.request.post(legacyPath,{
    headers:{Origin:new URL(page.url()).origin},
    data:{entries:entries.map(entry=>({...entry,source}))},
  });
  expect(response.status(),await response.text()).toBe(201);
}

async function savedCosts(page:Page,references:string[]) {
  const response=await page.request.get(legacyPath+'?limit=200');
  expect(response.ok()).toBe(true);
  const rows=await response.json() as (CostData & {source:string})[];
  return Object.fromEntries(rows.filter(row=>row.source===source && references.includes(row.reference))
    .map(({reference,name,cents,cost_center})=>[reference,{reference,name,cents,cost_center}]));
}

async function openImport(page:Page,mobile=false) {
  const costs=page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true});
  const expand=page.getByText('Kosten aus CSV übernehmen',{exact:true});
  if(mobile) {
    await page.getByRole('button',{name:'Menü',exact:true}).tap();
    await costs.tap();
    await expand.tap();
  } else {
    await costs.click();
    await expand.click();
  }
  return {
    csvInput:page.getByRole('textbox',{name:'CSV-Inhalt',exact:true}),
    inspect:page.getByRole('button',{name:'CSV prüfen',exact:true}),
    preview:page.getByRole('region',{name:'Importvorschau',exact:true}),
    inspectAgain:page.getByRole('button',{name:'CSV erneut prüfen',exact:true}),
  };
}

function comparisonCells(page:Page,preview:Locator,reference:string) {
  const table=preview.getByRole('table').filter({has:page.getByRole('columnheader',{name:'Gespeichert',exact:true})});
  const row=table.getByRole('row').filter({has:page.getByText(reference,{exact:true})});
  const cells=row.getByRole('cell');
  return {line:cells.nth(0),saved:cells.nth(2),proposed:cells.nth(3)};
}

test('Eine neue CSV-Vorschau findet den Beleg trotz einer verschobenen Kostenseite',async({page})=>{
  await signIn(page);
  const reference='CSV-SEITE-'+crypto.randomUUID();
  const initial={reference,name:'Beleg an der Seitengrenze',cents:1200,cost_center:''};
  await writeCosts(page,initial);
  const {csvInput,inspect,preview,inspectAgain}=await openImport(page);
  await csvInput.fill('reference;name;amount\n'+reference+';Vorschlag;20,00');
  await inspect.click();
  await expect(preview.getByRole('row').filter({hasText:reference})).toContainText('Aktualisierung');
  await writeCosts(page,{...initial,cents:3000});
  await preview.getByRole('button',{name:'1 gültige Zeile übernehmen',exact:true}).click();
  const comparison=comparisonCells(page,preview,reference);
  await expect(comparison.saved).toContainText('30,00');
  const globalCosts=page.getByRole('table').filter({has:page.getByRole('columnheader',{name:'Projektzuordnung',exact:true})});
  await expect(globalCosts.getByRole('row').filter({hasText:reference})).toContainText('30,00');
  await writeCosts(page,{...initial,cents:4500});

  // Die allgemeine Belegliste enthält den gespeicherten Beleg nicht. Die Vorschau liest ihn direkt.
  const beforeShift=Array.from({length:200},(_,index)=>({id:String(index),source:'demo',reference:'SEITE-'+index,
    name:'Vorsortierter Musterbeleg '+index,cents:100,cost_center:'',project_id:null}));
  await page.route(url=>url.pathname===legacyPath && url.searchParams.has('cursor'),route=>route.fulfill({
    json:new URL(route.request().url()).searchParams.get('cursor')==='start' ? beforeShift : [],
  }));
  await inspectAgain.click();
  await expect(preview.getByRole('heading',{name:'Importvorschau aktualisiert',exact:true})).toBeVisible();
  await expect(comparison.saved).toContainText('45,00');
  await expect(comparison.proposed).toContainText('20,00');
});

test('Eine veraltete CSV-Vorschau überschreibt keinen Beleg und lässt sich per Tastatur neu prüfen',async({page,browser,baseURL})=>{
  await signIn(page);
  const otherContext=await browser.newContext({baseURL});
  try {
    const other=await otherContext.newPage();
    await signIn(other,'noah@example.test');
    const reference='CSV-'+crypto.randomUUID();
    const initial={reference,name:'Transport vorher',cents:1200,cost_center:'K-VORHER'};
    const proposed={reference,name:'Transport laut CSV',cents:2000,cost_center:'K-CSV'};
    const concurrent={reference,name:'Transport neu erfasst',cents:3000,cost_center:'K-NEU'};
    const latest={reference,name:'Transport nochmals geändert',cents:4500,cost_center:'K-AKTUELL'};
    const otherEntry={reference:reference+'-MATERIAL',name:'Material vorher',cents:500,cost_center:'K-MATERIAL'};
    const proposedOther={...otherEntry,name:'Material laut CSV',cents:600};
    const invalidReference=reference+'-FEHLER';
    const references=[reference,otherEntry.reference,invalidReference];
    const csv=[
      'reference;name;amount;cost_center',
      invalidReference+';Ungültige Auslage;falsch;',
      [reference,proposed.name,'20,00',proposed.cost_center].join(';'),
      [otherEntry.reference,proposedOther.name,'6,00',proposedOther.cost_center].join(';'),
    ].join('\n');

    await writeCosts(other,initial,otherEntry);
    const {csvInput,inspect,preview,inspectAgain}=await openImport(page);
    await csvInput.fill(csv);
    await inspect.press('Enter');
    await expect(preview.getByRole('status')).toContainText('2 gültige und 1 fehlerhafte Zeilen');
    const confirm=preview.getByRole('button',{name:'2 gültige Zeilen übernehmen',exact:true});
    await expect(confirm).toBeEnabled();
    await writeCosts(other,concurrent);
    expect(await savedCosts(other,references)).toEqual({[reference]:concurrent,[otherEntry.reference]:otherEntry});

    const rejection=waitForImport(page);
    await confirm.press('Enter');
    const rejected=await rejection;
    expect(await savedCosts(other,references),`CSV-Übernahme antwortete mit HTTP ${rejected.status()}`)
      .toEqual({[reference]:concurrent,[otherEntry.reference]:otherEntry});
    expect(new URL(rejected.url()).pathname).toBe(checkedPath);
    expect(rejected.status()).toBe(409);
    expect(await rejected.json()).toMatchObject({code:'cost_import_conflict'});

    await expect(preview.getByRole('alert')).toContainText('Desk hat keine Zeile übernommen.');
    await expect(preview.getByRole('heading',{name:'Import erneut prüfen',exact:true})).toBeFocused();
    const comparison=comparisonCells(page,preview,reference);
    await expect(comparison.line).toHaveText('3');
    await expect(comparison.saved).toContainText(concurrent.name);
    await expect(comparison.saved).toContainText('30,00');
    await expect(comparison.saved).toContainText(concurrent.cost_center);
    await expect(comparison.proposed).toContainText(proposed.name);
    await expect(comparison.proposed).toContainText('20,00');
    await expect(comparison.proposed).toContainText(proposed.cost_center);
    await expect(csvInput).toHaveValue(csv);
    await expect(confirm).toBeHidden();
    const costList=page.getByRole('table').filter({has:page.getByRole('columnheader',{name:'Projektzuordnung',exact:true})});
    await expect(costList.getByRole('row').filter({has:page.getByText(reference,{exact:true})})).toContainText(concurrent.name);

    await writeCosts(other,latest);
    await page.keyboard.press('Tab');
    await expect(preview.getByRole('button',{name:'Abbrechen',exact:true})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(inspectAgain).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(preview.getByRole('heading',{name:'Importvorschau aktualisiert',exact:true})).toBeFocused();
    await expect(comparison.saved).toContainText(latest.name);
    await expect(comparison.saved).toContainText('45,00');
    await expect(comparison.saved).toContainText(latest.cost_center);
    await expect(costList.getByRole('row').filter({has:page.getByText(reference,{exact:true})})).toContainText(latest.name);
    await expect(comparison.proposed).toContainText(proposed.name);
    await expect(comparison.proposed).toContainText('20,00');
    await expect(comparison.proposed).toContainText(proposed.cost_center);
    await expect(csvInput).toHaveValue(csv);
    expect(await savedCosts(other,references)).toEqual({[reference]:latest,[otherEntry.reference]:otherEntry});
    await page.keyboard.press('Tab');
    await expect(preview.getByRole('button',{name:'Abbrechen',exact:true})).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    const accepted=waitForImport(page);
    await page.keyboard.press('Enter');
    expect((await accepted).status()).toBe(201);
    await expect(preview).toBeHidden();
    expect(await savedCosts(other,references)).toEqual({[reference]:proposed,[otherEntry.reference]:proposedOther});
  } finally {
    await otherContext.close();
  }
});

for(const theme of ['light','dark'] as const) {
  test.describe(theme==='light'?'Smartphone in Hell':'Smartphone in Dunkel',()=>{
    test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});

    test('Eine inzwischen angelegte Belegreferenz verlangt eine aktualisierte Vorschau und Bestätigung',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const {csvInput,inspect,preview,inspectAgain}=await openImport(page,true);
      const reference='CSV-'+crypto.randomUUID();
      const proposed={reference,name:'Auslage laut CSV',cents:2100,cost_center:'K-CSV'};
      const concurrent={reference,name:'Auslage inzwischen angelegt',cents:3100,cost_center:'K-NEU'};
      const latest={reference,name:'Auslage nochmals geändert',cents:4100,cost_center:'K-AKTUELL'};
      const csv=['reference;name;amount;cost_center',[reference,proposed.name,'21,00',proposed.cost_center].join(';')].join('\n');

      await csvInput.fill(csv);
      await inspect.tap();
      const confirm=preview.getByRole('button',{name:'1 gültige Zeile übernehmen',exact:true});
      await expect(preview.getByRole('row').filter({hasText:reference})).toContainText('Neu');
      await writeCosts(page,concurrent);
      const rejection=waitForImport(page);
      await confirm.tap();
      const rejected=await rejection;
      expect(await savedCosts(page,[reference]),`CSV-Übernahme antwortete mit HTTP ${rejected.status()}`)
        .toEqual({[reference]:concurrent});
      expect(rejected.status()).toBe(409);
      await expect(comparisonCells(page,preview,reference).saved).toContainText(concurrent.name);
      await expect(csvInput).toHaveValue(csv);
      await expect(confirm).toBeHidden();

      await writeCosts(page,latest);
      await inspectAgain.tap();
      const comparison=comparisonCells(page,preview,reference);
      await expect(comparison.saved).toContainText(latest.name);
      await expect(comparison.proposed).toContainText(proposed.name);
      await expect(csvInput).toHaveValue(csv);
      expect(await savedCosts(page,[reference])).toEqual({[reference]:latest});
      const accepted=waitForImport(page);
      await confirm.tap();
      expect((await accepted).status()).toBe(201);
      await expect(preview).toBeHidden();
      expect(await savedCosts(page,[reference])).toEqual({[reference]:proposed});
    });
  });
}
