import { expect, test, type Locator, type Page } from '@playwright/test';
import { projectResponse } from '../src/server/contracts';
import { projectStageDialog } from './project-stage-dialog';
import { holdRoute, project, signIn } from './session';

test('Fehlende Referenzen sperren nur den betreffenden Projektübergang bis zum Speichern',async({page})=>{
  await page.setViewportSize({width:375,height:812});
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contacts=await page.request.get('/api/v1/contacts');
  expect(contacts.ok()).toBeTruthy();
  const name='Muster Referenzen '+crypto.randomUUID().slice(0,8);
  const response=await page.request.post('/api/v1/projects',{headers,data:{name,contact_id:(await contacts.json())[0].id}});
  expect(response.status()).toBe(201);
  const path='/api/v1/projects/'+(await response.json()).id;
  await page.reload();
  await page.getByRole('button',{name:'Menü',exact:true}).click();
  await project(page,name);
  const actions=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Auftrag und Abrechnung',exact:true})});
  const offer=actions.getByRole('button',{name:'Angebot',exact:true});
  const completed=actions.getByRole('button',{name:'Abgerechnet',exact:true});
  const cancel=actions.getByRole('button',{name:'Abgesagt',exact:true});
  const save=actions.getByRole('button',{name:'Referenzen speichern',exact:true});
  async function expectRejectedStage(stage:string,currentStage:string,message:string) {
    const blocked=await page.request.patch(path+'/stage',{headers,data:{stage}});
    expect(blocked.status()).toBe(409);
    expect(await blocked.json()).toMatchObject({error:message});
    expect(await (await page.request.get(path)).json()).toMatchObject({stage:currentStage});
  }

  await actions.getByRole('button',{name:'Planung',exact:true}).click();
  const offerHint=actions.getByText('Für „Angebot“ zuerst das Feld „Angebotsreferenz“ speichern.');
  await expect(offerHint).toBeVisible();
  await expect(offer).toBeDisabled();
  await expect(cancel).toBeEnabled();
  await expectRejectedStage('offered','planning','Zuerst eine Angebotsreferenz erfassen.');
  const offerField=actions.getByLabel('Angebotsreferenz');
  await offerField.fill('ANG-22');
  await expect(offer).toBeDisabled();
  await save.press('Enter');
  await expect(offerHint).toHaveCount(0);
  await expect(offer).toBeEnabled();
  await offer.press('Enter');
  await actions.getByRole('button',{name:'Bestätigt',exact:true}).click();
  await actions.getByRole('button',{name:'In Durchführung',exact:true}).click();

  const invoiceHint=actions.getByText('Für „Abgerechnet“ zuerst das Feld „Rechnungsreferenz“ speichern.');
  await expect(invoiceHint).toBeVisible();
  await expect(completed).toBeDisabled();
  await expect(projectStageDialog(page,'Abgerechnet').dialog).toBeHidden();
  await expect(cancel).toBeEnabled();
  await expectRejectedStage('complete','running','Zuerst eine Rechnungsreferenz erfassen.');
  await actions.getByLabel('Rechnungsreferenz').fill('RE-22');
  await expect(completed).toBeDisabled();
  await save.press('Enter');
  await expect(invoiceHint).toHaveCount(0);
  await expect(completed).toBeEnabled();
  await completed.press('Enter');
  const {dialog,confirm,cancel:abort}=projectStageDialog(page,'Abgerechnet');
  await expect(dialog).toHaveAccessibleDescription(new RegExp(name));
  await expect(dialog).toHaveAccessibleDescription(/offene(?:n)? Reservierungen/i);
  await expect(dialog).toHaveAccessibleDescription(/bereits ausgegeben\w* Gerät/i);
  await expect(dialog).toHaveAccessibleDescription(/Rückgabe|zurück(?:gegeben|geben)/i);
  await expect(abort).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();

  const cleared=await page.request.patch(path,{headers,data:{invoice_ref:''}});
  expect(cleared.ok()).toBeTruthy();
  const rejected=page.waitForResponse(response=>
    new URL(response.url()).pathname===path+'/stage' && response.request().method()==='PATCH');
  await page.keyboard.press('Enter');
  const conflict=await rejected;
  expect(conflict.request().postDataJSON()).toEqual({stage:'complete',expected_stage:'running'});
  expect(conflict.status()).toBe(409);
  await expect(dialog.getByRole('alert')).toHaveText('Zuerst eine Rechnungsreferenz erfassen.');
  await expect(page.getByText('Projektstatus: Abgerechnet.',{exact:true})).toHaveCount(0);
  expect(await (await page.request.get(path)).json()).toMatchObject({stage:'running',invoice_ref:''});
  await dialog.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(completed).toBeFocused();

  const restored=await page.request.patch(path,{headers,data:{invoice_ref:'RE-22'}});
  expect(restored.ok()).toBeTruthy();
  await page.keyboard.press('Enter');
  await expect(abort).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  const confirmed=page.waitForResponse(response=>
    new URL(response.url()).pathname===path+'/stage' && response.request().method()==='PATCH');
  await page.keyboard.press('Enter');
  expect((await confirmed).request().postDataJSON()).toEqual({stage:'complete',expected_stage:'running'});
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('status').getByText('Projektstatus: Abgerechnet.')).toBeVisible();
  expect(await (await page.request.get(path)).json()).toMatchObject({stage:'complete',offer_ref:'ANG-22',invoice_ref:'RE-22'});
});

