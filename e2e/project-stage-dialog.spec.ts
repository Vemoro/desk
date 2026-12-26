import { expect, test, type Page } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { holdRoute, signIn } from './session';

for(const mobile of [false,true]) test.describe(mobile?'Smartphone':'Desktop',()=>{
  if(mobile) test.use({viewport:{width:375,height:812},hasTouch:true,isMobile:true});

  for(const theme of ['light','dark']) test('Statusbestätigungen lassen sich abbrechen ('+theme+')',async({page})=>{
    const path=await openRunningProject(page);
    if(theme==='dark') {
      const menu=page.getByRole('button',{name:'Menü',exact:true});
      if(mobile) await menu.tap();
      await page.getByRole('button',{name:'Dunkles Design'}).click();
      if(mobile && await menu.isVisible()) await menu.tap();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);

    const writes:unknown[]=[];
    page.on('request',request=>{
      if(request.method()==='PATCH' && new URL(request.url()).pathname===path+'/stage')
        writes.push(request.postDataJSON());
    });
    for(const stage of ['Abgesagt','Abgerechnet'] as const) {
      const trigger=page.getByRole('button',{name:stage,exact:true});
      const {dialog,cancel,confirm}=projectStageDialog(page,stage);
      if(mobile) await trigger.tap();
      else await trigger.press('Enter');
      await expect(dialog).toBeInViewport({ratio:1});
      await expect(cancel).toBeInViewport({ratio:1});
      await expect(confirm).toBeInViewport({ratio:1});
      await expect(cancel).toBeFocused();
      await expect(dialog.getByText(/Für dieses Projekt .*offen\./)).toHaveCount(0);
      if(mobile) await cancel.tap();
      else {
        await page.keyboard.press('Shift+Tab');
        await expect(confirm).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(cancel).toBeFocused();
        await page.keyboard.press('Enter');
      }
      await expect(dialog).toBeHidden();
      await expect(trigger).toBeFocused();
    }
    expect(writes).toEqual([]);
  });
});

async function openRunningProject(page:Page) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contact=await page.request.post('/api/v1/contacts',{headers,data:{name:'Muster Statusdialog'}});
  expect(contact.status()).toBe(201);
  const name='Muster Statusdialog '+crypto.randomUUID().slice(0,8);
  const created=await page.request.post('/api/v1/projects',{headers,data:{
    name,contact_id:(await contact.json()).id,offer_ref:'ANG-313',invoice_ref:'RE-313',
  }});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  const path='/api/v1/projects/'+id;
  for(const stage of ['planning','offered','confirmed','running']) {
    expect((await page.request.patch(path+'/stage',{headers,data:{stage}})).ok()).toBeTruthy();
  }
  await page.reload();
  await page.goto('/#projects/'+id);
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  return path;
}

for (const dismissal of ['Escape','Abbrechen']) test('Fokusersatz bei zwischenzeitlich deaktiviertem Auslöser ('+dismissal+')',async({page})=>{
  const path=await openRunningProject(page);
  const write=holdRoute();
  await page.route('**'+path,route=>{
    if(route.request().method()==='PATCH') { write.resolve(route); return; }
    return route.continue();
  });
  const trigger=page.locator('button').filter({hasText:/^Abgerechnet$/});
  const {dialog,cancel}=projectStageDialog(page,'Abgerechnet');
  let stageWrites=0;
  page.on('request',req=>{
    if (new URL(req.url()).pathname===path+'/stage' && req.method()==='PATCH') stageWrites++;
  });
  await page.getByLabel('Rechnungsreferenz').fill('');
  await page.getByRole('button',{name:'Referenzen speichern',exact:true}).click();
  const referencePatch=await write.request;
  await expect(trigger).toBeEnabled();
  await trigger.press('Enter');
  await expect(dialog).toBeVisible();
  await referencePatch.continue();
  await expect(trigger).toBeDisabled();
  if(dismissal==='Escape') await page.keyboard.press('Escape');
  else await cancel.click();
  await expect(dialog).toBeHidden();
  expect(stageWrites).toBe(0);
  expect(await (await page.request.get(path)).json()).toMatchObject({stage:'running',invoice_ref:''});
  await expect(page.getByRole('heading',{name:'Auftrag und Abrechnung',exact:true})).toBeFocused();
});

async function createStageTask(page:Page,projectId:string,fields:{name:string;status?:string;due?:string;assignee_id?:string}) {
  const headers={Origin:new URL(page.url()).origin};
  const response=await page.request.post('/api/v1/tasks',{headers,data:{project_id:projectId,...fields}});
  expect(response.status()).toBe(201);
  return await response.json() as {id:string;name:string};
}

