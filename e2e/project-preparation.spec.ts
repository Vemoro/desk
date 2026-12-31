import { expect,test,type Page,type APIResponse } from '@playwright/test';
import { chooseObject,holdRoute,signIn } from './session';

type CreatedProject={id:string;name:string;contact_id:string;notes:string;offer_ref:string;invoice_ref:string};
const projectsPath='/api/v1/projects';
const confirmedNote='Nur die neue Etappe vorbereiten.';
const save=(page:Page)=>page.getByRole('button',{name:'Projekt speichern',exact:true});
const sourceChoice=(page:Page)=>page.getByRole('combobox',{name:'Quellprojekt',exact:true});
const card=(page:Page,name:string)=>page.getByRole('group',{name:'Aufgabentitel'}).getByRole('checkbox',{name:new RegExp(name)});
const line=(page:Page,name:string)=>page.getByRole('group',{name:'Kalkulationspositionen'}).getByRole('checkbox',{name:new RegExp(name)});

async function created<T>(response:APIResponse) {
  expect(response.status(),await response.text()).toBe(201);
  return await response.json() as T;
}

async function fixture(page:Page,sourceName:string,targetName:string) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const suffix=crypto.randomUUID().slice(0,8);
  const title=`${targetName} ${suffix}`;
  const oldContact=`Kontakt früherer Auftrag ${suffix}`;
  const newContact=`Kontakt neuer Auftrag ${suffix}`;
  const previous=await created<{id:string}>(await page.request.post('/api/v1/contacts',{headers,data:{name:oldContact}}));
  const customer=await created<{id:string}>(await page.request.post('/api/v1/contacts',{headers,data:{name:newContact}}));
  const source=await created<CreatedProject>(await page.request.post(projectsPath,{headers,data:{
    name:`${sourceName} ${suffix}`,contact_id:previous.id,notes:'Alte Projektnotiz',offer_ref:'ALT-ANG',invoice_ref:'ALT-RE',
  }}));
  const {id:assignee}=await (await page.request.get('/api/v1/me')).json() as {id:string};
  await created(await page.request.post('/api/v1/tasks',{headers,data:{
    project_id:source.id,name:'Zugang abstimmen',description:'Vermerk vom alten Auftrag',
    due:'2028-05-17',assignee_id:assignee,status:'done',
  }}));
  await created(await page.request.post('/api/v1/tasks',{headers,data:{project_id:source.id,name:'Abnahme vorbereiten'}}));
  await created(await page.request.post('/api/v1/tasks',{headers,data:{project_id:source.id,name:'Altes Material zurückbringen'}}));
  const purchase=await created<{id:string}>(await page.request.post('/api/v1/lines',{headers,data:{
    project_id:source.id,kind:'buy',name:'Montagematerial',quantity:3,unit_cents:725,
  }}));
  await created(await page.request.post('/api/v1/lines',{headers,data:{
    project_id:source.id,kind:'sell',name:'Aufbau und Abnahme',quantity:2,unit_cents:11900,
  }}));
  await created(await page.request.post('/api/v1/lines',{headers,data:{
    project_id:source.id,kind:'sell',name:'Zusatzfahrt',quantity:1,unit_cents:3900,
  }}));
  await page.reload();
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  return {headers,title,newContact,customer,source,purchase};
}

async function fillProjectForm(page:Page,title:string,contact:string,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
  if(mobile) await page.getByRole('button',{name:'Neues Projekt',exact:true}).tap();
  else await page.getByRole('button',{name:'Neues Projekt',exact:true}).press('Enter');
  await page.getByLabel('Projektname',{exact:true}).fill(title);
  await chooseObject(page,page.getByRole('combobox',{name:'Interessent',exact:true}),contact);
  await page.getByLabel('Notiz',{exact:true}).fill(confirmedNote);
}

function projectPost(page:Page) {
  return page.waitForResponse(response=>response.request().method()==='POST' && new URL(response.url()).pathname===projectsPath);
}

