import { expect,test,type APIRequestContext } from '@playwright/test';
import { chooseObject,signIn } from './session';

const installation='Büroinstallation Westflügel';
const event='Veranstaltungsbetreuung im Kulturhaus';
const conflict='Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ändere die Projektzuordnung in der Zeile des vorhandenen Belegs.';

async function costs(request:APIRequestContext,reference:string) {
  const response=await request.get('/api/v1/costs?limit=200');
  expect(response.ok()).toBeTruthy();
  return (await response.json()).filter((row:{reference:string})=>row.reference===reference);
}

async function setup(request:APIRequestContext,origin:string) {
  const projects=await (await request.get('/api/v1/projects')).json();
  const first=projects.find((row:{name:string})=>row.name===installation);
  const second=projects.find((row:{name:string})=>row.name===event);
  const headers={Origin:origin};
  return {first,second,headers};
}

test('Globale Einzelerfassung erhält Beleg, Projektkosten und Eingaben bei einem Konflikt',async({page})=>{
  await signIn(page);
  const request=page.request;
  const {first,second,headers}=await setup(request,new URL(page.url()).origin);
  const reference='PRUEFBELEG-GLOBAL-263';
  const seeded=await request.post('/api/v1/costs',{headers,data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg A',cost_center:'KST-Prüfung',cents:1230},
  ]}});
  expect(seeded.status()).toBe(201);
  const before=await costs(request,reference);
  const totals=()=>Promise.all([first,second].map(async({id})=>
    (await request.get('/api/v1/projects/'+id+'/controlling')).json()));
  const original=await totals();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  await page.getByText('Kosten einzeln erfassen',{exact:true}).click();
  const ref=page.getByLabel('Belegreferenz',{exact:true});
  const name=page.getByLabel('Bezeichnung',{exact:true});
  const amount=page.getByLabel('Netto in Euro',{exact:true});
  const choice=page.getByRole('combobox',{name:'Projekt',exact:true});
  const save=page.getByRole('button',{name:'Beleg speichern',exact:true});

  await ref.fill(reference);
  await name.fill('Musterbeleg B');
  await amount.fill('45,60');
  await save.press('Enter');
  await expect(save).toHaveAccessibleDescription(conflict);
  await chooseObject(page,choice,event);
  await save.press('Enter');
  await expect(save).toHaveAccessibleDescription(conflict);
  await expect(choice).toHaveValue(event);
  await expect(ref).toHaveValue(reference);
  await expect(name).toHaveValue('Musterbeleg B');
  await expect(amount).toHaveValue('45,60');
  expect(await costs(request,reference)).toEqual(before);
  expect(await totals()).toEqual(original);

  await save.press('Shift+Tab');
  await expect(choice).toBeFocused();
  await chooseObject(page,choice,installation);
  await save.press('Enter');
  const confirmation=page.getByRole('dialog',{name:'Beleg korrigieren',exact:true});
  await expect(confirmation).toContainText('12,30');
  await expect(confirmation).toContainText('45,60');
  const cancel=confirmation.getByRole('button',{name:'Abbrechen',exact:true});
  await expect(cancel).toBeFocused();
  await cancel.press('Escape');
  await expect(save).toBeFocused();
  await expect(amount).toHaveValue('45,60');
  expect(await costs(request,reference)).toEqual(before);
  expect(await totals()).toEqual(original);

  await save.press('Enter');
  const change=await request.post('/api/v1/costs',{headers,data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg A geändert',cost_center:'KST-Prüfung',cents:1700},
  ]}});
  expect(change.status()).toBe(201);
  const updatedTotals=await totals();
  const confirm=confirmation.getByRole('button',{name:'Beleg korrigieren',exact:true});
  await cancel.press('Tab');
  await expect(confirm).toBeFocused();
  await confirm.press('Enter');
  await expect(confirmation).toContainText('Der Beleg wurde inzwischen geändert.');
  await expect(confirmation).toContainText('17,00');
  await expect(cancel).toBeFocused();
  expect(await totals()).toEqual(updatedTotals);
  await confirm.click();
  await expect(confirmation).toBeHidden();
  await expect(page.getByText('Beleg gespeichert.',{exact:true})).toBeVisible();
  expect(await costs(request,reference)).toEqual([{...before[0],name:'Musterbeleg B',cents:4560}]);
  expect((await totals())[0].actual).toBe(original[0].actual+3330);
});

