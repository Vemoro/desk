import { expect,test,type Locator,type Page } from '@playwright/test';
import { holdRoute,settleResponse,signIn } from './session';

const contactsPath='/api/v1/contacts';
const storedNote='Rückruf am Vormittag.';
const draftNote='Rückruf am Donnerstag um 14 Uhr.';
const legacyPhone='030\n 555 0100';
const searchTrigger=(page:Page)=>page.getByRole('button',{name:'Suchen in Desk',exact:true});
const row=(page:Page,name:string)=>page.getByRole('table').getByRole('button',{name,exact:true});
const detail=(page:Page,name:string)=>page.getByRole('region',{name,exact:true});
const notes=(panel:Locator)=>panel.getByLabel('Notiz',{exact:true});
const save=(panel:Locator)=>panel.getByRole('button',{name:'Änderungen speichern',exact:true});
const dialog=(page:Page)=>page.getByRole('dialog',{name:'Kontaktentwurf verwerfen?',exact:true});

type Contact={id:string;name:string;phone:string;notes:string};

function contactPath(contact:Contact) {
  return contactsPath+'/'+contact.id;
}

async function createContact(page:Page,name:string,phone=''):Promise<Contact> {
  const response=await page.request.post(contactsPath,{
    headers:{origin:new URL(page.url()).origin},
    data:{name,phone,notes:storedNote},
  });
  expect(response.status()).toBe(201);
  return response.json();
}

async function storedContact(page:Page,contact:Contact):Promise<Contact> {
  const response=await page.request.get(contactPath(contact));
  expect(response.status()).toBe(200);
  return response.json();
}

async function activate(button:Locator,mobile:boolean) {
  if(mobile) await button.tap();
  else await button.press('Enter');
}

function navigationButton(page:Page,name:string) {
  return page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name,exact:true});
}

async function prepareContacts(page:Page,{mobile=false,phone='',third=false}={}) {
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const kontor=await createContact(page,'Kontor Muster '+suffix,phone);
  const werkraum=await createContact(page,'Werkraum Muster '+suffix);
  const lager=third?await createContact(page,'Lager Muster '+suffix):undefined;
  await page.reload();
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  await activate(navigationButton(page,'Kontakte'),mobile);
  await page.getByRole('searchbox',{name:'Kontakte suchen',exact:true}).fill(suffix);
  await activate(row(page,kontor.name),mobile);
  await expect(notes(detail(page,kontor.name))).toHaveValue(storedNote);
  return {kontor,werkraum,lager};
}

async function selectSearchContact(page:Page,contact:Contact,mobile=false) {
  await activate(searchTrigger(page),mobile);
  const search=page.getByRole('dialog',{name:'Desk durchsuchen',exact:true});
  const input=search.getByRole('searchbox');
  await expect(input).toBeFocused();
  await input.fill(contact.name);
  if(mobile) await search.getByRole('button').filter({hasText:contact.name}).tap();
  else await input.press('Enter');
  await expect(search).toBeHidden();
}

function watchContactPatches(page:Page) {
  const patches:unknown[]=[];
  page.on('request',request=>{
    if(request.method()==='PATCH' && new URL(request.url()).pathname.startsWith(contactsPath+'/')) {
      patches.push(request.postDataJSON());
    }
  });
  return patches;
}

async function expectSelectedContact(page:Page,contact:Contact,source:'list'|'search') {
  await expect(page).toHaveURL(new RegExp('#contacts/'+contact.id+'$'));
  const panel=detail(page,contact.name);
  await expect(panel.getByRole('heading',{name:contact.name,exact:true})).toBeInViewport();
  await expect(source==='list'?panel:page.getByRole('main')).toBeFocused();
}

async function expectDraftDialog(page:Page,target:{name:string}) {
  const modal=dialog(page);
  await expect(modal.getByText(target.name,{exact:false})).toBeVisible();
  await expect(modal.getByRole('button',{name:'Weiter bearbeiten',exact:true})).toBeFocused();
  return modal;
}

