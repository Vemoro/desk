import { expect, test, type Page } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { holdRoute, project, settleResponse, signIn } from './session';

const initialDue='2033-04-15';
const newDue='2033-04-23';
const initialNotes='Bisherige Projektnotiz';
const initialLink='https://vorgaenge.example.test/alt';
const newLink='https://vorgaenge.example.test/neu';
const initialCommunication='Bisherige Kommunikationsnotiz';

async function createProject(page:Page,due:string|null=initialDue) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const suffix=crypto.randomUUID().slice(0,8);
  const name='Muster Projektänderungen '+suffix;
  const contact=await page.request.post('/api/v1/contacts',{headers,data:{name:'Muster Kontakt '+suffix}});
  expect(contact.status()).toBe(201);
  const created=await page.request.post('/api/v1/projects',{headers,data:{
    name,contact_id:(await contact.json()).id,due,notes:initialNotes,cost_center:'PR-'+suffix,
    external_link:initialLink,communication_note:initialCommunication,
  }});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  await page.reload();
  return {id,name,headers,costCenter:'PR-'+suffix};
}

function projectWrites(page:Page,id:string) {
  const writes:Record<string,unknown>[]=[];
  page.on('request',request=>{
    if(request.method()==='PATCH' && new URL(request.url()).pathname==='/api/v1/projects/'+id)
      writes.push(request.postDataJSON());
  });
  return writes;
}

function guarded(fields:Partial<Record<string,string|null>>,expected_fields:Partial<Record<string,string|null>>) {
  return {...fields,expected_fields};
}

function projectForm(page:Page) {
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Projektdaten',exact:true})});
  return {name:panel.getByLabel('Projektname'),due:panel.getByLabel('Termin'),cost:panel.getByLabel('Kostenstelle'),
    notes:panel.getByLabel('Projektnotiz'),save:panel.getByRole('button',{name:'Projektdaten speichern',exact:true})};
}

function referenceForm(page:Page) {
  const dialog=page.getByRole('dialog',{name:/Verweis (bearbeiten|hinzufügen)/});
  return {dialog,trigger:page.getByRole('button',{name:/^Verweis (bearbeiten|hinzufügen)$/}),
    link:dialog.getByLabel('Vorgangslink'),notes:dialog.getByLabel('Kommunikationsnotiz'),
    save:dialog.getByRole('button',{name:'Verweis speichern',exact:true})};
}

function communication(page:Page) {
  return page.getByRole('navigation',{name:'Projektansichten'}).getByRole('link',{name:'Kommunikation',exact:true});
}

const conflictAction='Aktuellen Stand als Grundlage verwenden';

test('Eine konkurrierende Projektnotiz bleibt bis zur ausdrücklichen Wiederholung gespeichert',async({page,browser})=>{
  const {id,name,headers}=await createProject(page);
  const other=await browser.newPage({baseURL:new URL(page.url()).origin});
  try {
    await signIn(other,'noah@example.test');
    await Promise.all([project(page,name),project(other,name)]);
    const first=projectForm(other);
    const edit=projectForm(page);
    await first.notes.fill('Erster gespeicherter Hinweis.');
    await first.save.click();
    await expect(other.getByRole('status')).toHaveText('Projekt gespeichert.');

    const draft='Eigener Entwurf.';
    const path='/api/v1/projects/'+id;
    const writes=projectWrites(page,id);
    const adopt=page.getByRole('button',{name:conflictAction,exact:true});
    await edit.notes.fill(draft);
    await edit.save.click();
    await expect(page.getByRole('alert')).toContainText('Erster gespeicherter Hinweis.');
    await expect(adopt).toBeFocused();
    await expect(edit.save).toBeDisabled();
    await expect(edit.notes).toHaveValue(draft);
    expect(await (await page.request.get(path)).json()).toMatchObject({notes:'Erster gespeicherter Hinweis.'});
    expect(writes).toEqual([guarded({notes:draft},{notes:initialNotes})]);

    await adopt.press('Enter');
    await expect(edit.save).toBeFocused();
    const newer='Noch ein gespeicherter Hinweis.';
    expect((await other.request.patch(path,{headers,data:{notes:newer}})).ok()).toBeTruthy();
    await edit.save.press('Enter');
    await expect(page.getByRole('alert')).toContainText(newer);
    await expect(edit.notes).toHaveValue(draft);
    expect(writes.at(-1)).toEqual(guarded({notes:draft},{notes:'Erster gespeicherter Hinweis.'}));
    await adopt.press('Enter');
    await edit.save.press('Enter');
    await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
    expect(writes.at(-1)).toEqual(guarded({notes:draft},{notes:newer}));
    expect(await (await page.request.get(path)).json()).toMatchObject({notes:draft});
  } finally { await other.close(); }
});

