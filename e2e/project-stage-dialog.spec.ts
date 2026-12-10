import { expect, test } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { signIn } from './session';

for(const mobile of [false,true]) test.describe(mobile?'Smartphone':'Desktop',()=>{
  if(mobile) test.use({viewport:{width:375,height:812},hasTouch:true,isMobile:true});

  for(const theme of ['light','dark']) test('Statusbestätigungen lassen sich abbrechen ('+theme+')',async({page})=>{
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
    const path='/api/v1/projects/'+id+'/stage';
    for(const stage of ['planning','offered','confirmed','running']) {
      expect((await page.request.patch(path,{headers,data:{stage}})).ok()).toBeTruthy();
    }

    await page.reload();
    await page.goto('/#projects/'+id);
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
    if(theme==='dark') {
      const menu=page.getByRole('button',{name:'Menü',exact:true});
      if(mobile) await menu.tap();
      await page.getByRole('button',{name:'Dunkles Design'}).click();
      if(mobile && await menu.isVisible()) await menu.tap();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);

    const writes:unknown[]=[];
    page.on('request',request=>{
      if(request.method()==='PATCH' && new URL(request.url()).pathname===path)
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