for(const mobile of [false,true]) {
  for(const theme of ['light','dark'] as const) {
    test.describe(`${mobile?'Smartphone':'Desktop'} in ${theme==='light'?'Hell':'Dunkel'}`,()=>{
      test.use({viewport:mobile?{width:390,height:844}:{width:1440,height:950},isMobile:mobile,hasTouch:mobile});

      for(const source of ['list','search'] as const) {
        test(`Kontaktentwurf beim Wechsel aus ${source==='list'?'der Liste':'der globalen Suche'} abbrechen und verwerfen`,async({page})=>{
          await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
          const {kontor,werkraum}=await prepareContacts(page,{mobile});
          await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
          const patches=watchContactPatches(page);
          const target=row(page,werkraum.name);
          const returnFocus=source==='list'?target:searchTrigger(page);
          const input=notes(detail(page,kontor.name));
          const choose=()=>source==='list'?activate(target,mobile):selectSearchContact(page,werkraum,mobile);
          await input.fill(draftNote);

          for(const escape of [false,true]) {
            await choose();
            const modal=await expectDraftDialog(page,werkraum);
            if(escape) await page.keyboard.press('Escape');
            else await activate(modal.getByRole('button',{name:'Weiter bearbeiten',exact:true}),mobile);
            await expect(modal).toBeHidden();
            await expect(returnFocus).toBeFocused();
            await expect(input).toHaveValue(draftNote);
            await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
          }
          expect((await storedContact(page,kontor)).notes).toBe(storedNote);
          expect(patches).toEqual([]);

          const expectedHash='#contacts/'+werkraum.id;
          await page.evaluate(hash=>{
            document.body.dataset.testTargetVisits='0';
            window.addEventListener('hashchange',event=>{
              if(new URL(event.newURL).hash===hash) {
                document.body.dataset.testTargetVisits=String(Number(document.body.dataset.testTargetVisits)+1);
              }
            });
          },expectedHash);
          await choose();
          const modal=await expectDraftDialog(page,werkraum);
          await activate(modal.getByRole('button',{name:'Entwurf verwerfen und wechseln',exact:true}),mobile);
          await expect(modal).toBeHidden();
          await expectSelectedContact(page,werkraum,source);
          await expect(page.locator('body')).toHaveAttribute('data-test-target-visits','1');

          await activate(row(page,kontor.name),mobile);
          await expect(input).toHaveValue(storedNote);
          expect((await storedContact(page,kontor)).notes).toBe(storedNote);
          expect(patches).toEqual([]);
        });
      }
    });
  }
}

test('Unveränderte und zurückgesetzte Werte erlauben den Wechsel, derselbe Kontakt behält seinen Entwurf',async({page})=>{
  const {kontor,werkraum}=await prepareContacts(page,{phone:legacyPhone});
  const patches=watchContactPatches(page);
  const panel=detail(page,kontor.name);
  const input=notes(panel);
  await expect(panel.getByLabel('Telefon',{exact:true})).toHaveValue('030 555 0100');
  await row(page,werkraum.name).press('Enter');
  await expectSelectedContact(page,werkraum,'list');
  await expect(dialog(page)).toBeHidden();

  await selectSearchContact(page,kontor);
  await expectSelectedContact(page,kontor,'search');
  await input.fill(draftNote);
  await row(page,kontor.name).press('Enter');
  await expectSelectedContact(page,kontor,'list');
  await expect(input).toHaveValue(draftNote);
  await expect(dialog(page)).toBeHidden();
  await selectSearchContact(page,kontor);
  await expectSelectedContact(page,kontor,'search');
  await expect(input).toHaveValue(draftNote);
  await expect(dialog(page)).toBeHidden();

  await input.fill(storedNote);
  await selectSearchContact(page,werkraum);
  await expectSelectedContact(page,werkraum,'search');
  await expect(dialog(page)).toBeHidden();
  expect(await storedContact(page,kontor)).toMatchObject({notes:storedNote,phone:legacyPhone});
  expect(patches).toEqual([]);
});

