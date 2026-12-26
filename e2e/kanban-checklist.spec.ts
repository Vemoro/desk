import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

type Task={id:string;name:string;project_id:string;status:string;assignee_id:string|null;due:string|null;description:string;kanban_position:number};
const taskRoute='/api/v1/tasks';
const projectRoute='/api/v1/projects';
const dialog=(page:Page)=>page.getByRole('dialog',{name:'Aufgaben übernehmen'});
const open=(page:Page)=>page.getByRole('button',{name:'Aufgaben übernehmen',exact:true});
const sourceChoice=(page:Page)=>dialog(page).getByLabel('Quellprojekt');
const save=(page:Page)=>dialog(page).getByRole('button',{name:'Ausgewählte Titel übernehmen'});
const preview=(page:Page)=>dialog(page).getByRole('list',{name:'Reihenfolge der Übernahme'});
const picker=(page:Page)=>page.getByRole('dialog',{name:'Quellprojekt wählen'});
const searchSource=(page:Page)=>picker(page).getByRole('searchbox',{name:'Einträge suchen'});

async function chooseSource(page:Page,name:string) {
  await expect(sourceChoice(page)).toBeEnabled();
  await sourceChoice(page).press('Enter');
  await searchSource(page).fill(name);
  await searchSource(page).press('Enter');
  await expect(picker(page)).toHaveCount(0);
  await expect(sourceChoice(page)).toBeFocused();
}

async function fixture(page:Page) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contact=(await (await page.request.get('/api/v1/contacts')).json())[0];
  const {id:assignee}=await (await page.request.get('/api/v1/me')).json();
  const suffix=crypto.randomUUID().slice(0,8);
  const createProject=async(name:string)=>{
    const response=await page.request.post(projectRoute,{headers,data:{name:`${name} ${suffix}`,contact_id:contact.id,
      offer_ref:'ANG-369',invoice_ref:'RE-369',notes:'Nur im ursprünglichen Projekt.'}});
    expect(response.status()).toBe(201);
    return await response.json() as {id:string;name:string};
  };
  const [source,target,empty]=await Promise.all([
    createProject('Frühere Büroinstallation'),createProject('Neue Büroinstallation'),createProject('Leeres Projekt'),
  ]);
  const createTask=async(projectId:string,name:string,status='todo')=>{
    const response=await page.request.post(taskRoute,{headers,data:{project_id:projectId,name,status,
      ...projectId===source.id?{description:'Alte Notiz',due:'2028-05-17',assignee_id:assignee}:{} }});
    expect(response.status()).toBe(201);
    return await response.json() as Task;
  };
  const first=await createTask(source.id,'Zugang abstimmen','done');
  const second=await createTask(source.id,'Zugang abstimmen','review');
  const third=await createTask(source.id,'Abnahme vereinbaren','done');
  await createTask(source.id,'Alten Schlüssel zurückgeben','done');
  const existing=await createTask(target.id,'Vorhandener Schritt');
  for(const stage of ['planning','offered','confirmed','running','complete']) {
    expect((await page.request.patch(`${projectRoute}/${source.id}/stage`,{headers,data:{stage}})).status()).toBe(200);
  }
  await page.goto(`/#projects/${target.id}/tasks`);
  await page.reload();
  await expect(page.getByRole('heading',{name:target.name,exact:true})).toBeVisible();
  return {source,target,empty,first,second,third,existing,headers};
}

async function targetTasks(page:Page,target:string) {
  const tasks=await (await page.request.get(taskRoute+'/kanban')).json() as Task[];
  return tasks.filter(task=>task.project_id===target).sort((a,b)=>a.kanban_position-b.kanban_position);
}

test.describe('Aufgabenübernahme am Smartphone',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});
  test('übernimmt drei ausgewählte Titel eines abgerechneten Projekts in Vorschau-Reihenfolge',async({page})=>{
    const {source,target,empty,existing}=await fixture(page);
    await page.getByRole('searchbox',{name:'Aufgaben suchen'}).fill('Nur andere Treffer');
    await open(page).press('Enter');
    await expect(sourceChoice(page)).toBeFocused();
    await sourceChoice(page).press('Enter');
    await searchSource(page).fill(target.name);
    await expect(picker(page).getByText('Keine passenden Einträge.')).toBeVisible();
    await searchSource(page).press('Escape');
    await expect(picker(page)).toHaveCount(0);
    await expect(sourceChoice(page)).toBeFocused();
    await chooseSource(page,empty.name);
    await expect(dialog(page).getByText('Dieses Projekt hat keine Aufgaben.')).toBeVisible();
    await expect(save(page)).toBeDisabled();
    await chooseSource(page,source.name);
    await expect(save(page)).toBeDisabled();
    await sourceChoice(page).press('Escape');
    await expect(open(page)).toBeFocused();
    expect((await targetTasks(page,target.id)).map(task=>task.id)).toEqual([existing.id]);

    await open(page).tap();
    await sourceChoice(page).tap();
    await searchSource(page).fill(source.name);
    await picker(page).getByRole('button',{name:new RegExp(source.name)}).tap();
    await dialog(page).getByRole('checkbox',{name:/Abnahme vereinbaren/}).tap();
    await dialog(page).getByRole('checkbox',{name:/Zugang abstimmen Erledigt/}).press('Space');
    await dialog(page).getByRole('checkbox',{name:/Zugang abstimmen Prüfung/}).tap();
    await expect(preview(page).getByRole('listitem')).toHaveText(['Zugang abstimmen','Zugang abstimmen','Abnahme vereinbaren']);
    await save(page).tap();
    await expect(dialog(page)).toHaveCount(0);
    await expect(open(page)).toBeFocused();
    await expect(page.getByText('3 Aufgabentitel übernommen.',{exact:true})).toBeVisible();
    await expect(page.getByText('Keine Aufgaben für diese Suche.')).toBeVisible();
    const tasks=await targetTasks(page,target.id);
    expect(tasks.map(task=>task.name)).toEqual(['Vorhandener Schritt','Zugang abstimmen','Zugang abstimmen','Abnahme vereinbaren']);
    expect(tasks[0].id).toBe(existing.id);
    for (const task of tasks.slice(1)) expect(task).toMatchObject({status:'todo',assignee_id:null,due:null,description:''});
    const original=await targetTasks(page,source.id);
    expect(original).toHaveLength(4);
    expect(original.every(task=>task.description==='Alte Notiz' && task.assignee_id!==null && task.due!==null)).toBe(true);
  });
});