test('Eine gespeicherte Haben-Angebots-ID genügt bei deaktivierter Anbindung',async({page})=>{
  const record=projectResponse.parse({
    id:'a1c8e5aa-981a-4968-b08d-379612166e8b',name:'Verknüpfter Musterauftrag',stage:'planning',
    contact_id:'59418d14-ff9e-414e-aa1c-cf992d7b7bb3',notes:'',due:null,offer_ref:'',invoice_ref:'',
    external_link:'',communication_note:'',haben_offer_id:'59418d14-ff9e-414e-aa1c-cf992d7b7bb2',
    haben_offer:null,cost_center:'',zammad_ticket_id:null,zammad_ticket_origin:null,zammad_ticket_revision:null,
  });
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[record]}));
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:false,zammad:false}}));
  await signIn(page);
  await project(page,record.name);
  await expect(page.getByRole('button',{name:'Angebot',exact:true})).toBeEnabled();
  await expect(page.getByText(/zuerst das Feld/)).toHaveCount(0);
  await expect(page.getByText('Haben-Angebot',{exact:true})).toHaveCount(0);
});


async function expectConflictAfterFocusChange(page:Page,path:string,save:Locator,alert:Locator,message:string) {
  const held=holdRoute();
  await page.route('**'+path,held.resolve,{times:1});
  await save.press('Enter');
  const route=await held.request;
  expect(route.request().method()).toBe('PATCH');
  const response=await route.fetch();
  expect(response.status()).toBe(409);

  const projectName=page.getByRole('textbox',{name:'Projektname',exact:true});
  await projectName.evaluate(input=>input.scrollIntoView({block:'center'}));
  await projectName.click();
  await expect(projectName).toBeFocused();
  await expect(projectName).toBeInViewport({ratio:1});
  const scrollY=await page.evaluate(()=>window.scrollY);

  await route.fulfill({response});
  await expect(alert).toHaveText(message);
  await page.evaluate(()=>new Promise<void>(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  await expect(projectName).toBeFocused();
  await expect(projectName).toBeInViewport({ratio:1});
  expect(await page.evaluate(()=>window.scrollY)).toBe(scrollY);
}

test('Veraltetes Referenzformular meldet den Abrechnungskonflikt am Smartphone beim Speichern',async({page,browser})=>{
  await page.setViewportSize({width:375,height:812});
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contact=(await (await page.request.get('/api/v1/contacts')).json())[0];
  const name='Muster Abschluss '+crypto.randomUUID().slice(0,8);
  const created=await page.request.post('/api/v1/projects',{
    headers,data:{name,contact_id:contact.id,offer_ref:'ANG-295',invoice_ref:'RE-295'},
  });
  expect(created.status()).toBe(201);
  const path='/api/v1/projects/'+(await created.json()).id;
  for(const stage of ['planning','offered','confirmed','running']) {
    expect((await page.request.patch(path+'/stage',{headers,data:{stage}})).ok()).toBeTruthy();
  }
  await page.reload();
  await page.getByRole('button',{name:'Menü',exact:true}).click();
  await project(page,name);
  const form=page.locator('form').filter({has:page.getByRole('button',{name:'Referenzen speichern',exact:true})});
  const invoice=form.getByLabel('Rechnungsreferenz');
  const save=form.getByRole('button',{name:'Referenzen speichern',exact:true});
  const message='Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.';
  await invoice.fill('');
  await page.keyboard.press('Tab');
  await expect(save).toBeFocused();
  await save.evaluate(button=>{
    button.scrollIntoView({block:'end'});
    window.scrollBy(0,4);
  });
  await expect(save).toBeInViewport({ratio:1});

  const colleague=await browser.newPage({baseURL:new URL(page.url()).origin});
  try {
    await signIn(colleague);
    expect((await colleague.request.patch(path+'/stage',{headers,data:{stage:'complete'}})).ok()).toBeTruthy();
    const conflict=page.waitForResponse(response=>new URL(response.url()).pathname===path && response.request().method()==='PATCH');
    await page.keyboard.press('Enter');
    expect((await conflict).status()).toBe(409);
    const alert=page.getByRole('alert');
    await expect(alert).toHaveText(message);
    await expect(alert).toBeInViewport({ratio:1});
    await expect(save).toBeInViewport({ratio:1});
    await expect(form.getByRole('alert')).toHaveText(message);
    await expect(save).toBeFocused();
    await expect(save).toHaveAccessibleDescription(message);
    await expect(invoice).toHaveValue('');
    expect(await (await colleague.request.get(path)).json()).toMatchObject({stage:'complete',invoice_ref:'RE-295'});
    await expectConflictAfterFocusChange(page,path,save,alert,message);

    await page.reload();
    await expect(page.getByText(message,{exact:true})).toBeVisible();
    await invoice.fill('   ');
    await save.press('Enter');
    await expect(invoice).toBeFocused();
    await expect(invoice).toHaveAttribute('aria-invalid','true');
    await invoice.fill('RE-295-Korrektur');
    await save.press('Enter');
    await expect(page.getByText('Referenzen gespeichert.',{exact:true})).toBeVisible();

    const storedReference='RE-295-Extern\nNord';
    expect((await page.request.patch(path,{headers,data:{invoice_ref:storedReference}})).ok()).toBeTruthy();
    await page.reload();
    await expect(invoice).toHaveValue('RE-295-ExternNord');
    expect((await colleague.request.patch(path,{headers,data:{invoice_ref:'RE-295-Neuer'}})).ok()).toBeTruthy();
    const write=page.waitForResponse(response=>new URL(response.url()).pathname===path && response.request().method()==='PATCH');
    await page.getByLabel('Angebotsreferenz').fill('ANG-295-Korrektur');
    await save.press('Enter');
    expect((await write).request().postDataJSON()).toEqual({
      offer_ref:'ANG-295-Korrektur',expected_fields:{offer_ref:'ANG-295'},
    });
    expect(await (await colleague.request.get(path)).json()).toMatchObject({
      stage:'complete',invoice_ref:'RE-295-Neuer',offer_ref:'ANG-295-Korrektur',
    });
  } finally {
    await colleague.close();
  }
});
