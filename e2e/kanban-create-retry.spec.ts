import { expect,test,type Page } from '@playwright/test';
import { project,signIn,suppressSessionSignals } from './session';

const path='/api/v1/tasks';
const projectName='Büroinstallation Westflügel';
const isTaskPath=(url:URL)=>url.pathname===path;
const postTask=(page:Page)=>page.waitForResponse(response=>response.request().method()==='POST'&&isTaskPath(new URL(response.url())));
const column=(page:Page,name='Prüfung')=>page.getByRole('region',{name:'Kanban',exact:true}).getByRole('region',{name,exact:true});
const retry=(page:Page)=>column(page).getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
const titleField=(page:Page)=>column(page).getByRole('textbox',{name:'Kartentitel',exact:true});
type Task={id:string;name:string;project_id:string;status:string;kanban_position:number};

async function openKanban(page:Page) {
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
}

async function taskMatches(page:Page,name:string) {
  const response=await page.request.get(path+'/kanban');
  expect(response.status()).toBe(200);
  return ((await response.json()) as Task[]).filter(task=>task.name===name);
}

async function loseSavedResponse(page:Page) {
  const name=`Materialabnahme ${crypto.randomUUID().slice(0,8)}`;
  await column(page).getByText('Karte hinzufügen',{exact:true}).click();
  await titleField(page).fill(name);
  let key:string|undefined;
  let account:string|undefined;
  let created:Task|undefined;
  await page.route(isTaskPath,async route=>{
    const request=route.request();
    if(request.method()!=='POST') return route.continue();
    key=request.headers()['idempotency-key'];
    account=request.headers()['desk-expected-account'];
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    created=await response.json() as Task;
    await route.abort('failed');
  });
  await titleField(page).press('Enter');
  await expect(retry(page)).toBeVisible();
  await expect(retry(page)).toBeFocused();
  await page.unroute(isTaskPath);
  expect(key).toBeTruthy();
  expect(account).toBeTruthy();
  expect(created).toMatchObject({name,status:'review'});
  expect(await taskMatches(page,name)).toMatchObject([{id:created!.id,status:'review',kanban_position:expect.any(Number)}]);
  return {name,key,account,created:created!};
}

async function recover(page:Page,saved:Awaited<ReturnType<typeof loseSavedResponse>>) {
  const recovered=postTask(page);
  await retry(page).press('Enter');
  const response=await recovered;
  expect(response.status()).toBe(201);
  expect(response.request().headers()['idempotency-key']).toBe(saved.key);
  expect(response.request().headers()['desk-expected-account']).toBe(saved.account);
  expect(await response.json()).toEqual(saved.created);
  await expect(retry(page)).toHaveCount(0);
  await expect(titleField(page)).toBeEmpty();
  await expect(titleField(page)).toBeFocused();
  expect(await taskMatches(page,saved.name)).toMatchObject([
    {id:saved.created.id,project_id:saved.created.project_id,status:'review',kanban_position:expect.any(Number)},
  ]);
}

test('Kanban prüft die gespeicherte Karte nach Neuladen und hält Fokus und Spalte',async({page})=>{
  await signIn(page);
  await openKanban(page);
  const saved=await loseSavedResponse(page);
  await page.reload();
  await expect(retry(page)).toBeVisible();
  await expect(titleField(page)).toHaveValue(saved.name);
  await expect(column(page,'Offen').getByRole('button',{name:'Letzten Vorgang erneut senden'})).toHaveCount(0);
  await recover(page,saved);
});

async function logout(page:Page) {
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
}

test('Ein Kontowechsel im zweiten Tab legt keine Karte unter dem neuen Konto an',async({context,page})=>{
  await suppressSessionSignals(page);
  await signIn(page);
  await openKanban(page);
  const saved=await loseSavedResponse(page);
  const other=await context.newPage();
  await other.goto('/');
  await expect(other.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await logout(other);
  await signIn(other,'noah@example.test');
  const rejected=postTask(page);
  await retry(page).press('Enter');
  const response=await rejected;
  expect(response.status()).toBe(403);
  expect(response.request().headers()['idempotency-key']).toBe(saved.key);
  expect(response.request().headers()['desk-expected-account']).toBe(saved.account);
  expect(await taskMatches(page,saved.name)).toMatchObject([{id:saved.created.id}]);
  await expect(retry(page)).toBeVisible();

  await logout(other);
  await signIn(other);
  await recover(page,saved);
});

test('Zurückgekehrte Schnellerfassung räumt den bestätigten Entwurf auf',async({page})=>{
  await signIn(page);
  await openKanban(page);
  const title=`Ansichtswechsel ${crypto.randomUUID().slice(0,8)}`;
  await column(page).getByText('Karte hinzufügen',{exact:true}).click();
  await titleField(page).fill(title);
  let requestSaved!:(task:Task)=>void;
  let releaseReply!:()=>void;
  const stored=new Promise<Task>(resolve=>{requestSaved=resolve;});
  const reply=new Promise<void>(resolve=>{releaseReply=resolve;});
  await page.route(isTaskPath,async route=>{
    if(route.request().method()!=='POST') return route.continue();
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    requestSaved(await response.json() as Task);
    await reply;
    await route.fulfill({response});
  },{times:1});
  await titleField(page).press('Enter');
  try {
    const saved=await stored;
    await page.getByRole('link',{name:'Überblick',exact:true}).click();
    await expect(titleField(page)).toHaveCount(0);
    await page.getByRole('link',{name:'Kanban',exact:true}).click();
    await expect(titleField(page)).toHaveValue(title);
    await expect(titleField(page)).toBeDisabled();
    const summary=column(page).getByText('Karte hinzufügen',{exact:true});
    await summary.focus();
    await expect(summary).toBeFocused();
    releaseReply();
    await expect(titleField(page)).toBeEnabled();
    await expect(titleField(page)).toBeEmpty();
    await expect(titleField(page)).toBeFocused();
    expect(await taskMatches(page,title)).toMatchObject([{id:saved.id}]);
    await titleField(page).press('Enter');
    expect(await taskMatches(page,title)).toMatchObject([{id:saved.id}]);
  } finally { releaseReply(); }
});