test('Geprüfte Einzelerfassung erhält unzugeordnete Belege bei konkurrierenden und veralteten Eingaben',async({page})=>{
  await signIn(page);
  const request=page.request;
  const {first,second,headers}=await setup(request,new URL(page.url()).origin);
  const save=(data:unknown)=>request.patch('/api/v1/costs/manual/checked',{headers,data});
  const input={reference:'PRUEFBELEG-KONTROLLIERT-289',name:'Montagematerial',cents:1230,project_id:null};
  const correction={...input,name:'Montagematerial korrigiert',cents:4560};
  const responses=await Promise.all([save(input),save(correction)]);
  expect(responses.map(response=>response.status())).toEqual([200,200]);
  const outcomes=await Promise.all(responses.map(response=>response.json()));
  expect(outcomes.map(outcome=>outcome.status).sort()).toEqual(['confirm','saved']);
  const [stored]=await costs(request,input.reference);
  const [winner,other]=outcomes[0].status==='saved'?[input,correction]:[correction,input];
  const pending=outcomes.find(outcome=>outcome.status==='confirm');
  expect(stored).toMatchObject(winner);
  expect(pending.current).toMatchObject({name:winner.name,cents:winner.cents});
  expect(await (await save(winner)).json()).toEqual({status:'saved'});

  const changedProposal={...other,cents:7700,revision:pending.current.revision};
  expect(await (await save(changedProposal)).json()).toMatchObject({status:'confirm'});
  const assign=(project_id:string|null)=>request.patch('/api/v1/costs/'+stored.id,{headers,data:{project_id}});
  expect((await assign(first.id)).status()).toBe(200);
  const moved=await save({...other,revision:pending.current.revision});
  expect(moved.status()).toBe(409);
  expect(await costs(request,input.reference)).toEqual([{...stored,project_id:first.id}]);
  expect((await assign(second.id)).status()).toBe(200);
  expect((await assign(null)).status()).toBe(200);
  const [unassigned]=await costs(request,input.reference);
  expect(unassigned).toMatchObject({id:stored.id,name:winner.name,cents:winner.cents,project_id:null});
  const returned=(await (await save({...other,revision:pending.current.revision})).json()).current;
  expect(returned.revision).not.toBe(pending.current.revision);
  expect(await costs(request,input.reference)).toEqual([unassigned]);
  const confirmed=await save({...other,revision:returned.revision});
  expect(await confirmed.json()).toEqual({status:'saved'});
  expect(await costs(request,input.reference)).toEqual([{...unassigned,name:other.name,cents:other.cents}]);

  const proposal=(await (await save(winner)).json()).current;
  expect((await request.post('/api/v1/costs/manual',{headers,data:winner})).status()).toBe(201);
  const converged=await (await save({...winner,revision:proposal.revision})).json();
  expect(converged).toMatchObject({status:'confirm',current:{name:winner.name,cents:winner.cents}});
  expect(converged.current.revision).not.toBe(proposal.revision);
  expect(await (await save({...winner,revision:converged.current.revision})).json()).toEqual({status:'saved'});
});

