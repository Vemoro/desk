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
  return {id,name,headers};
}

function projectWrites(page:Page,id:string) {
  const writes:Record<string,string|null>[]=[];
  page.on('request',request=>{
    if(request.method()==='PATCH' && new URL(request.url()).pathname==='/api/v1/projects/'+id)
      writes.push(request.postDataJSON());
  });
  return writes;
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
    expect.soft(firstWrites).toEqual([{due:newDue}]);
    expect.soft(secondWrites).toEqual([{notes:'Ergänzung aus zweiter Sitzung'}]);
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
    expect.soft(firstWrites).toEqual([{external_link:newLink}]);
    expect.soft(secondWrites).toEqual([{communication_note:'Rückmeldung aus zweiter Sitzung'}]);
    await other.reload();
    await expect.soft(other.getByRole('link',{name:'Vorgang öffnen'})).toHaveAttribute('href',newLink);
    await expect(other.getByText('Rückmeldung aus zweiter Sitzung',{exact:true})).toBeVisible();
  } finally {
    await other.close();
  }
});

test('Projektdaten übernehmen den normalisierten Stand auch nach einem fehlgeschlagenen Abruf',async({page})=>{
  const {id,name}=await createProject(page);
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
  expect.soft(writes.map(Object.keys)).toEqual([['name']]);

  await form.due.fill('');
  await form.notes.fill('');
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  await form.cost.fill('');
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  expect(writes.slice(-2)).toEqual([{due:null,notes:''},{cost_center:''}]);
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
    expect.soft(writes).toEqual([{name:savedName}]);
  } finally {
    await firstRoute.fulfill({response:firstResponse});
  }

  const pendingRead=await firstRead.request;
  try {
    expect((await noteResponse).ok()).toBeTruthy();
    expect(writes).toEqual([{name:savedName},{notes:savedNotes}]);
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
  expect(writes).toEqual([{notes:draft}]);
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
      expect(held.request().postDataJSON()).toEqual(written);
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
  expect.soft(writes).toEqual([{communication_note:draft}]);
  await expect(page.getByRole('link',{name:'Vorgang öffnen'})).toHaveAttribute('href',newLink);

  await form.trigger.click();
  await expect(form.link).toHaveValue(newLink);
  await form.notes.fill('');
  await form.save.click();
  await expect(form.dialog).toBeHidden();
  expect(writes.at(-1)).toEqual({communication_note:''});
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
    expect.soft(writes.slice(-2)).toEqual([{external_link:rejectedLink},{external_link:''}]);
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
        expect(writes).toEqual([{due:newDue,notes:draft}]);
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
  expect(writes).toEqual([{due:newDue}]);
  await request.continue();

  const refreshing=await heldRead.request;
  await projectTab(page,'Kanban').click();
  await projectTab(page,'Überblick').click();
  await expect(form.notes).toBeDisabled();
  expect(writes).toEqual([{due:newDue}]);
  await settleResponse(page,refreshing,{error:'Simulierter Abruffehler.'},503);
  await expect(page.getByRole('button',{name:'Ansicht aktualisieren',exact:true})).toBeVisible();
  await expect(form.notes).toBeEnabled();
  await expect(form.due).toHaveValue(newDue);
  const extra='Notiz nach gespeicherter Terminänderung';
  await form.notes.fill(extra);
  await form.save.click();
  await expect(page.getByRole('status')).toHaveText('Projekt gespeichert.');
  expect(writes).toEqual([{due:newDue},{notes:extra}]);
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
  expect(writes).toEqual([{notes:draft}]);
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
