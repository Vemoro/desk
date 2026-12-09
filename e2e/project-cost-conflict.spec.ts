import { expect,test,type APIRequestContext,type Page } from '@playwright/test';
import { project,signIn } from './session';

const installation='Büroinstallation Westflügel';
const event='Veranstaltungsbetreuung im Kulturhaus';
const conflict='Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ordne den Beleg unter Ist-Kosten zu.';

async function open(page:Page,name:string) {
  await project(page,name);
  await page.getByRole('link',{name:'Controlling',exact:true}).click();
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Belegbezogene Ist-Kosten',exact:true})});
  await panel.getByText('Ist-Kosten erfassen',{exact:true}).click();
  return panel;
}

async function setup(page:Page,baseURL:string|undefined) {
  await signIn(page);
  const headers={Origin:new URL(baseURL!).origin};
  const items=await (await page.request.get('/api/v1/projects')).json();
  const first=items.find((row:{name:string})=>row.name===installation);
  const second=items.find((row:{name:string})=>row.name===event);
  const importCosts=(entries:unknown[])=>page.request.post('/api/v1/costs',{headers,data:{entries}});
  const capture=(id:string,data:{reference:string;name:string;cents:number})=>
    page.request.post('/api/v1/projects/'+id+'/costs',{headers,data});
  return {first,second,headers,importCosts,capture};
}

async function costs(request:APIRequestContext,reference:string) {
  const response=await request.get('/api/v1/costs?limit=200');
  expect(response.ok()).toBeTruthy();
  const items=await response.json();
  return items.filter((row:{reference:string})=>row.reference===reference);
}

test('Belegkonflikt im Projekt erhält den vorhandenen Beleg und die Eingaben',async({page,baseURL})=>{
  const {first,second,importCosts,capture}=await setup(page,baseURL);
  const reference='PRUEFBELEG-261';
  const seeded=await importCosts([{project_id:first.id,source:'manual',reference,name:'Musterbeleg A',cost_center:'KST-Prüfung',cents:1230}]);
  expect(seeded.ok()).toBeTruthy();
  const before=await costs(page.request,reference);
  expect(before).toHaveLength(1);
  const totals=()=>Promise.all([first,second].map(async({id})=>
    (await page.request.get('/api/v1/projects/'+id+'/controlling')).json()));
  const originalTotals=await totals();
  const panel=await open(page,event);
  const ref=panel.getByLabel('Belegreferenz',{exact:true});
  const name=panel.getByLabel('Bezeichnung',{exact:true});
  const amount=panel.getByLabel('Netto in Euro',{exact:true});
  const save=panel.getByRole('button',{name:'Kosten speichern',exact:true});
  await ref.fill(reference);
  await name.fill('Musterbeleg B');
  await amount.fill('45,60');
  await save.press('Enter');

  await expect(panel.getByRole('alert')).toHaveText(conflict);
  await expect(save).toHaveAccessibleDescription(conflict);
  await expect(ref).toHaveValue(reference);
  await expect(name).toHaveValue('Musterbeleg B');
  await expect(amount).toHaveValue('45,60');
  expect(await costs(page.request,reference)).toEqual(before);
  expect(await totals()).toEqual(originalTotals);

  await save.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Shift+Tab');
  await expect(ref).toBeFocused();
  await page.keyboard.press('End');
  await page.keyboard.type('-B');
  await save.press('Enter');
  await expect(page.getByText('Ist-Kosten gespeichert.',{exact:true})).toBeVisible();
  expect(await costs(page.request,reference+'-B')).toHaveLength(1);
  await project(page,installation);
  await page.getByRole('link',{name:'Controlling',exact:true}).click();
  await expect(page.getByRole('table').getByText(reference,{exact:true})).toBeVisible();
  const correction={reference,name:'Korrigierter Musterbeleg A',cents:1300};
  expect((await capture(first.id,correction)).status()).toBe(201);
  expect(await costs(page.request,reference)).toEqual([{...before[0],...correction}]);
});