async function createStageTasks(page:Page,path:string) {
  const project=(await (await page.request.get(path)).json()) as {id:string;contact_id:string};
  const account=(await (await page.request.get('/api/v1/me')).json()) as {id:string};
  const headers={Origin:new URL(page.url()).origin};
  const suffix=project.id.slice(0,8);
  const control=await page.request.post('/api/v1/projects',{headers,data:{name:'Aktiver Kontrollauftrag '+suffix,contact_id:project.contact_id}});
  expect(control.status()).toBe(201);
  const controlTask=await createStageTask(page,(await control.json()).id,{name:'Kontrolltermin '+suffix,due:'2001-01-02'});
  const dated=await createStageTask(page,project.id,{name:'Dokumentation '+suffix,due:'2001-01-02',assignee_id:account.id});
  const doing=await createStageTask(page,project.id,{name:'Materialliste '+suffix,status:'doing'});
  const review=await createStageTask(page,project.id,{name:'Nachweise '+suffix,status:'review'});
  const done=await createStageTask(page,project.id,{name:'Vorbereitung '+suffix,status:'done',due:'2001-01-02'});
  return {controlTask,dated,cards:[dated,doing,review,done]};
}

async function readStageTasks(page:Page,cards:{id:string}[]) {
  return Promise.all(cards.map(async ({id})=>{
    const response=await page.request.get('/api/v1/tasks/'+id);
    expect(response.ok()).toBeTruthy();
    return response.json();
  }));
}

for (const [label,stage] of [['Abgerechnet','complete'],['Abgesagt','cancelled']] as const) {
  test(`Offene Aufgaben bleiben beim Statuswechsel ${label} im Kanban`,async({page})=>{
    const path=await openRunningProject(page);
    const {controlTask,dated,cards}=await createStageTasks(page,path);
    const before=await readStageTasks(page,cards);
    const id=path.slice(path.lastIndexOf('/')+1);

    await page.goto('/');
    await page.reload();
    await expect(page.getByRole('link',{name:dated.name,exact:true})).toBeVisible();
    await expect(page.getByRole('link',{name:controlTask.name,exact:true})).toBeVisible();
    await page.getByLabel('Aufgaben anzeigen').selectOption('unassigned');
    await expect(page.getByRole('link',{name:dated.name,exact:true})).toHaveCount(0);
    await page.goto(`/#projects/${id}/tasks`);
    await page.getByRole('searchbox',{name:'Aufgaben suchen'}).fill('Keine dieser Aufgaben');
    await expect(page.getByText('Keine Aufgaben für diese Suche.')).toBeVisible();
    await page.getByRole('link',{name:'Überblick',exact:true}).click();

    const trigger=page.getByRole('button',{name:label,exact:true});
    const {dialog,cancel,confirm}=projectStageDialog(page,label);
    await trigger.press('Enter');
    await expect(dialog.getByText(/Für dieses Projekt sind 3 Aufgaben offen\./)).toBeVisible();
    await expect(dialog.getByText(/fallen danach aus „Fällige Aufgaben“/)).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription(/Für dieses Projekt sind 3 Aufgaben offen\./);
    await expect(cancel).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    expect(await (await page.request.get(path)).json()).toMatchObject({stage:'running'});
    expect(await readStageTasks(page,cards)).toEqual(before);

    await trigger.click();
    await confirm.click();
    await expect(dialog).toBeHidden();
    expect(await (await page.request.get(path)).json()).toMatchObject({stage});

    await page.goto('/');
    await expect(page.getByRole('link',{name:controlTask.name,exact:true})).toBeVisible();
    await expect(page.getByRole('link',{name:dated.name,exact:true})).toHaveCount(0);
    await page.goto(`/#projects/${id}/tasks`);
    const board=page.getByRole('region',{name:'Kanban',exact:true});
    for (const card of cards) await expect(board.getByText(card.name,{exact:true})).toBeVisible();
    expect(await readStageTasks(page,cards)).toEqual(before);
  });
}

test('Statusdialog verwendet die Einzahl für eine offene Aufgabe',async({page})=>{
  const path=await openRunningProject(page);
  await createStageTask(page,path.slice(path.lastIndexOf('/')+1),{name:'Eine offene Abnahme'});
  await page.reload();
  await page.getByRole('button',{name:'Abgerechnet',exact:true}).click();
  const {dialog}=projectStageDialog(page,'Abgerechnet');
  await expect(dialog.getByText(/Für dieses Projekt ist 1 Aufgabe offen\./)).toBeVisible();
});
