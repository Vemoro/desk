import { expect,test,type Page,type Response } from '@playwright/test';
import { chooseObject,holdRoute,projectByName,signIn } from './session';

async function openCosts(page:Page) {
  await page.getByRole('navigation',{name:'Hauptnavigation'})
    .getByRole('button',{name:'Ist-Kosten',exact:true}).click();
}

test('Eine konkurrierend gelöste Belegzuordnung bleibt außerhalb der gefilterten Liste prüfbar',async({page,browser,baseURL})=>{
  await signIn(page);
  const first=await projectByName(page,'Büroinstallation Westflügel');
  const second=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const reference='KONFLIKT-'+crypto.randomUUID();
  const cents=2380;
  const seeded=await page.request.post('/api/v1/costs',{headers:{Origin:new URL(page.url()).origin},data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg zur Zuordnung',cents},
  ]}});
  expect(seeded.status(),await seeded.text()).toBe(201);
  const [cost]=await seeded.json() as {id:string}[];
  const path='/api/v1/costs/'+cost.id;
  const isAssignment=(response:Response)=>new URL(response.url()).pathname===path && response.request().method()==='PATCH';
  const totals=()=>Promise.all([first,second].map(async({id})=>{
    const response=await page.request.get('/api/v1/projects/'+id+'/controlling');
    expect(response.ok()).toBeTruthy();
    return (await response.json() as {actual:number}).actual;
  }));
  const row=(session:Page)=>session.getByRole('row').filter({has:session.getByText(reference,{exact:true})});
  const choiceName='Projekt für '+reference;
  const choice=row(page).getByRole('combobox',{name:choiceName,exact:true});
  const filter=page.getByRole('combobox',{name:'Zuordnung filtern'});
  const withAssignment=await totals();
  await page.reload();
  await openCosts(page);
  await filter.selectOption({label:'Zugeordnet'});
  await expect(choice).toHaveValue(first.name);

  const otherContext=await browser.newContext({baseURL});
  try {
    const other=await otherContext.newPage();
    await signIn(other,'noah@example.test');
    await openCosts(other);
    const otherChoice=row(other).getByRole('combobox',{name:choiceName,exact:true});
    await expect(otherChoice).toHaveValue(first.name);
    const removal=other.waitForResponse(isAssignment);
    await chooseObject(other,otherChoice,'Ohne Zuordnung');
    const removed=await removal;
    expect(removed.status()).toBe(200);
    expect(await removed.json()).toMatchObject({project_id:null,auto_assignment_blocked:true});
    await expect(otherChoice).toHaveValue('');
    const withoutAssignment=await totals();
    expect(withoutAssignment).toEqual([withAssignment[0]-cents,withAssignment[1]]);

    await expect(choice).toHaveValue(first.name);
    const rejected=page.waitForResponse(isAssignment);
    await chooseObject(page,choice,second.name);
    const rejectedResponse=await rejected;
    expect(rejectedResponse.status()).toBe(409);
    expect(rejectedResponse.request().postDataJSON()).toMatchObject({
      project_id:second.id,expected_assignment:{project_id:first.id,auto_assignment_blocked:false},
    });

    const title='Zuordnung für '+reference+' prüfen';
    const conflict=page.getByRole('region',{name:title,exact:true});
    await expect(conflict).toBeVisible();
    await expect(conflict.getByRole('alert')).toContainText('Die Zuordnung wurde inzwischen geändert.');
    await expect(conflict).toContainText('Ohne Zuordnung');
    await expect(conflict).toContainText('Automatische Zuordnung gesperrt.');
    await expect(row(page)).toHaveCount(0);
    await expect(filter).toHaveValue('assigned');
    await expect(conflict.getByRole('heading',{name:title,exact:true})).toBeFocused();
    expect(await totals()).toEqual(withoutAssignment);

    const retry=conflict.getByRole('combobox',{name:choiceName,exact:true});
    await expect(retry).toHaveValue('');
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog');
    const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
    await expect(search).toBeFocused();
    await search.fill(second.name);
    await expect(dialog.getByRole('button').filter({hasText:second.name})).toBeVisible();
    const saved=page.waitForResponse(isAssignment);
    await page.keyboard.press('Enter');
    const savedResponse=await saved;
    expect(savedResponse.status()).toBe(200);
    expect(savedResponse.request().postDataJSON()).toMatchObject({
      project_id:second.id,expected_assignment:{project_id:null,auto_assignment_blocked:true},
    });
    expect(await savedResponse.json()).toMatchObject({project_id:second.id,auto_assignment_blocked:false});
    await expect(conflict).toHaveCount(0);
    await expect(choice).toHaveValue(second.name);
    expect(await totals()).toEqual([withoutAssignment[0],withoutAssignment[1]+cents]);
  } finally {
    await otherContext.close();
  }
});