async function targetTasks(page:Page,projectId:string) {
  const response=await page.request.get('/api/v1/tasks/kanban');
  expect(response.status()).toBe(200);
  return (await response.json() as {project_id:string;name:string;kanban_position:number}[])
    .filter(task=>task.project_id===projectId).sort((a,b)=>a.kanban_position-b.kanban_position);
}

async function matchingProjects(page:Page,name:string) {
  const found:CreatedProject[]=[];
  const limit=200;
  for(let offset=0;;offset+=limit) {
    const response=await page.request.get(projectsPath,{params:{limit,offset}});
    expect(response.status()).toBe(200);
    const projects=await response.json() as CreatedProject[];
    found.push(...projects.filter(project=>project.name===name));
    if(projects.length<limit) return found;
  }
}

test('Büroinstallation übernimmt ausgewählte Titel und Positionen mit der neuen Projektanlage',async({page})=>{
  const {title,newContact,customer,source}=await fixture(page,'Büroinstallation Westflügel','Büroinstallation Ostflügel');
  await fillProjectForm(page,title,newContact);
  await chooseObject(page,sourceChoice(page),source.name);
  await expect(sourceChoice(page)).toBeFocused();
  await expect(save(page)).toBeDisabled();
  await expect(page.getByText(/Menge 3.*7,25.*21,75/)).toBeVisible();
  await expect(page.getByText(/Menge 2.*119,00.*238,00/)).toBeVisible();
  await card(page,'Zugang abstimmen').press('Space');
  await card(page,'Abnahme vorbereiten').check();
  await line(page,'Montagematerial').check();
  await line(page,'Aufbau und Abnahme').check();
  await expect(page.getByRole('status').filter({hasText:'4 Einträge ausgewählt.'})).toBeVisible();
  const pending=projectPost(page);
  await save(page).press('Enter');
  const target=await created<CreatedProject>(await pending);
  expect(target).toMatchObject({name:title,contact_id:customer.id,notes:confirmedNote,offer_ref:'',invoice_ref:''});
  await expect(page.getByRole('heading',{name:title,level:1,exact:true})).toBeVisible();
  const tasks=await targetTasks(page,target.id);
  expect(tasks.map(task=>task.name).sort()).toEqual(['Abnahme vorbereiten','Zugang abstimmen']);
  for(const task of tasks) expect(task).toMatchObject({status:'todo',assignee_id:null,due:null,description:''});
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  await expect(page.getByRole('button',{name:'Zugang abstimmen',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Abnahme vorbereiten',exact:true})).toBeVisible();
  await expect(page.getByText('Altes Material zurückbringen',{exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  await expect(page.getByText('Montagematerial',{exact:true})).toBeVisible();
  await expect(page.getByText('Aufbau und Abnahme',{exact:true})).toBeVisible();
  await expect(page.getByText('Zusatzfahrt',{exact:true})).toHaveCount(0);
  await page.getByRole('link',{name:'Verlauf',exact:true}).click();
  await expect(page.getByText('Kalkulationsposition übernommen',{exact:true})).toHaveCount(2);
  await expect(page.getByText(/Montagematerial/)).toBeVisible();
});

test('Eine offene Projektvorbereitung sendet die ursprünglich bestätigte Auswahl erneut',async({page})=>{
  const {headers,title,newContact,source,purchase}=await fixture(page,'Büroinstallation Nord','Büroinstallation Süd');
  await fillProjectForm(page,title,newContact);
  await chooseObject(page,sourceChoice(page),source.name);
  await card(page,'Abnahme vorbereiten').check();
  await line(page,'Montagematerial').check();
  const calls:{key?:string;body:unknown;id:string}[]=[];
  await page.route('**/api/v1/projects',async route=>{
    if(route.request().method()!=='POST') return route.continue();
    const response=await route.fetch();
    const {id}=await created<CreatedProject>(response);
    calls.push({key:route.request().headers()['idempotency-key'],body:route.request().postDataJSON(),id});
    if(calls.length===1) return route.abort('failed');
    return route.fulfill({response});
  });
  await save(page).click();
  await expect(page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true})).toBeVisible();
  expect(calls[0].key).toBeTruthy();
  const changed=await page.request.patch(`/api/v1/lines/${purchase.id}`,{headers,data:{unit_cents:1890}});
  expect(changed.status(),await changed.text()).toBe(200);
  await page.reload();
  await expect(sourceChoice(page)).toHaveValue(source.name);
  await expect(sourceChoice(page)).toBeDisabled();
  const held=page.getByRole('list',{name:'Angaben im offenen Sendeversuch',exact:true});
  await expect(held.getByText('Abnahme vorbereiten',{exact:true})).toBeVisible();
  await expect(held.getByText(/Menge 3.*7,25.*21,75/)).toBeVisible();
  await expect(save(page)).toBeDisabled();
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true}).press('Enter');
  await expect(page.getByRole('heading',{name:title,level:1,exact:true})).toBeVisible();
  expect(calls).toEqual([calls[0],calls[0]]);
  expect((await matchingProjects(page,title)).map(project=>project.id)).toEqual([calls[0].id]);
  expect((await targetTasks(page,calls[0].id)).map(task=>task.name)).toEqual(['Abnahme vorbereiten']);
});

test.describe('Projektvorbereitung am Smartphone',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});

  test('Veranstaltungsbetreuung behält Projektdaten beim Konflikt und übernimmt danach nur die bestätigte Position',async({page})=>{
    const {headers,title,newContact,source,purchase}=await fixture(page,
      'Veranstaltungsbetreuung im Kulturhaus','Veranstaltungsbetreuung am Folgetag');
    await fillProjectForm(page,title,newContact,true);
    await sourceChoice(page).tap();
    const picker=page.getByRole('dialog',{name:'Quellprojekt wählen',exact:true});
    await picker.getByRole('searchbox',{name:'Einträge suchen'}).fill(source.name);
    await picker.getByRole('button').filter({has:page.getByText(source.name,{exact:true})}).tap();
    await expect(sourceChoice(page)).toBeFocused();
    await card(page,'Zugang abstimmen').tap();
    await line(page,'Montagematerial').tap();
    const changed=await page.request.patch(`/api/v1/lines/${purchase.id}`,{headers,data:{unit_cents:1890}});
    expect(changed.status(),await changed.text()).toBe(200);
    await save(page).tap();
    await expect(page.getByRole('alert')).toContainText('Die ausgewählten Quellpositionen haben sich geändert.');
    await expect(page.getByLabel('Projektname',{exact:true})).toHaveValue(title);
    await expect(page.getByRole('combobox',{name:'Interessent',exact:true})).toHaveValue(newContact);
    await expect(page.getByLabel('Notiz',{exact:true})).toHaveValue(confirmedNote);
    expect(await matchingProjects(page,title)).toEqual([]);
    await expect(save(page)).toBeDisabled();
    await page.getByRole('button',{name:'Vorschau aktualisieren',exact:true}).tap();
    await expect(page.getByText(/Menge 3.*18,90.*56,70/)).toBeVisible();
    await expect(card(page,'Zugang abstimmen')).not.toBeChecked();
    await expect(save(page)).toBeDisabled();
    await line(page,'Montagematerial').tap();
    const pending=projectPost(page);
    await save(page).tap();
    const target=await created<CreatedProject>(await pending);
    await expect(page.getByRole('heading',{name:title,level:1,exact:true})).toBeVisible();
    expect(await targetTasks(page,target.id)).toEqual([]);
    await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).tap();
    await expect(page.getByText('Montagematerial',{exact:true})).toBeVisible();
    await expect(page.getByText('Aufbau und Abnahme',{exact:true})).toHaveCount(0);
    expect((await matchingProjects(page,title)).map(project=>project.id)).toEqual([target.id]);
  });
});

