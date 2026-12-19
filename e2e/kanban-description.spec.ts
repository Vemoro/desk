import { expect,test,type Page } from '@playwright/test';
import { project,signIn } from './session';

const projectName='Büroinstallation Westflügel';

async function createTask(page:Page,name:string) {
  const headers={Origin:new URL(page.url()).origin};
  const projects=await (await page.request.get('/api/v1/projects')).json();
  const current=projects.find((item:{name:string})=>item.name===projectName);
  const result=await page.request.post('/api/v1/tasks',{headers,data:{project_id:current.id,name,due:'2028-05-23'}});
  expect(result.status()).toBe(201);
  const task=await result.json();
  expect(task.description).toBe('');
  return {task,headers,path:'/api/v1/tasks/'+task.id};
}

test('Kartendialog speichert Klartext und erhält eine gleichzeitig geänderte Zuständigkeit',async({page})=>{
  await signIn(page);
  const title='Montageplatz vorbereiten';
  const {task,headers,path}=await createTask(page,title);
  const cards=async()=>await (await page.request.get('/api/v1/tasks/kanban')).json();
  const taskCard=async()=>(await cards()).find((row:{id:string})=>row.id===task.id);
  const before=await taskCard();
  await page.reload();
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  await page.setViewportSize({width:390,height:844});
  const card=page.locator(`[data-task-id="${task.id}"]`);
  const dialog=page.getByRole('dialog',{name:'Karte bearbeiten',exact:true});
  const description=dialog.getByRole('textbox',{name:'Beschreibung',exact:true});
  const save=dialog.getByRole('button',{name:'Karte speichern',exact:true});
  await card.press('Enter');
  await expect(description).toBeEmpty();
  await description.fill('Verworfener Entwurf');
  await description.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(card).toBeFocused();
  await card.press('Enter');
  await expect(description).toBeEmpty();

  await description.fill('x'.repeat(5001));
  await save.click();
  await expect(description).toBeFocused();
  await expect(description).toHaveAccessibleDescription(/höchstens 5\.000 Zeichen/);
  expect((await taskCard()).description).toBe('');

  const notes='Seiteneingang nutzen.\n\nMaterial <vor der Freigabe> abstellen.';
  await description.fill('  '+notes+'\n');
  const {id:assignee}=await (await page.request.get('/api/v1/me')).json();
  expect((await page.request.patch(path,{headers,data:{assignee_id:assignee}})).status()).toBe(200);
  await page.route('**'+path,route=>{
    if(route.request().method()!=='PATCH') return route.continue();
    expect(route.request().postDataJSON()).toEqual({description:notes,expected_fields:{description:''}});
    return route.fulfill({status:409,json:{error:'Die Karte konnte nicht gespeichert werden.'}});
  },{times:1});
  await save.click();
  await expect(dialog.getByRole('alert')).toHaveText('Die Karte konnte nicht gespeichert werden.');
  await expect(description).toHaveValue('  '+notes+'\n');
  await save.click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Karte gespeichert.',{exact:true})).toBeVisible();
  await expect(card).toBeFocused();
  expect(await taskCard()).toEqual({...before,description:notes,assignee_id:assignee});

  await page.reload();
  await card.press('Enter');
  await expect(description).toHaveValue(notes);
  const atLimit='x'.repeat(4999)+'📦';
  await description.fill(' '+atLimit+' ');
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect((await taskCard()).description).toBe(atLimit);
  await card.press('Enter');
  await description.fill('');
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect((await taskCard()).description).toBe('');
});

