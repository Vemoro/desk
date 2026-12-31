import { readFile } from 'node:fs/promises';
import { expect,test } from '@playwright/test';
import { chooseObject,holdRoute,project,signIn } from './session';

const office={id:'kosten-musterprojekt',name:'Büroinstallation Westflügel',stage:'planning'};

function makeCosts(count:number,projectId:string|null) {
  return Array.from({length:count},(_,index)=>{
    const number=String(index+1).padStart(3,'0');
    return {id:'kosten-'+number,reference:'MUSTER-'+number,name:'Materialprobe '+number,
      project_id:projectId,source:'manual',cents:100};
  });
}

test('Belegsuche und Zuordnung funktionieren auf der letzten Seite',async({page})=>{
  const costs=makeCosts(51,null);
  const saveAttempt=holdRoute();
  let attempts=0;
  await page.route('**/api/v1/costs?*',route=>route.fulfill({json:costs}));
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[office]}));
  await page.route('**/api/v1/costs/kosten-051',route=>{
    expect(route.request().postDataJSON()).toEqual({
      project_id:office.id,expected_assignment:{project_id:null,auto_assignment_blocked:false},
    });
    if(++attempts===1) {
      saveAttempt.resolve(route);
      return;
    }
    costs[50].project_id=office.id;
    return route.fulfill({json:costs[50]});
  });
  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  const assignment=page.getByLabel('Zuordnung filtern');
  await assignment.selectOption('unassigned');
  const pages=page.getByRole('navigation',{name:'Belegseiten'});
  const next=pages.getByRole('button',{name:'Weiter'});
  const previous=pages.getByRole('button',{name:'Zurück'});
  const rows=page.locator('tbody > tr');
  await expect(rows).toHaveCount(50);
  await expect(pages).toContainText('Belege 1–50 von 51');
  await expect(previous).toBeDisabled();
  await next.press('Enter');
  await expect(rows).toHaveCount(1);
  await expect(pages).toContainText('Belege 51–51 von 51');
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await next.press('Enter');
  await expect(rows).toHaveCount(1);
  await previous.press('Enter');
  await expect(rows.first()).toContainText('MUSTER-001');

  await next.press('Enter');
  const search=page.getByRole('searchbox',{name:'Belege suchen'});
  await search.fill('MUSTER-001');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('MUSTER-001');
  await expect(pages).toHaveCount(0);
  await search.clear();
  await expect(rows).toHaveCount(50);
  await next.press('Enter');
  const choice=page.getByRole('combobox',{name:'Projekt für MUSTER-051'});
  await chooseObject(page,choice,office.name);
  const failed=await saveAttempt.request;
  await expect(previous).toBeDisabled();
  await previous.press('Enter');
  await expect(rows).toHaveCount(1);
  await failed.fulfill({status:503,json:{error:'Musterfehler beim Speichern der Zuordnung.'}});
  await expect(page.getByRole('alert')).toContainText('Musterfehler beim Speichern');
  await expect(previous).toBeEnabled();
  await chooseObject(page,choice,office.name);
  await expect(rows).toHaveCount(50);
  await expect(rows.first()).toContainText('MUSTER-001');
  await expect(pages).toHaveCount(0);
  await expect(assignment).toBeFocused();
});

test('Controlling exportiert alle Treffer und zeigt Buchungsdetails hinter Seite eins',async({page})=>{
  const costs=makeCosts(101,office.id);
  costs[100].source='haben-api';
  costs[100].cents=300;
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[office]}));
  await page.route('**/api/v1/lines?*',route=>route.fulfill({json:[]}));
  await page.route('**/api/v1/costs?*',route=>route.fulfill({json:costs}));
  await page.route('**/api/v1/integrations/haben/costs/kosten-101',route=>route.fulfill({json:{
    id:'kosten-101',bookingDate:'2026-03-20',amount:300,entryId:'muster-vorgang',costCenters:{kost1:'Muster'},
  }}));
  await signIn(page);
  await project(page,office.name);
  await page.getByRole('link',{name:'Controlling'}).click();
  await expect(page.locator('.metric').filter({has:page.getByText('Ist-Kosten',{exact:true})})).toContainText('103,00');
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Belegbezogene Ist-Kosten'})});
  await panel.getByRole('searchbox',{name:'Belege suchen'}).fill('Materialprobe');
  await expect(panel.locator('.cost-subtotal')).toHaveText('103,00 €');
  const next=panel.getByRole('button',{name:'Weiter'});
  await expect(panel.locator('tbody > tr')).toHaveCount(50);
  await next.press('Enter');
  await expect(panel.getByRole('navigation',{name:'Belegseiten'})).toContainText('Belege 51–100 von 101');
  await next.press('Enter');
  await expect(panel.locator('tbody > tr')).toHaveCount(1);
  await panel.getByRole('button',{name:'Buchungsdetails'}).press('Enter');
  const details=page.getByRole('dialog',{name:'Haben-Buchungsdetails'});
  await expect(details.getByText('muster-vorgang',{exact:true})).toBeVisible();
  await details.getByRole('button',{name:'Schließen'}).press('Enter');
  await expect(panel.getByRole('button',{name:'Buchungsdetails'})).toBeFocused();

  const downloaded=page.waitForEvent('download');
  await panel.getByRole('button',{name:'Ist-Kosten der Auswahl als CSV herunterladen'}).click();
  const csv=await readFile((await (await downloaded).path())!,'utf8');
  expect(csv.split('\r\n')).toHaveLength(102);
  expect(csv).toContain('"MUSTER-001"');
  expect(csv).toContain('"MUSTER-101"');
});

test('Belegseiten überdecken den Tastaturfokus beim Zurücktabben nicht',async({page})=>{
  const costs=makeCosts(51,null);
  await page.route('**/api/v1/costs?*',route=>route.fulfill({json:costs}));
  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  const preceding=page.getByRole('combobox',{name:'Projekt für MUSTER-003'});
  const following=page.getByRole('combobox',{name:'Projekt für MUSTER-004'});
  await following.focus();
  await preceding.evaluate(element=>window.scrollBy(0,element.getBoundingClientRect().top-10));
  await following.press('Shift+Tab');
  await expect(preceding).toBeFocused();
  await expect.poll(()=>preceding.evaluate(element=>{
    const rect=element.getBoundingClientRect();
    return element.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  })).toBe(true);
});