test('Konflikte bei Rechnungsreferenz und Vorgangslink erhalten die jeweiligen Entwürfe',async({page})=>{
  const {id,name,headers}=await createProject(page);
  const path='/api/v1/projects/'+id;
  const originalRef='RE-MUSTER\nNord';
  expect((await page.request.patch(path,{headers,data:{invoice_ref:originalRef}})).ok()).toBeTruthy();
  await page.reload();
  await project(page,name);
  const invoice=page.getByLabel('Rechnungsreferenz',{exact:true});
  const save=page.getByRole('button',{name:'Referenzen speichern',exact:true});
  await expect(invoice).toHaveValue('RE-MUSTERNord');
  const writes=projectWrites(page,id);
  expect((await page.request.patch(path,{headers,data:{invoice_ref:'RE-NEU'}})).ok()).toBeTruthy();
  await invoice.fill('RE-ENTWURF');
  await save.click();
  const adopt=page.getByRole('button',{name:conflictAction,exact:true});
  await expect(adopt).toBeFocused();
  await expect(page.getByRole('alert')).toContainText('RE-NEU');
  await expect(invoice).toHaveValue('RE-ENTWURF');
  expect(writes).toEqual([guarded({invoice_ref:'RE-ENTWURF'},{invoice_ref:originalRef})]);

  await communication(page).click();
  const form=referenceForm(page);
  await form.trigger.click();
  await expect(form.link).toHaveValue(initialLink);
  expect((await page.request.patch(path,{headers,data:{external_link:newLink}})).ok()).toBeTruthy();
  const draft='https://vorgaenge.example.test/entwurf';
  await form.link.fill(draft);
  await form.save.click();
  await expect(form.dialog.getByRole('alert')).toContainText(newLink);
  await expect(form.link).toHaveValue(draft);
  await expect(form.dialog.getByRole('button',{name:conflictAction,exact:true})).toBeFocused();
  await form.dialog.getByRole('button',{name:conflictAction,exact:true}).press('Enter');
  await form.save.press('Enter');
  await expect(form.dialog).toBeHidden();
  await expect(form.trigger).toBeFocused();
  expect(await (await page.request.get(path)).json()).toMatchObject({invoice_ref:'RE-NEU',external_link:draft});
});

test('Getrennte Sitzungen speichern Termin und Projektnotiz unabhängig',async({page,browser})=>{
  const {id,name}=await createProject(page);
  const other=await browser.newPage({baseURL:new URL(page.url()).origin});
  try {
    await signIn(other,'noah@example.test');
    await Promise.all([project(page,name),project(other,name)]);
    const first=projectForm(page);
    const second=projectForm(other);
    const firstWrites=projectWrites(page,id);
    const secondWrites=projectWrites(other,id);
    await first.due.fill(newDue);
    await first.save.click();
    await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
    await expect(second.due).toHaveValue(initialDue);
    await second.notes.fill('Ergänzung aus zweiter Sitzung');
    await second.save.click();
    await expect(other.getByRole('status')).toHaveText('Projekt gespeichert.');
    expect.soft(firstWrites).toEqual([guarded({due:newDue},{due:initialDue})]);
    expect.soft(secondWrites).toEqual([guarded({notes:'Ergänzung aus zweiter Sitzung'},{notes:initialNotes})]);
    await other.reload();
    await expect.soft(second.due).toHaveValue(newDue);
    await expect(second.notes).toHaveValue('Ergänzung aus zweiter Sitzung');
  } finally {
    await other.close();
  }
});