test('Projektvorbereitung übernimmt Aufgaben auch ohne Positionsantwort',async({page})=>{
  const {title,newContact,source}=await fixture(page,'Quelle mit Positionsfehler','Projekt nur mit Aufgaben');
  const held=holdRoute();
  await page.route(url=>url.pathname==='/api/v1/lines' && url.searchParams.get('project_id')===source.id,held.resolve);
  await fillProjectForm(page,title,newContact);
  await chooseObject(page,sourceChoice(page),source.name);
  const request=await held.request;
  await card(page,'Abnahme vorbereiten').check();
  await expect(save(page)).toBeEnabled();
  await request.fulfill({status:503,json:{error:'Muster-Positionsabruf fehlgeschlagen'}});
  await expect(page.getByRole('alert')).toContainText('Die Vorschau konnte nicht aktualisiert werden.');
  await expect(card(page,'Abnahme vorbereiten')).toBeChecked();
  await expect(save(page)).toBeEnabled();
  const response=projectPost(page);
  await save(page).press('Enter');
  const target=await created<CreatedProject>(await response);
  expect((await targetTasks(page,target.id)).map(task=>task.name)).toEqual(['Abnahme vorbereiten']);
  expect(await (await page.request.get('/api/v1/lines',{params:{project_id:target.id}})).json()).toEqual([]);
});