for(const field of [
  {label:'Notiz',key:'notes',baseline:storedNote,draft:draftNote,current:'Rückruf am Freitag um 10 Uhr.'},
  {label:'Telefon',key:'phone',baseline:legacyPhone,draft:'030 555 0199',current:'030\n 555 0199'},
] as const) {
  test(`Kontaktwechsel erhält den Konflikt und die übernommene Voraussetzung für ${field.label}`,async({page,browser,baseURL})=>{
    const {kontor,werkraum}=await prepareContacts(page,{phone:legacyPhone});
    const panel=detail(page,kontor.name);
    const input=panel.getByLabel(field.label,{exact:true});
    const adopt=panel.getByRole('button',{name:'Aktuelle Werte übernehmen',exact:true});
    const conflict=panel.getByRole('alert');
    const patches=watchContactPatches(page);
    const path=contactPath(kontor);
    const colleague=await browser.newContext({baseURL});
    try {
      const other=await colleague.newPage();
      await signIn(other,'noah@example.test');
      await input.fill(field.draft);
      const response=await other.request.patch(path,{
        headers:{origin:new URL(other.url()).origin},
        data:{[field.key]:field.current,expected_fields:{[field.key]:field.baseline}},
      });
      expect(response.status()).toBe(200);
      await save(panel).press('Enter');
      await expect(adopt).toBeVisible();
      await expect(conflict).toContainText(field.current.replace('\n',''));
      await expect(input).toHaveValue(field.draft);

      const target=row(page,werkraum.name);
      await target.press('Enter');
      const modal=await expectDraftDialog(page,werkraum);
      await page.keyboard.press('Escape');
      await expect(modal).toBeHidden();
      await expect(target).toBeFocused();
      await expect(adopt).toBeVisible();
      await expect(conflict).toContainText(field.current.replace('\n',''));
      await expect(input).toHaveValue(field.draft);
      expect(patches).toHaveLength(1);

      await adopt.press('Enter');
      await expect(conflict).toBeHidden();
      await expect(input).toHaveValue(field.draft);
      await selectSearchContact(page,werkraum);
      await expectDraftDialog(page,werkraum);
      await modal.getByRole('button',{name:'Weiter bearbeiten',exact:true}).press('Enter');
      await expect(modal).toBeHidden();
      await expect(searchTrigger(page)).toBeFocused();
      await expect(input).toHaveValue(field.draft);
      expect(patches).toHaveLength(1);
      expect((await storedContact(page,kontor))[field.key]).toBe(field.current);

      await save(panel).press('Enter');
      await expect(page.getByText('Kontakt gespeichert.',{exact:true})).toBeVisible();
      expect(patches).toEqual([
        {[field.key]:field.draft,expected_fields:{[field.key]:field.baseline}},
        {[field.key]:field.draft,expected_fields:{[field.key]:field.current}},
      ]);
      expect((await storedContact(page,kontor))[field.key]).toBe(field.draft);
    } finally {
      await colleague.close();
    }
  });
}

async function delaySave(page:Page,contact:Contact) {
  const pending=holdRoute();
  await page.route(url=>url.pathname===contactPath(contact),pending.resolve,{times:1});
  const panel=detail(page,contact.name);
  await notes(panel).fill(draftNote);
  await save(panel).press('Enter');
  return pending.request;
}

function savingStatus(page:Page) {
  return page.getByRole('status').filter({hasText:'Speicherung läuft'});
}

function contactRefresh(page:Page) {
  return page.waitForResponse(response=>response.request().method()==='GET' && new URL(response.url()).pathname===contactsPath);
}

for(const refreshFails of [false,true]) {
  test(`Der erste Kontaktwechsel folgt einem erfolgreichen PATCH ${refreshFails?'auch bei fehlgeschlagenem Abruf':'mit anschließendem Abruf'}`,async({page})=>{
    const {kontor,werkraum,lager}=await prepareContacts(page,{third:true});
    const patches=watchContactPatches(page);
    const request=await delaySave(page,kontor);
    await row(page,werkraum.name).press('Enter');
    await expect(savingStatus(page)).toBeInViewport();
    await expect(detail(page,kontor.name)).toBeVisible();
    await expect(dialog(page)).toBeHidden();
    await selectSearchContact(page,lager!);
    await expect(savingStatus(page)).toBeVisible();
    await expect(detail(page,kontor.name)).toBeVisible();
    await expect(dialog(page)).toBeHidden();
    expect(patches).toHaveLength(1);
    expect((await storedContact(page,kontor)).notes).toBe(storedNote);

    if(refreshFails) {
      await searchTrigger(page).click();
      await expect(page.getByRole('dialog',{name:'Desk durchsuchen'})).toBeVisible();
      await page.route('**/api/v1/contacts?*',route=>route.fulfill({status:503,json:{error:'Listenabruf fehlgeschlagen.'}}),{times:1});
    }
    const refreshed=contactRefresh(page);
    await request.continue();
    expect((await refreshed).status()).toBe(refreshFails?503:200);
    await expect(page.getByRole('dialog',{name:'Desk durchsuchen'})).toBeHidden();
    await expectSelectedContact(page,werkraum,'list');
    await expect(savingStatus(page)).toBeHidden();
    await expect(dialog(page)).toBeHidden();
    await expect(detail(page,lager!.name)).toBeHidden();
    if(refreshFails) await expect(page.getByRole('button',{name:'Ansicht aktualisieren',exact:true})).toBeVisible();
    expect(patches).toEqual([{notes:draftNote,expected_fields:{notes:storedNote}}]);
    expect((await storedContact(page,kontor)).notes).toBe(draftNote);
  });
}