test('Getrennte Sitzungen speichern Vorgangslink und Kommunikationsnotiz unabhängig',async({page,browser})=>{
  const {id,name}=await createProject(page);
  const other=await browser.newPage({baseURL:new URL(page.url()).origin});
  try {
    await signIn(other,'noah@example.test');
    await Promise.all([project(page,name),project(other,name)]);
    await Promise.all([communication(page).click(),communication(other).click()]);
    const first=referenceForm(page);
    const second=referenceForm(other);
    const firstWrites=projectWrites(page,id);
    const secondWrites=projectWrites(other,id);
    await first.trigger.click();
    await second.trigger.click();
    await first.link.fill(newLink);
    await first.save.click();
    await expect(first.dialog).toBeHidden();
    await expect(second.link).toHaveValue(initialLink);
    await second.notes.fill('Rückmeldung aus zweiter Sitzung');
    await second.save.click();
    await expect(second.dialog).toBeHidden();
    expect.soft(firstWrites).toEqual([guarded({external_link:newLink},{external_link:initialLink})]);
    expect.soft(secondWrites).toEqual([guarded({communication_note:'Rückmeldung aus zweiter Sitzung'},{communication_note:initialCommunication})]);
    await other.reload();
    await expect.soft(other.getByRole('link',{name:'Vorgang öffnen'})).toHaveAttribute('href',newLink);
    await expect(other.getByText('Rückmeldung aus zweiter Sitzung',{exact:true})).toBeVisible();
  } finally {
    await other.close();
  }
});

test('Projektdaten übernehmen den normalisierten Stand auch nach einem fehlgeschlagenen Abruf',async({page})=>{
  const {id,name,costCenter}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  await form.save.click();
  await expect(form.save).toBeEnabled();
  await form.name.fill('');
  await form.save.click();
  await expect(form.name).toBeFocused();
  expect.soft(writes).toEqual([]);
  await form.name.fill(name);

  const savedName=name+' bestätigt';
  await page.route('**/api/v1/projects?*',route=>
    route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}}),{times:1});
  await form.name.fill('  '+savedName+'  ');
  await form.save.click();
  const retry=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
  await expect(retry).toBeVisible();
  await expect.soft(form.name).toHaveValue(savedName);
  expect.soft(writes).toEqual([guarded({name:'  '+savedName+'  '},{name})]);

  await form.due.fill('');
  await form.notes.fill('');
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  await form.cost.fill('');
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  expect(writes.slice(-2)).toEqual([
    guarded({due:null,notes:''},{due:initialDue,notes:initialNotes}),
    guarded({cost_center:''},{cost_center:costCenter}),
  ]);
  await page.reload();
  await expect(form.name).toHaveValue(savedName);
  await expect(form.due).toHaveValue('');
  await expect(form.cost).toHaveValue('');
  await expect(form.notes).toHaveValue('');
});

