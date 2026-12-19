import { expect,test,type Page } from '@playwright/test';
import { project,projectByName,signIn } from './session';

const projectName='Büroinstallation Westflügel';
const conflict='Die Karte steht inzwischen in einer anderen Spalte. Starte das Verschieben erneut.';

function column(page:Page,name:string) {
  return page.getByRole('region',{name:'Kanban',exact:true}).getByRole('region',{name,exact:true});
}

async function setup(page:Page) {
  await signIn(page);
  const current=await projectByName(page,projectName);
  const headers={Origin:new URL(page.url()).origin};
  const title=`Abnahme abstimmen ${crypto.randomUUID().slice(0,8)}`;
  const create=await page.request.post('/api/v1/tasks',{headers,data:{project_id:current.id,name:title}});
  expect(create.status()).toBe(201);
  const task=await create.json();
  await page.reload();
  await project(page,projectName);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  return {title,headers,projectId:current.id,taskPath:'/api/v1/tasks/'+task.id,movePath:`/api/v1/projects/${current.id}/kanban/${task.id}`};
}

function waitForMove(page:Page,path:string) {
  return page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===path);
}

test('Veralteter Verschiebedialog erhält die neuere Spaltenzuordnung',async({browser,page})=>{
  const {title,headers,taskPath,movePath}=await setup(page);
  const writer=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    await signIn(await writer.newPage(),'noah@example.test');
    const before=column(page,'Offen').locator('article').filter({hasText:title});
    await before.getByRole('button',{name:'Verschieben',exact:true}).press('Enter');
    const dialog=page.getByRole('dialog',{name:'Karte verschieben'});
    await dialog.getByRole('combobox',{name:'Zielspalte'}).selectOption('review');
    const other=await writer.request.patch(movePath,{headers,data:{status:'doing',before_task_id:null}});
    expect(other.status()).toBe(200);
    const rejected=waitForMove(page,movePath);
    await dialog.getByRole('button',{name:'Karte verschieben'}).press('Enter');
    const response=await rejected;
    expect(response.status()).toBe(409);
    expect(response.request().postDataJSON()).toMatchObject({expected_status:'todo',status:'review'});
    expect(await response.json()).toMatchObject({code:'kanban_source_changed'});
    await expect(dialog.getByRole('alert')).toHaveText(conflict);
    expect(await (await writer.request.get(taskPath)).json()).toMatchObject({status:'doing'});

    await page.keyboard.press('Escape');
    const current=column(page,'In Arbeit').locator('article').filter({hasText:title});
    const move=current.getByRole('button',{name:'Verschieben',exact:true});
    await expect(move).toBeFocused();
    await move.press('Enter');
    await dialog.getByRole('combobox',{name:'Zielspalte'}).selectOption('review');
    const retried=waitForMove(page,movePath);
    await dialog.getByRole('button',{name:'Karte verschieben'}).press('Enter');
    const result=await retried;
    expect(result.status()).toBe(200);
    expect(result.request().postDataJSON()).toMatchObject({expected_status:'doing'});
    await expect(dialog).toHaveCount(0);
    await expect(column(page,'Prüfung').getByRole('button',{name:title,exact:true})).toBeVisible();
  } finally { await writer.close(); }
});

test('Drag-and-drop prüft die Ausgangsspalte vom Beginn des Ziehens',async({page})=>{
  const {title,headers,projectId,taskPath,movePath}=await setup(page);
  for(let index=0;index<16;index++) {
    const other=await page.request.post('/api/v1/tasks',{headers,data:{
      project_id:projectId,status:'doing',name:`Geplante Abstimmung ${index+1}`,
    }});
    expect(other.status()).toBe(201);
  }
  const card=column(page,'Offen').locator('article').filter({hasText:title});
  const destination=column(page,'Erledigt');
  const transfer=await page.evaluateHandle(()=>new DataTransfer());
  await card.dispatchEvent('dragstart',{dataTransfer:transfer});
  expect((await page.request.patch(movePath,{headers,data:{status:'doing',before_task_id:null}})).status()).toBe(200);
  const rejected=waitForMove(page,movePath);
  const bounds=(await destination.boundingBox())!;
  await destination.dispatchEvent('drop',{dataTransfer:transfer,clientY:bounds.y+bounds.height-4});
  const response=await rejected;
  expect(response.request().postDataJSON()).toMatchObject({status:'done',expected_status:'todo'});
  expect(response.status()).toBe(409);
  expect(await response.json()).toMatchObject({code:'kanban_source_changed'});
  const current=column(page,'In Arbeit').locator('article').filter({hasText:title});
  await expect(current.getByRole('alert')).toHaveText(conflict);
  await expect(current.getByRole('alert')).toBeInViewport();
  await expect(current.getByRole('button',{name:title,exact:true})).toBeVisible();
  await expect(destination.getByRole('button',{name:title,exact:true})).toHaveCount(0);
  expect(await (await page.request.get(taskPath)).json()).toMatchObject({status:'doing'});
});

test('Ein Filter während der Antwort blendet den Verschiebekonflikt nicht aus',async({page})=>{
  const {title,headers,movePath}=await setup(page);
  const card=column(page,'Offen').locator('article').filter({hasText:title});
  const destination=column(page,'Erledigt');
  const transfer=await page.evaluateHandle(()=>new DataTransfer());
  await card.dispatchEvent('dragstart',{dataTransfer:transfer});
  expect((await page.request.patch(movePath,{headers,data:{status:'doing',before_task_id:null}})).status()).toBe(200);

  let signal!:()=>void;
  let release!:()=>void;
  const received=new Promise<void>(resolve=>{signal=resolve;});
  const wait=new Promise<void>(resolve=>{release=resolve;});
  await page.route(url=>url.pathname===movePath,async route=>{
    const response=await route.fetch();
    expect(response.status()).toBe(409);
    signal();
    await wait;
    await route.fulfill({response});
  },{times:1});
  try {
    await destination.dispatchEvent('drop',{dataTransfer:transfer});
    await received;
    const search=page.getByRole('searchbox',{name:'Aufgaben suchen'});
    await search.fill('Andere, nicht betroffene Aufgabe');
    release();
    const alert=page.getByRole('alert').filter({hasText:conflict});
    await expect(alert).toBeInViewport();
    await expect(search).toBeFocused();
    expect(await page.getByRole('region',{name:'Kanban',exact:true}).getByRole('alert').count()).toBe(0);
    await search.fill('');
    await expect(column(page,'In Arbeit').locator('article').filter({hasText:title}).getByRole('alert')).toBeVisible();
  } finally { release(); }
});