test('Schließen der Einzelerfassung während der Prüfung öffnet keinen versteckten Dialog',async({page,baseURL})=>{
  await signIn(page);
  const headers={Origin:new URL(baseURL!).origin};
  const reference='PRUEFBELEG-FORMULAR-ZU-289';
  const stored={reference,name:'Montagematerial',cents:1230,project_id:null};
  expect((await page.request.post('/api/v1/costs/manual',{headers,data:stored})).status()).toBe(201);
  let release!:()=>void;
  const hold=new Promise<void>(resolve=>{release=resolve;});
  await page.route('**/api/v1/costs/manual/checked',async route=>{
    const response=await route.fetch();
    await hold;
    await route.fulfill({response});
  });
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  const disclosure=page.getByText('Kosten einzeln erfassen',{exact:true});
  await disclosure.click();
  await page.getByLabel('Belegreferenz',{exact:true}).fill(reference);
  await page.getByLabel('Bezeichnung',{exact:true}).fill('Montagematerial und Kabelkanal');
  const amount=page.getByLabel('Netto in Euro',{exact:true});
  await amount.fill('45,60');
  const inFlight=page.waitForRequest(request=>request.url().endsWith('/costs/manual/checked'));
  await page.getByRole('button',{name:'Beleg speichern',exact:true}).click();
  await inFlight;
  await disclosure.click();
  release();
  await expect(page.getByRole('button',{name:'Beleg speichern',exact:true,includeHidden:true})).toBeEnabled();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await disclosure.click();
  await expect(amount).toHaveValue('45,60');
  const dialog=page.getByRole('dialog',{name:'Beleg korrigieren',exact:true});
  await page.getByRole('button',{name:'Beleg speichern',exact:true}).click();
  await expect(dialog.getByRole('button',{name:'Abbrechen',exact:true})).toBeFocused();
  expect(await costs(page.request,reference)).toMatchObject([stored]);
});

test('Globale Belege schützen Zuordnungen auch bei paralleler Erfassung und Wiederholimport',async({page})=>{
  await signIn(page);
  const request=page.request;
  const {first,second,headers}=await setup(request,new URL(page.url()).origin);
  const save=(data:unknown)=>request.post('/api/v1/costs/manual',{headers,data});
  const importCosts=(entry:unknown)=>request.post('/api/v1/costs',{headers,data:{entries:[entry]}});
  const common={reference:'PRUEFBELEG-UNZUGEORDNET-263',name:'Musterbeleg',cents:1230};
  expect((await importCosts({...common,source:'manual',cost_center:'KST-offen'})).status()).toBe(201);
  const [unassigned]=await costs(request,common.reference);
  const correction={...common,name:'Korrigierter Musterbeleg',cents:-700};
  expect((await save({...correction,project_id:null})).status()).toBe(201);
  expect((await save({...correction,project_id:null})).status()).toBe(201);
  expect((await save({...correction,project_id:first.id})).status()).toBe(409);
  expect(await costs(request,common.reference)).toEqual([{...unassigned,...correction}]);

  const newCost={...common,reference:'PRUEFBELEG-WETTLAUF-263'};
  const competing=await Promise.all([save({...newCost,project_id:null}),save({...newCost,project_id:first.id})]);
  expect(competing.map(response=>response.status()).sort()).toEqual([201,409]);
  const stored=await costs(request,newCost.reference);
  expect(stored).toHaveLength(1);
  expect(stored[0].project_id).toBe(competing[0].status()===201?null:first.id);
  expect((await importCosts({...newCost,source:'haben-export'})).status()).toBe(201);
  expect(await costs(request,newCost.reference)).toHaveLength(2);

  const assign=await request.patch('/api/v1/costs/'+stored[0].id,{headers,data:{project_id:second.id}});
  expect(assign.status()).toBe(200);
  expect((await importCosts({...newCost,source:'manual'})).status()).toBe(201);
  expect((await costs(request,newCost.reference)).find((row:{id:string})=>row.id===stored[0].id).project_id).toBe(second.id);
  expect((await importCosts({...newCost,source:'manual',project_id:null})).status()).toBe(201);
  expect((await costs(request,newCost.reference)).find((row:{id:string})=>row.id===stored[0].id).project_id).toBeNull();
});