test('Projektgebundene Belege erlauben Korrektur und schützen parallele, fremde und unzugeordnete Zuordnungen',async({page,baseURL})=>{
  const {first,second,headers,importCosts,capture}=await setup(page,baseURL);
  const common={reference:'PRUEF-WETTLAUF-261',name:'Musterbeleg',cents:1230};
  const competing=await Promise.all([capture(first.id,common),capture(second.id,common)]);
  expect(competing.map(response=>response.status()).sort()).toEqual([201,409]);
  const stored=await costs(page.request,common.reference);
  expect(stored).toHaveLength(1);
  expect(stored[0].project_id).toBe(competing[0].status()===201?first.id:second.id);
  const corrected={...common,name:'Musterkorrektur',cents:-4560};
  for(let i=0;i<2;i++) expect((await capture(stored[0].project_id,corrected)).status()).toBe(201);
  expect(await costs(page.request,common.reference)).toEqual([{...stored[0],name:corrected.name,cents:corrected.cents}]);

  const unassigned={reference:'PRUEF-UNZUGEORDNET-261',name:'Unzugeordneter Musterbeleg',cents:4900};
  expect((await importCosts([{...unassigned,source:'manual',project_id:null,cost_center:'KST-offen'}])).status()).toBe(201);
  const before=await costs(page.request,unassigned.reference);
  expect((await capture(first.id,unassigned)).status()).toBe(409);
  expect(await costs(page.request,unassigned.reference)).toEqual(before);
  expect((await importCosts([{...unassigned,source:'manual',name:'Erneut importiert'}])).status()).toBe(201);
  expect((await page.request.patch('/api/v1/costs/'+before[0].id,{headers,data:{project_id:first.id}})).status()).toBe(200);
  expect((await importCosts([{...unassigned,source:'manual',name:'Dritter Import'}])).status()).toBe(201);
  expect(await costs(page.request,unassigned.reference)).toMatchObject([{id:before[0].id,project_id:first.id,name:'Dritter Import'}]);

  const sameRef={reference:'PRUEF-ANDERE-QUELLE-261',name:'Musterbeleg andere Quelle',cents:200};
  expect((await importCosts([{...sameRef,source:'haben-export',project_id:second.id}])).status()).toBe(201);
  expect((await capture(first.id,sameRef)).status()).toBe(201);
  expect((await costs(page.request,sameRef.reference)).map(row=>row.source).sort()).toEqual(['haben-export','manual']);
});

test('Projektformular stoppt eine offene Korrektur nach Umbuchung und erhält den Entwurf',async({page,baseURL})=>{
  const {first,second,headers,capture,importCosts}=await setup(page,baseURL);
  const reference='PRUEFBELEG-PROJEKT-289';
  const original={reference,name:'Montagematerial',cents:1230};
  expect((await importCosts([{...original,source:'haben-export',project_id:second.id}])).status()).toBe(201);
  expect((await capture(first.id,original)).status()).toBe(201);
  const sameProject=await page.request.patch('/api/v1/costs/manual/checked',{headers,
    data:{...original,project_id:first.id.toUpperCase(),cents:4560}});
  expect(sameProject.status()).toBe(200);
  expect(await sameProject.json()).toMatchObject({status:'confirm',current:{cents:1230}});
  const manual=(await costs(page.request,reference)).find((row:{source:string})=>row.source==='manual');
  const panel=await open(page,installation);
  await panel.getByLabel('Belegreferenz',{exact:true}).fill(reference);
  await panel.getByLabel('Bezeichnung',{exact:true}).fill('Montagematerial und Kabelkanal');
  const amount=panel.getByLabel('Netto in Euro',{exact:true});
  await amount.fill('45,60');
  const save=panel.getByRole('button',{name:'Kosten speichern',exact:true});
  await save.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Beleg korrigieren',exact:true});
  await expect(dialog).toContainText('12,30');
  await expect(dialog).toContainText('45,60');
  expect((await page.request.patch('/api/v1/costs/'+manual.id,{headers,data:{project_id:second.id}})).status()).toBe(200);
  const totals=()=>Promise.all([first,second].map(async({id})=>
    (await page.request.get('/api/v1/projects/'+id+'/controlling')).json()));
  const movedTotals=await totals();
  const confirm=dialog.getByRole('button',{name:'Beleg korrigieren',exact:true});
  await confirm.click();
  await expect(dialog.getByRole('alert')).toHaveText(conflict);
  await expect(confirm).toBeDisabled();
  expect(await totals()).toEqual(movedTotals);
  expect((await costs(page.request,reference)).find((row:{source:string})=>row.source==='manual'))
    .toEqual({...manual,project_id:second.id});
  await dialog.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(save).toBeFocused();
  await expect(amount).toHaveValue('45,60');

  await panel.getByLabel('Belegreferenz',{exact:true}).fill(reference+'-NEU');
  await save.press('Enter');
  await expect(page.getByText('Ist-Kosten gespeichert.',{exact:true})).toBeVisible();
  expect((await totals())[0].actual).toBe(movedTotals[0].actual+4560);
});