test('veraltete Vorschau erzwingt neue Auswahl und ein verlorenes Ergebnis bleibt wiederholbar',async({page})=>{
  const {source,target,first,second,existing,headers}=await fixture(page);
  const route=`${projectRoute}/${target.id}/kanban/checklist`;
  const matches=(url:URL)=>url.pathname===route;
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Zugang abstimmen Erledigt/}).check();
  expect((await page.request.patch(taskRoute+'/'+first.id,{headers,data:{name:'Zugang am Seiteneingang klären'}})).status()).toBe(200);
  await save(page).click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Die ausgewählten Quellkarten haben sich geändert. Prüfe die Vorschau erneut.');
  expect((await targetTasks(page,target.id)).map(task=>task.id)).toEqual([existing.id]);
  await dialog(page).getByRole('button',{name:'Vorschau aktualisieren'}).click();
  const renamed=dialog(page).getByRole('checkbox',{name:/Zugang am Seiteneingang klären/});
  await expect(renamed).toBeEnabled();
  await expect(sourceChoice(page)).toBeFocused();
  await expect(save(page)).toBeDisabled();
  await renamed.check();
  await dialog(page).getByRole('checkbox',{name:/Zugang abstimmen Prüfung/}).check();
  let saved:unknown;
  let key:string|undefined;
  await page.route(matches,async interception=>{
    key=interception.request().headers()['idempotency-key'];
    const response=await interception.fetch();
    expect(response.status()).toBe(201);
    saved=await response.json();
    await interception.abort('failed');
  },{times:1});
  await save(page).click();
  const retry=dialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden'});
  await expect(retry).toBeFocused();
  expect(key).toBeTruthy();
  expect((await page.request.patch(taskRoute+'/'+second.id,{headers,data:{name:'Quelltitel nach Übernahme geändert'}})).status()).toBe(200);
  await page.reload();
  await open(page).click();
  await expect(preview(page).getByRole('listitem')).toHaveText(['Zugang abstimmen','Zugang am Seiteneingang klären']);
  const confirmed=page.waitForResponse(response=>matches(new URL(response.url())) && response.request().method()==='POST');
  await retry.press('Enter');
  const result=await confirmed;
  expect(result.request().headers()['idempotency-key']).toBe(key);
  expect(result.status()).toBe(201);
  expect(await result.json()).toEqual(saved);
  await expect(dialog(page)).toHaveCount(0);
  expect((await targetTasks(page,target.id)).map(task=>task.name)).toEqual([
    'Vorhandener Schritt','Zugang abstimmen','Zugang am Seiteneingang klären',
  ]);
});

test('ein ungespeicherter Wiederholversuch verlangt nach einer Quelländerung direkt eine neue Vorschau',async({page})=>{
  const {source,target,empty,first,existing,headers}=await fixture(page);
  const route=`${projectRoute}/${target.id}/kanban/checklist`;
  await open(page).click();
  await chooseSource(page,source.name);
  await dialog(page).getByRole('checkbox',{name:/Zugang abstimmen Erledigt/}).check();
  await page.route(url=>url.pathname===route,interception=>interception.abort('failed'),{times:1});
  await save(page).click();
  const retry=dialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden'});
  await expect(retry).toBeVisible();
  expect((await targetTasks(page,target.id)).map(task=>task.id)).toEqual([existing.id]);
  expect((await page.request.patch(taskRoute+'/'+first.id,{headers,data:{name:'Aktueller Quelltitel'}})).status()).toBe(200);
  await page.reload();
  await open(page).click();
  await expect(preview(page).getByRole('listitem')).toHaveText('Zugang abstimmen');
  await retry.click();
  await expect(dialog(page).getByRole('alert')).toHaveText('Die ausgewählten Quellkarten haben sich geändert. Prüfe die Vorschau erneut.');
  await expect(retry).toHaveCount(0);
  await dialog(page).getByRole('button',{name:'Vorschau aktualisieren'}).click();
  await expect(dialog(page).getByRole('checkbox',{name:/Aktueller Quelltitel/})).toBeEnabled();
  await expect(sourceChoice(page)).toHaveValue(source.name);
  await chooseSource(page,empty.name);
  await chooseSource(page,source.name);
  await expect(dialog(page).getByRole('checkbox',{name:/Aktueller Quelltitel/})).toBeVisible();
  await expect(dialog(page).getByRole('checkbox',{name:/Aktueller Quelltitel/})).not.toBeChecked();
  await expect(save(page)).toBeDisabled();
  expect((await targetTasks(page,target.id)).map(task=>task.id)).toEqual([existing.id]);
});