test('Weitere Projektdaten warten nach dem Wiederöffnen des Projekts nur auf den ersten PATCH',async({page})=>{
  const {id,name}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  const savedName=name+' bestätigt';
  const savedNotes='Nach dem Ansichtswechsel ergänzt';
  const firstWrite=holdRoute();
  await page.route('**/api/v1/projects/'+id,firstWrite.resolve,{times:1});

  const projectsList='**/api/v1/projects?*';
  const refreshError={status:503,json:{error:'Simulierter Abruffehler.'}};
  await page.route(projectsList,route=>route.fulfill(refreshError),{times:1});
  const firstRead=holdRoute();
  await page.route(projectsList,firstRead.resolve,{times:1});

  await form.name.fill(savedName);
  await form.save.click();
  const firstRoute=await firstWrite.request;
  const firstResponse=await firstRoute.fetch();
  expect(firstResponse.ok()).toBeTruthy();

  const noteResponse=page.waitForResponse(response=>{
    const request=response.request();
    return request.method()==='PATCH' && new URL(request.url()).pathname==='/api/v1/projects/'+id &&
      request.postDataJSON().notes===savedNotes;
  });
  try {
    await project(page,name);
    await form.notes.fill(savedNotes);
    await form.save.click();
    await expect(page.getByRole('button',{name:'Wird gespeichert …',exact:true})).toBeDisabled();
    await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    expect.soft(writes).toEqual([guarded({name:savedName},{name})]);
  } finally {
    await firstRoute.fulfill({response:firstResponse});
  }

  const pendingRead=await firstRead.request;
  try {
    expect((await noteResponse).ok()).toBeTruthy();
    expect(writes).toEqual([guarded({name:savedName},{name}),guarded({notes:savedNotes},{notes:initialNotes})]);
  } finally {
    await pendingRead.fulfill(refreshError);
  }
  await expect(page.getByRole('button',{name:'Ansicht aktualisieren',exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:savedName,exact:true})).toBeVisible();
  await expect(form.name).toHaveValue(savedName);
  await expect(form.notes).toHaveValue(savedNotes);
});

test('Ansicht aktualisieren erhält den Entwurf und speichert nur die lokale Projektnotiz',async({page})=>{
  const {id,name,headers}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  const draft='Noch nicht gespeicherter Projektentwurf';
  await form.notes.fill(draft);
  await page.route('**/api/v1/projects?*',route=>
    route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}}),{times:1});
  await page.getByRole('button',{name:'Abgesagt',exact:true}).click();
  await projectStageDialog(page,'Abgesagt').confirm.click();
  const retry=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
  await expect(retry).toBeVisible();
  const remoteName=name+' aktualisiert';
  const changed=await page.request.patch('/api/v1/projects/'+id,{headers,data:{name:remoteName}});
  expect(changed.ok()).toBeTruthy();
  await communication(page).click();
  await retry.click();
  await expect(retry).toBeHidden();
  await page.getByRole('link',{name:'Überblick',exact:true}).click();
  await expect(page.getByRole('heading',{name:remoteName,exact:true})).toBeVisible();
  await expect(form.notes).toHaveValue(draft);
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  expect(writes).toEqual([guarded({notes:draft},{notes:initialNotes})]);
  await expect(page.getByRole('heading',{name:remoteName,exact:true})).toBeVisible();
});

test('Ein teilweise eingegebener Termin bleibt bei der Aktualisierung erhalten',async({page})=>{
  const {id,name,headers}=await createProject(page,null);
  await project(page,name);
  await page.route('**/api/v1/projects?*',route=>
    route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}}),{times:1});
  await page.getByRole('button',{name:'Abgesagt',exact:true}).click();
  await projectStageDialog(page,'Abgesagt').confirm.click();
  const refresh=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
  await expect(refresh).toBeVisible();
  const newerName=name+' aktualisiert';
  const saved=await page.request.patch('/api/v1/projects/'+id,{headers,data:{name:newerName}});
  expect(saved.ok()).toBeTruthy();

  const due=projectForm(page).due;
  const fieldsInvalid=()=>due.evaluate((field:HTMLInputElement)=>field.validity.badInput);
  const read=holdRoute();
  await page.route('**/api/v1/projects?*',read.resolve,{times:1});
  await refresh.click();
  const pending=await read.request;
  try {
    await due.click({position:{x:22,y:17}});
    await due.press('ArrowUp');
    await expect.poll(fieldsInvalid).toBe(true);
    await expect(due).toHaveValue('');
  } finally {await pending.continue();}
  await expect(page.getByRole('heading',{name:newerName,exact:true})).toBeVisible();
  await expect.poll(fieldsInvalid).toBe(true);
});