for(const outcome of ['Fehler','Konflikt','Sitzungsablauf'] as const) {
  test(`Nach einem verzögerten ${outcome} wechselt der vorgemerkte Kontakt nicht selbsttätig`,async({page})=>{
    const {kontor,werkraum}=await prepareContacts(page);
    const patches=watchContactPatches(page);
    const request=await delaySave(page,kontor);
    await selectSearchContact(page,werkraum);
    await expect(savingStatus(page)).toBeVisible();
    await expect(detail(page,kontor.name)).toBeVisible();

    if(outcome==='Sitzungsablauf') {
      await settleResponse(page,request,{error:'Nicht angemeldet.'},401);
      await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
      await expect(dialog(page)).toBeHidden();
      await expect(savingStatus(page)).toBeHidden();
      await expect(page).not.toHaveURL(new RegExp('#contacts/'+werkraum.id+'$'));
      await page.context().clearCookies();
      await signIn(page);
      await expect(detail(page,werkraum.name)).toBeHidden();
    } else {
      const message='Prüfe die Kontaktnotiz.';
      const current='Rückruf am Freitag.';
      if(outcome==='Konflikt') {
        const remote=await page.request.patch(contactPath(kontor),{
          headers:{origin:new URL(page.url()).origin},
          data:{notes:current,expected_fields:{notes:storedNote}},
        });
        expect(remote.status()).toBe(200);
        await request.continue();
      } else {
        await searchTrigger(page).click();
        await expect(page.getByRole('dialog',{name:'Desk durchsuchen'})).toBeVisible();
        await settleResponse(page,request,{error:message},400);
      }
      const modal=await expectDraftDialog(page,werkraum);
      await expect(page.getByRole('dialog',{name:'Desk durchsuchen'})).toBeHidden();
      await expect(savingStatus(page)).toBeHidden();
      await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
      await modal.getByRole('button',{name:'Weiter bearbeiten',exact:true}).press('Enter');
      await expect(modal).toBeHidden();
      await expect(searchTrigger(page)).toBeFocused();
      const original=detail(page,kontor.name);
      await expect(notes(original)).toHaveValue(draftNote);
      await expect(original.getByRole('alert')).toContainText(outcome==='Konflikt'?current:message);
      expect((await storedContact(page,kontor)).notes).toBe(outcome==='Konflikt'?current:storedNote);
    }
    expect(patches).toEqual([{notes:draftNote,expected_fields:{notes:storedNote}}]);
  });
}

test('Eine verspätete Speicherung verfällt als Wechselwunsch nach Verlassen und erneutem Öffnen der Kontaktansicht',async({page})=>{
  const {kontor,werkraum}=await prepareContacts(page);
  const patches=watchContactPatches(page);
  const request=await delaySave(page,kontor);
  await row(page,werkraum.name).press('Enter');
  await expect(savingStatus(page)).toBeVisible();
  await navigationButton(page,'Übersicht').press('Enter');
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await selectSearchContact(page,kontor);
  await expectSelectedContact(page,kontor,'search');
  await expect(savingStatus(page)).toBeHidden();

  const refreshed=contactRefresh(page);
  await request.continue();
  expect((await refreshed).status()).toBe(200);
  const panel=detail(page,kontor.name);
  await expect(notes(panel)).toHaveValue(draftNote);
  await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
  await expect(dialog(page)).toBeHidden();
  await expect(detail(page,werkraum.name)).toBeHidden();
  expect(patches).toEqual([{notes:draftNote,expected_fields:{notes:storedNote}}]);
});

async function createLinkedProject(page:Page,contact:Contact,name:string) {
  const response=await page.request.post('/api/v1/projects',{
    headers:{origin:new URL(page.url()).origin},data:{name,contact_id:contact.id},
  });
  expect(response.status()).toBe(201);
  return response.json() as Promise<{id:string;name:string}>;
}

function linkedProjects(page:Page) {
  return page.getByRole('region',{name:'Zugehörige Projekte',exact:true});
}

