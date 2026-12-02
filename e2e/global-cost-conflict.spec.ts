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
  await expect(page.getByText('Beleg gespeichert.',{exact:true})).toBeVisible();
  expect(await costs(request,reference)).toEqual([{...before[0],name:'Musterbeleg B',cents:4560}]);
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