for(const sameField of [false,true]) test(`Eine verspätete PATCH-Antwort erhält den neueren Projektnamen (${sameField?'gleiches Feld':'anderes Feld'})`,async({page,browser})=>{
  const {id,name,headers}=await createProject(page);
  const other=await browser.newPage({baseURL:new URL(page.url()).origin});
  try {
    await signIn(other,'noah@example.test');
    await project(page,name);
    const form=projectForm(page);
    const notes='Parallel gespeicherte Projektnotiz';
    const path='/api/v1/projects/'+id;
    const written=sameField?{name:name+' zuerst gespeichert'}:{notes};
    const savedNotes=sameField?initialNotes:notes;
    const write=holdRoute();
    await page.route('**'+path,write.resolve,{times:1});
    if(sameField) await form.name.fill(name+' zuerst gespeichert');
    else await form.notes.fill(notes);
    await form.save.click();
    const held=await write.request;
    const previous=await held.fetch();
    const newerName=name+' aktualisiert';
    try {
      expect(held.request().postDataJSON()).toEqual(guarded(written,sameField?{name}:{notes:initialNotes}));
      expect(previous.ok()).toBeTruthy();
      expect(await previous.json()).toMatchObject({name, ...written});
      const changed=await other.request.patch(path,{headers,data:{name:newerName}});
      expect(changed.ok()).toBeTruthy();
      await page.getByRole('button',{name:'Abgesagt',exact:true}).click();
      await projectStageDialog(page,'Abgesagt').confirm.click();
      await expect(page.getByRole('heading',{name:newerName,exact:true})).toBeVisible();
      await page.route('**/api/v1/projects?*',route=>
        route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}}),{times:1});
    } finally {await held.fulfill({response:previous});}
    await expect(page.getByRole('button',{name:'Ansicht aktualisieren',exact:true})).toBeVisible();
    const persisted=await other.request.get(path);
    expect(await persisted.json()).toMatchObject({name:newerName,notes:savedNotes});
    await expect(page.getByRole('heading',{name:newerName,exact:true})).toBeVisible();
    await expect(form.name).toHaveValue(newerName);
    await expect(form.notes).toHaveValue(savedNotes);
  } finally {await other.close();}
});

test('Ein nachgeladener Vorgangslink bleibt bei einer offenen Kommunikationsnotiz erhalten',async({page})=>{
  const {id,name,headers}=await createProject(page);
  await project(page,name);
  await page.route('**/api/v1/projects?*',route=>
    route.fulfill({status:503,json:{error:'Simulierter Abruffehler.'}}),{times:1});
  await page.getByRole('button',{name:'Abgesagt',exact:true}).click();
  await projectStageDialog(page,'Abgesagt').confirm.click();
  const retry=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
  await expect(retry).toBeVisible();
  const reread=holdRoute();
  await page.route('**/api/v1/projects?*',reread.resolve,{times:1});
  await retry.click();
  const route=await reread.request;

  const form=referenceForm(page);
  const writes=projectWrites(page,id);
  const draft='Noch nicht gespeicherte Kommunikationsnotiz';
  try {
    await communication(page).click();
    await form.trigger.click();
    await form.notes.fill(draft);
    const changed=await page.request.patch('/api/v1/projects/'+id,{headers,data:{external_link:newLink}});
    expect(changed.ok()).toBeTruthy();
  } finally {
    await route.continue();
  }
  await expect(retry).toBeHidden();
  await expect(form.notes).toHaveValue(draft);
  await form.save.click();
  await expect(form.dialog).toBeHidden();
  expect.soft(writes).toEqual([guarded({communication_note:draft},{communication_note:initialCommunication})]);
  await expect(page.getByRole('link',{name:'Vorgang öffnen'})).toHaveAttribute('href',newLink);

  await form.trigger.click();
  await expect(form.link).toHaveValue(newLink);
  await form.notes.fill('');
  await form.save.click();
  await expect(form.dialog).toBeHidden();
  expect(writes.at(-1)).toEqual(guarded({communication_note:''},{communication_note:draft}));
  await expect(page.getByRole('link',{name:'Vorgang öffnen'})).toHaveAttribute('href',newLink);
  await expect(page.getByText(draft,{exact:true})).toHaveCount(0);
});