test('Eine Aktualisierung im offenen Projektdialog ersetzt die geprüfte Zuordnung nicht',async({page})=>{
  await signIn(page);
  const first=await projectByName(page,'Büroinstallation Westflügel');
  const second=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const origin=new URL(page.url()).origin;
  const reference='KONFLIKT-'+crypto.randomUUID();
  const parallelReference=reference+'-PARALLEL';
  const seeded=await page.request.post('/api/v1/costs',{headers:{Origin:origin},data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg mit offenem Projektdialog',cents:100},
    {project_id:first.id,source:'manual',reference:parallelReference,name:'Musterbeleg für Aktualisierung',cents:100},
  ]}});
  expect(seeded.status(),await seeded.text()).toBe(201);
  const costs=await seeded.json() as {id:string;reference:string}[];
  const cost=costs.find(row=>row.reference===reference)!;
  const path='/api/v1/costs/'+cost.id;
  await page.reload();
  await openCosts(page);
  const choiceName='Projekt für '+reference;
  const choice=page.getByRole('combobox',{name:choiceName,exact:true,includeHidden:true});
  await expect(choice).toHaveValue(first.name);

  const pendingReload=holdRoute();
  await page.route(/\/api\/v1\/costs\?/,pendingReload.resolve,{times:1});
  await chooseObject(page,page.getByRole('combobox',{name:'Projekt für '+parallelReference,exact:true}),second.name);
  const reload=await pendingReload.request;
  await choice.press('Enter');
  const dialog=page.getByRole('dialog',{name:choiceName+' wählen'});
  await expect(dialog.getByRole('button').filter({hasText:first.name})).toHaveAttribute('aria-current','true');
  await expect(dialog.getByRole('status')).toContainText('sobald die Ist-Kosten geladen sind');
  await dialog.getByRole('searchbox').press('Enter');
  await expect(dialog).toBeVisible();

  const removed=await page.request.patch(path,{headers:{Origin:origin},data:{project_id:null}});
  expect(removed.status()).toBe(200);
  await reload.continue();
  await expect(choice).toHaveAttribute('data-choice-value','');

  const written=page.waitForResponse(response=>new URL(response.url()).pathname===path && response.request().method()==='PATCH');
  await dialog.getByRole('searchbox').fill(second.name);
  await page.keyboard.press('Enter');
  const response=await written;
  expect(response.status(),JSON.stringify(response.request().postDataJSON())).toBe(409);
  expect(response.request().postDataJSON()).toMatchObject({
    project_id:second.id,expected_assignment:{project_id:first.id,auto_assignment_blocked:false},
  });
  await expect(page.getByRole('region',{name:'Zuordnung für '+reference+' prüfen',exact:true})).toContainText('Ohne Zuordnung');
});

async function openStaleCostChoice(page:Page) {
  await signIn(page);
  const first=await projectByName(page,'Büroinstallation Westflügel');
  const second=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const origin=new URL(page.url()).origin;
  const reference='KONFLIKT-'+crypto.randomUUID();
  const seeded=await page.request.post('/api/v1/costs',{headers:{Origin:origin},data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg mit veralteter Zuordnung',cents:100},
  ]}});
  expect(seeded.status(),await seeded.text()).toBe(201);
  const [cost]=await seeded.json() as {id:string}[];
  const path='/api/v1/costs/'+cost.id;
  await page.reload();
  await openCosts(page);
  const choice=page.getByRole('combobox',{name:'Projekt für '+reference,exact:true});
  await expect(choice).toHaveValue(first.name);
  const removed=await page.request.patch(path,{headers:{Origin:origin},data:{project_id:null}});
  expect(removed.status()).toBe(200);
  const notice=page.getByRole('region',{name:'Zuordnung für '+reference+' prüfen',exact:true});
  return {choice,notice,path,reference,targetProject:second.name};
}

test('Ein später Zuordnungskonflikt lässt den Fokus beim weiter verwendeten Suchfeld',async({page})=>{
  const {choice,notice,path,reference,targetProject}=await openStaleCostChoice(page);
  const delayed=holdRoute();
  await page.route('**'+path,delayed.resolve,{times:1});
  await chooseObject(page,choice,targetProject);
  const request=await delayed.request;
  const search=page.getByRole('searchbox',{name:'Belege suchen'});
  await search.fill(reference);
  await expect(search).toBeFocused();
  await request.continue();
  await expect(notice.getByRole('alert')).toHaveText('Die Zuordnung wurde inzwischen geändert.');
  await expect(search).toBeFocused();
});

test('Der Prüfhinweis bleibt während der erneuten Zuordnung und bei einem Fehler erreichbar',async({page})=>{
  const {choice,notice,path,targetProject}=await openStaleCostChoice(page);
  await chooseObject(page,choice,targetProject);
  await expect(notice).toBeVisible();
  const delayed=holdRoute();
  await page.route('**'+path,delayed.resolve,{times:1});
  await chooseObject(page,notice.getByRole('combobox'),targetProject);
  const request=await delayed.request;
  const close=notice.getByRole('button',{name:'Hinweis schließen',exact:true});
  await expect(close).toBeDisabled();
  const error='Synthetischer Fehler beim erneuten Zuordnen.';
  await request.fulfill({status:500,json:{error}});
  await expect(notice.getByText(error,{exact:true})).toBeVisible();
  await expect(close).toBeEnabled();
});