test('Aufgaben-API beschreibt und speichert optionale Beschreibungen mit den bisherigen Rechten',async({page})=>{
  await signIn(page);
  const {task,headers,path}=await createTask(page,'Beschreibung am API-Auftrag prüfen');
  const large='x'.repeat(4999)+'📦';
  const update=await page.request.patch(path,{headers,data:{description:'  '+large+' \n'}});
  expect(update.status()).toBe(200);
  expect(await update.json()).toMatchObject({id:task.id,description:large});
  const tooLong=await page.request.patch(path,{headers,data:{description:'x'.repeat(5001)}});
  expect(tooLong.status()).toBe(400);
  expect(await tooLong.json()).toMatchObject({code:'invalid_input'});
  const invalid=await page.request.patch(path,{headers,data:{description:'Material '+String.fromCharCode(0xd800)}});
  expect(invalid.status()).toBe(400);
  expect(await invalid.json()).toMatchObject({code:'invalid_input'});
  const current=await page.request.get(path);
  expect(await current.json()).toMatchObject({description:large});

  const notes='  Eingang prüfen.\r\n\r\n<label> als Klartext.  ';
  const expected='Eingang prüfen.\n\n<label> als Klartext.';
  const create=await page.request.post('/api/v1/tasks',{headers,data:{project_id:task.project_id,name:'API-Entwurf mit Details',description:notes}});
  expect(create.status()).toBe(201);
  const created=await create.json();
  expect(created.description).toBe(expected);
  const preserved=await page.request.patch('/api/v1/tasks/'+created.id,{headers,data:{name:'API-Entwurf umbenannt'}});
  expect(await preserved.json()).toMatchObject({description:expected});
  for(const endpoint of ['/api/v1/tasks?limit=200','/api/v1/tasks/kanban']) {
    const list=await (await page.request.get(endpoint)).json();
    expect(list.find((row:{id:string})=>row.id===created.id)).toMatchObject({description:expected});
  }

  const tokenResult=await page.request.post('/api/v1/tokens',{headers,data:{label:'Kartenbeschreibung lesen',scope:'read'}});
  expect(tokenResult.status()).toBe(201);
  const {token}=await tokenResult.json();
  const reader={...headers,Authorization:'Bearer '+token};
  expect(await (await page.request.get(path,{headers:reader})).json()).toMatchObject({description:large});
  expect((await page.request.patch(path,{headers:reader,data:{description:''}})).status()).toBe(403);

  const paths=(await (await page.request.get('/api/v1/openapi.json')).json()).paths;
  for(const [route,method,status,list] of [
    ['/tasks','get','200',true],['/tasks/{id}','get','200',false],['/tasks/kanban','get','200',true],
    ['/tasks','post','201',false],['/tasks/{id}','patch','200',false],
  ] as const) {
    const schema=paths[route][method].responses[status].content['application/json'].schema;
    expect((list?schema.items:schema).properties.description).toMatchObject({type:'string'});
  }
  const input=paths['/tasks/{id}'].patch.requestBody.content['application/json'].schema;
  expect(input.properties.description).toMatchObject({type:'string',description:expect.stringContaining('5.000')});
  expect(input.properties.description).not.toHaveProperty('maxLength');
});

test('Zwei Sitzungen sehen den Kartenkonflikt und behalten den Entwurf',async({browser,page})=>{
  await signIn(page);
  const title='Montagetermin abstimmen';
  const {task,headers,path}=await createTask(page,title);
  const writer=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    await signIn(await writer.newPage());
    await page.reload();
    await project(page,projectName);
    await page.getByRole('link',{name:'Kanban',exact:true}).click();
    const card=page.locator(`[data-task-id="${task.id}"]`);
    const dialog=page.getByRole('dialog',{name:'Karte bearbeiten'});
    const due=dialog.getByLabel('Fällig am');
    const description=dialog.getByLabel('Beschreibung');
    const save=dialog.getByRole('button',{name:'Karte speichern'});
    const current=dialog.getByRole('button',{name:'Aktuelle Werte verwenden'});
    await card.press('Enter');
    await due.fill('2028-05-25');
    await description.fill('Neuer Entwurf für den Einbau.');
    expect((await writer.request.patch(path,{headers,data:{due:null}})).status()).toBe(200);
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('Fällig am');
    await expect(dialog.getByRole('alert')).toContainText('Leer');
    await expect(current).toBeFocused();
    await expect(save).toBeDisabled();
    await expect(due).toHaveValue('2028-05-25');
    await expect(description).toHaveValue('Neuer Entwurf für den Einbau.');
    expect(await (await writer.request.get(path)).json()).toMatchObject({due:null,description:''});

    await current.press('Enter');
    await expect(due).toBeEmpty();
    await expect(save).toBeFocused();
    await expect(description).toHaveValue('Neuer Entwurf für den Einbau.');
    await save.press('Enter');
    await expect(dialog).toHaveCount(0);
    await expect(card).toBeFocused();
    expect(await (await writer.request.get(path)).json()).toMatchObject({
      due:null,description:'Neuer Entwurf für den Einbau.',
    });

    await card.press('Enter');
    await due.fill('2028-05-27');
    expect((await writer.request.patch(path,{headers,data:{due:'2028-05-26'}})).status()).toBe(200);
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('26.05.2028');
    await dialog.getByRole('button',{name:'Entwurf behalten'}).press('Enter');
    await expect(due).toHaveValue('2028-05-27');
    await expect(save).toBeFocused();
    await save.press('Enter');
    await expect(dialog).toHaveCount(0);
    expect(await (await writer.request.get(path)).json()).toMatchObject({due:expect.stringMatching(/^2028-05-27/)});
  } finally {
    await writer.close();
  }
});