for(const mobile of [false,true]) test.describe(mobile?'Smartphone':'Desktop',()=>{
  if(mobile) test.use({viewport:{width:375,height:812},hasTouch:true,isMobile:true});
  for(const theme of ['light','dark']) test('Vorgangsverweis korrigieren und Fokus zurückgeben ('+theme+')',async({page})=>{
    const {id,name}=await createProject(page);
    await page.goto('/#projects/'+id+'/communication');
    await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
    if(theme==='dark') {
      const menu=page.getByRole('button',{name:'Menü',exact:true});
      if(mobile) await menu.tap();
      await page.getByRole('button',{name:'Dunkles Design'}).click();
      if(mobile && await menu.isVisible()) await menu.tap();
    }
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
    const writes=projectWrites(page,id);
    const form=referenceForm(page);
    await form.trigger.click();
    await expect(form.link).toBeFocused();
    await form.save.click();
    await expect(form.dialog).toBeHidden();
    await expect(form.trigger).toBeFocused();
    expect.soft(writes).toEqual([]);

    await form.trigger.click();
    const rejectedLink='ftp://vorgaenge.example.test/unzulaessig';
    await form.link.fill(rejectedLink);
    await form.save.click();
    await expect(form.dialog.getByRole('alert')).toBeVisible();
    await expect(form.link).toBeFocused();
    await expect(form.link).toHaveValue(rejectedLink);
    await expect(form.notes).toHaveValue(initialCommunication);
    await form.link.fill('');
    await form.save.click();
    await expect(form.dialog).toBeHidden();
    await expect(form.trigger).toBeFocused();
    expect.soft(writes.slice(-2)).toEqual([
      guarded({external_link:rejectedLink},{external_link:initialLink}),
      guarded({external_link:''},{external_link:initialLink}),
    ]);
    await expect(page.getByRole('link',{name:'Vorgang öffnen'})).toHaveCount(0);
    await expect(page.getByText(initialCommunication,{exact:true})).toBeVisible();

    await form.trigger.click();
    await expect(form.link).toHaveValue('');
    await expect(form.link).toBeFocused();
    await form.dialog.getByRole('button',{name:'Schließen',exact:true}).click();
    await expect(form.dialog).toBeHidden();
    await expect(form.trigger).toBeFocused();
  });
});

function projectTab(page:Page,name:string) {
  return page.getByRole('navigation',{name:'Projektansichten'}).getByRole('link',{name,exact:true});
}

for(const mobile of [false,true]) {
  for(const theme of ['light','dark'] as const) {
    test.describe(`Projektdatenentwurf ${mobile?'Smartphone':'Desktop'} ${theme}`,()=>{
      test.use({viewport:mobile?{width:390,height:844}:{width:1440,height:950},isMobile:mobile,hasTouch:mobile});

      test('Notiz und Termin bleiben nach Kanban lokal erhalten',async({page})=>{
        await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
        const {id,name}=await createProject(page);
        if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
        await project(page,name);
        const form=projectForm(page);
        const writes=projectWrites(page,id);
        const draft='Zugang mit dem Musterteam besprechen.';
        await form.notes.fill(draft);
        await form.due.fill(newDue);
        for(const view of ['Kanban','Überblick']) {
          const tab=projectTab(page,view);
          if(mobile) await tab.tap();
          else await tab.press('Enter');
          await expect(tab).toHaveAttribute('aria-current','page');
          if(view==='Kanban') {
            await expect(page.getByRole('heading',{name:'Projektdaten',exact:true})).toHaveCount(0);
            await expect(page.getByRole('textbox',{name:'Projektnotiz',exact:true})).toHaveCount(0);
            await expect(form.notes).toBeHidden();
          }
        }
        expect(writes).toEqual([]);
        await expect(page.getByRole('heading',{name:'Projektdaten',exact:true})).toBeVisible();
        await expect(form.notes).toHaveValue(draft);
        await expect(form.due).toHaveValue(newDue);
        await form.save.click();
        await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
        expect(writes).toEqual([guarded({due:newDue,notes:draft},{due:initialDue,notes:initialNotes})]);
      });
    });
  }
}