test('Ein später Positionsabruf bleibt nach Auswahl ohne Quellprojekt wirkungslos',async({page})=>{
  const {title,newContact,source}=await fixture(page,'Quelle mit später Antwort','Projekt ohne Übernahme');
  const held=holdRoute();
  await page.route(url=>url.pathname==='/api/v1/lines' && url.searchParams.get('project_id')===source.id,held.resolve);
  await fillProjectForm(page,title,newContact);
  await chooseObject(page,sourceChoice(page),source.name);
  const request=await held.request;
  await card(page,'Abnahme vorbereiten').check();
  await chooseObject(page,sourceChoice(page),'Ohne Quellprojekt');
  const response=await request.fetch();
  await request.fulfill({response}).catch(()=>{});
  await expect(sourceChoice(page)).toHaveValue('');
  await expect(card(page,'Abnahme vorbereiten')).toHaveCount(0);
  await expect(line(page,'Montagematerial')).toHaveCount(0);
  await expect(save(page)).toBeEnabled();
  const createdProject=projectPost(page);
  await save(page).press('Enter');
  const saved=await created<CreatedProject>(await createdProject);
  expect(await targetTasks(page,saved.id)).toEqual([]);
  expect(await (await page.request.get('/api/v1/lines',{params:{project_id:saved.id}})).json()).toEqual([]);
});

test('Eine fehlende vorgemerkte Position muss nach einem Abruf explizit abgewählt werden',async({page})=>{
  const {headers,title,newContact,source,purchase}=await fixture(page,'Quelle mit entfernter Position','Projekt mit geprüfter Auswahl');
  await fillProjectForm(page,title,newContact);
  await chooseObject(page,sourceChoice(page),source.name);
  await card(page,'Abnahme vorbereiten').check();
  await line(page,'Montagematerial').check();
  const removed=await page.request.delete('/api/v1/lines/'+purchase.id,{headers});
  expect(removed.status()).toBe(200);
  const retry=page.getByRole('button',{name:'Vorschau aktualisieren',exact:true});
  await page.route(url=>url.pathname==='/api/v1/lines' && url.searchParams.get('project_id')===source.id,
    route=>route.fulfill({status:503}),{times:1});
  await retry.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Die Vorschau konnte nicht aktualisiert werden.');
  await expect(save(page)).toBeDisabled();
  await retry.press('Enter');
  await expect(line(page,'Montagematerial')).toHaveCount(0);
  await expect(card(page,'Abnahme vorbereiten')).toBeChecked();
  await expect(save(page)).toBeDisabled();
  await expect(page.getByRole('alert')).toContainText('Ausgewählte Positionen fehlen in der aktualisierten Vorschau.');
  await page.getByRole('button',{name:'Fehlende Positionen aus Auswahl entfernen',exact:true}).press('Enter');
  await expect(save(page)).toBeEnabled();
  const response=projectPost(page);
  await save(page).press('Enter');
  const target=await created<CreatedProject>(await response);
  expect((await targetTasks(page,target.id)).map(task=>task.name)).toEqual(['Abnahme vorbereiten']);
  expect(await (await page.request.get('/api/v1/lines',{params:{project_id:target.id}})).json()).toEqual([]);
});