test('Aktuelle Kartenwerte erscheinen nach einem Konflikt auch ohne weiteren Schreibvorgang',async({page})=>{
  await signIn(page);
  const {task,headers,path}=await createTask(page,'Aktuellen Montagetermin übernehmen');
  await page.reload();
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  const card=page.locator(`[data-task-id="${task.id}"]`);
  const dialog=page.getByRole('dialog',{name:'Karte bearbeiten'});
  const due=dialog.getByLabel('Fällig am');
  const save=dialog.getByRole('button',{name:'Karte speichern'});
  await card.press('Enter');
  await due.fill('2028-05-25');
  expect((await page.request.patch(path,{headers,data:{due:'2028-05-24'}})).status()).toBe(200);
  let refreshFailures=0;
  await page.route('**/api/v1/tasks/kanban',route=>{
    if(refreshFailures<2) {
      refreshFailures++;
      return route.fulfill({status:503,json:{error:'Prüfausfall'}});
    }
    return route.continue();
  });
  let browserWrites=0;
  page.on('request',response=>{
    if(response.method()==='PATCH' && new URL(response.url()).pathname===path) browserWrites++;
  });
  await save.click();
  await dialog.getByRole('button',{name:'Aktuelle Werte verwenden'}).click();
  await expect(due).toHaveValue('2028-05-24');
  await save.press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Das Board konnte nicht aktualisiert werden. Versuche es erneut.');
  await expect(due).toHaveValue('2028-05-24');
  await save.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(card).toContainText('24.05.2028');
  expect(browserWrites).toBe(1);
  await card.press('Enter');
  await expect(due).toHaveValue('2028-05-24');
});

test('Eine neue Zuständigkeit bleibt bei einer veralteten Teamliste erhalten',async({page})=>{
  await signIn(page);
  const {task,headers,path}=await createTask(page,'Montageverantwortung abstimmen');
  await page.reload();
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  const card=page.locator(`[data-task-id="${task.id}"]`);
  const dialog=page.getByRole('dialog',{name:'Karte bearbeiten'});
  const assignee=dialog.getByLabel('Verantwortlich');
  const save=dialog.getByRole('button',{name:'Karte speichern'});
  const {id:ownId}=await (await page.request.get('/api/v1/me')).json();
  await card.press('Enter');
  await assignee.selectOption(ownId);
  const user=await page.request.post('/api/v1/users',{headers,data:{
    name:'Montage Muster',email:`montage-${crypto.randomUUID()}@example.test`,password:'muster-test-passwort',role:'member',
  }});
  expect(user.status()).toBe(201);
  const {id:newId}=await user.json();
  await page.route('**/api/v1/users',async route=>{
    const response=await route.fetch();
    const users=await response.json() as {id:string}[];
    await route.fulfill({response,json:users.filter(person=>person.id!==newId)});
  });
  expect((await page.request.patch(path,{headers,data:{assignee_id:newId}})).status()).toBe(200);
  await save.click();
  await dialog.getByRole('button',{name:'Aktuelle Werte verwenden'}).click();
  await expect(assignee).toHaveValue(newId);
  await expect(assignee.locator('option:checked')).toHaveText('Nicht mehr verfügbar');
  await dialog.getByLabel('Beschreibung').fill('Materialliste abstimmen.');
  await save.click();
  await expect(dialog).toHaveCount(0);
  expect(await (await page.request.get(path)).json()).toMatchObject({
    assignee_id:newId,description:'Materialliste abstimmen.',
  });
});
