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