async function expectOpenedProject(page:Page,name:string) {
  await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeFocused();
  await expect(page).toHaveURL(/#projects\/[^/]+$/);
}

for(const mobile of [false,true]) {
  for(const theme of ['light','dark'] as const) {
    test.describe(`Projektwechsel ${mobile?'Smartphone':'Desktop'} ${theme}`,()=>{
      test.use({viewport:mobile?{width:390,height:844}:{width:1440,height:950},isMobile:mobile,hasTouch:mobile});

      test('Der Kontaktentwurf bleibt beim Öffnen eines zugehörigen oder neu angelegten Projekts geschützt',async({page})=>{
        await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
        const {kontor}=await prepareContacts(page,{mobile});
        const oldProject=await createLinkedProject(page,kontor,'Muster Wartungsauftrag');
        await page.reload();
        const panel=detail(page,kontor.name);
        const input=panel.getByRole('textbox',{name:'Notiz',exact:true});
        const projects=linkedProjects(page);
        const existing=projects.getByRole('button',{name:oldProject.name,exact:true});
        const patches=watchContactPatches(page);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        await activate(existing,mobile);
        await expectOpenedProject(page,oldProject.name);
        await expect(page).toHaveURL(new RegExp('#projects/'+oldProject.id+'$'));
        await page.goBack();
        await expect(input).toHaveValue(storedNote);

        await input.fill(draftNote);
        await activate(existing,mobile);
        const first=await expectDraftDialog(page,{name:oldProject.name});
        await page.keyboard.press('Escape');
        await expect(first).toBeHidden();
        await expect(existing).toBeFocused();
        await expect(input).toHaveValue(draftNote);

        await activate(projects.getByText('Neues Projekt',{exact:true}),mobile);
        const projectName='Muster Anschlussauftrag';
        await projects.getByLabel('Projektname',{exact:true}).fill(projectName);
        const saved=page.waitForResponse(response=>response.request().method()==='POST'
          && new URL(response.url()).pathname==='/api/v1/projects');
        await activate(projects.getByRole('button',{name:'Projekt speichern',exact:true}),mobile);
        const response=await saved;
        expect(response.status()).toBe(201);
        const created=await response.json() as {id:string};
        const result=projects.getByRole('button',{name:'Neues Projekt öffnen',exact:true});
        await expect(result).toBeFocused();
        await activate(result,mobile);
        const confirmation=await expectDraftDialog(page,{name:projectName});
        await activate(confirmation.getByRole('button',{name:'Weiter bearbeiten',exact:true}),mobile);
        await expect(confirmation).toBeHidden();
        await expect(result).toBeFocused();
        await expect(input).toHaveValue(draftNote);
        await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
        await activate(result,mobile);
        await activate(confirmation.getByRole('button',{name:'Entwurf verwerfen und wechseln',exact:true}),mobile);
        await expectOpenedProject(page,projectName);
        await expect(page).toHaveURL(new RegExp('#projects/'+created.id+'$'));
        await page.goBack();
        await expect(input).toHaveValue(storedNote);
        await expect(projects.getByRole('button',{name:projectName,exact:true})).toBeVisible();
        expect((await storedContact(page,kontor)).notes).toBe(storedNote);
        expect(patches).toEqual([]);
      });
    });
  }
}

for(const success of [true,false]) {
  test(`Der Projektwechsel wartet auf ${success?'erfolgreiches':'fehlgeschlagenes'} Kontaktspeichern`,async({page})=>{
    const {kontor}=await prepareContacts(page);
    const first=await createLinkedProject(page,kontor,'Muster Erstes Projekt');
    const second=await createLinkedProject(page,kontor,'Muster Zweites Projekt');
    await page.reload();
    const patches=watchContactPatches(page);
    const request=await delaySave(page,kontor);
    const firstAction=linkedProjects(page).getByRole('button',{name:first.name,exact:true});
    await firstAction.press('Enter');
    await expect(savingStatus(page)).toContainText(first.name);
    await linkedProjects(page).getByRole('button',{name:second.name,exact:true}).press('Enter');
    await expect(savingStatus(page)).toContainText(first.name);
    await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
    await expect(dialog(page)).toBeHidden();
    if(success) {
      await request.continue();
      await expectOpenedProject(page,first.name);
      await expect(page).toHaveURL(new RegExp('#projects/'+first.id+'$'));
      expect((await storedContact(page,kontor)).notes).toBe(draftNote);
    } else {
      await settleResponse(page,request,{error:'Prüfe die Kontaktnotiz.'},400);
      const modal=await expectDraftDialog(page,first);
      await modal.getByRole('button',{name:'Weiter bearbeiten',exact:true}).press('Enter');
      await expect(firstAction).toBeFocused();
      await expect(notes(detail(page,kontor.name))).toHaveValue(draftNote);
      await expect(page).toHaveURL(new RegExp('#contacts/'+kontor.id+'$'));
      expect((await storedContact(page,kontor)).notes).toBe(storedNote);
    }
    expect(patches).toEqual([{notes:draftNote,expected_fields:{notes:storedNote}}]);
  });
}