test('Dasselbe Formular bleibt bis zum Ergebnis der laufenden Speicherung gesperrt',async({page})=>{
  const {id,name}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  const heldWrite=holdRoute();
  const heldRead=holdRoute();
  await page.route(url=>url.pathname==='/api/v1/projects/'+id,heldWrite.resolve,{times:1});
  await page.route('**/api/v1/projects?*',heldRead.resolve,{times:1});
  await form.due.fill(newDue);
  await form.save.click();
  const request=await heldWrite.request;
  await communication(page).click();
  await projectTab(page,'Überblick').click();
  await expect(form.notes).toBeDisabled();
  expect(writes).toEqual([guarded({due:newDue},{due:initialDue})]);
  await request.continue();

  const refreshing=await heldRead.request;
  await projectTab(page,'Kanban').click();
  await projectTab(page,'Überblick').click();
  await expect(form.notes).toBeDisabled();
  expect(writes).toEqual([guarded({due:newDue},{due:initialDue})]);
  await settleResponse(page,refreshing,{error:'Simulierter Abruffehler.'},503);
  await expect(page.getByRole('button',{name:'Ansicht aktualisieren',exact:true})).toBeVisible();
  await expect(form.notes).toBeEnabled();
  await expect(form.due).toHaveValue(newDue);
  const extra='Notiz nach gespeicherter Terminänderung';
  await form.notes.fill(extra);
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  expect(writes).toEqual([guarded({due:newDue},{due:initialDue}),guarded({notes:extra},{notes:initialNotes})]);
});

test('Fehlgeschlagener Speichervorgang erhält die Eingaben über einen Ansichtswechsel',async({page})=>{
  const {id,name}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  const held=holdRoute();
  await page.route(url=>url.pathname==='/api/v1/projects/'+id,held.resolve,{times:1});
  const draft='Korrektur nach Rückfrage';
  await form.notes.fill(draft);
  await form.save.click();
  const request=await held.request;
  await projectTab(page,'Kanban').click();
  await settleResponse(page,request,{error:'Prüfe die Projektnotiz.'},400);
  await projectTab(page,'Überblick').click();
  await expect(page.getByRole('alert')).toContainText('Prüfe die Projektnotiz.');
  await expect(form.notes).toHaveValue(draft);
  await expect(form.notes).toBeEnabled();
  expect(writes).toEqual([guarded({notes:draft},{notes:initialNotes})]);
});

test('Ein Entwurf wird beim Verlassen des Projekts oder Abmelden verworfen',async({page})=>{
  const {id,name}=await createProject(page);
  await project(page,name);
  const form=projectForm(page);
  const writes=projectWrites(page,id);
  await form.notes.fill('Entwurf des Musterprojekts');
  await project(page,'Büroinstallation Westflügel');
  await expect(form.notes).not.toHaveValue('Entwurf des Musterprojekts');
  await project(page,name);
  await expect(form.notes).toHaveValue(initialNotes);
  await form.notes.fill('Nur vor der Abmeldung eingetippt');
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,'noah@example.test');
  await project(page,name);
  await expect(form.notes).toHaveValue(initialNotes);
  expect(writes).toEqual([]);
});

test('Die Kontaktauswahl blockiert Kanban nach Browser-Zurück nicht',async({page})=>{
  const {name}=await createProject(page);
  await project(page,name);
  await projectTab(page,'Kanban').click();
  await projectTab(page,'Überblick').click();
  await page.getByRole('combobox',{name:'Kontakt',exact:true}).press('Enter');
  const dialog=page.getByRole('dialog',{name:'Kontakt wählen',exact:true});
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(projectTab(page,'Kanban')).toHaveAttribute('aria-current','page');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading',{name:'Aufgaben',exact:true})).toBeVisible();
  await projectTab(page,'Verlauf').click();
  await expect(projectTab(page,'Verlauf')).toHaveAttribute('aria-current','page');
});
