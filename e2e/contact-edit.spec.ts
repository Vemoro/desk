import { test, expect, type Locator, type Page } from '@playwright/test';
import { holdRoute, signIn } from './session';

const original={name:'Kontor Muster',email:'kontakt@kontor.example.test',phone:'030 555 0100',notes:'Rückruf am Vormittag.'};
const legacyPhone='030\n 555 0100';

async function createContact(page:Page,fields:typeof original) {
  const response=await page.request.post('/api/v1/contacts',{
    headers:{origin:new URL(page.url()).origin},data:fields,
  });
  expect(response.status()).toBe(201);
  return '/api/v1/contacts/'+(await response.json()).id;
}

async function openContact(page:Page,name:string,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).click();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).click();
  await page.getByRole('searchbox',{name:'Kontakte suchen'}).fill(name);
  await page.getByRole('button',{name,exact:true}).press('Enter');
  return page.getByRole('region',{name,exact:true});
}

function saveButton(detail:Locator) {
  return detail.getByRole('button',{name:'Änderungen speichern',exact:true});
}

function watchPatches(page:Page,path:string) {
  const bodies:unknown[]=[];
  page.on('request',request=>{
    if(new URL(request.url()).pathname===path && request.method()==='PATCH') bodies.push(request.postDataJSON());
  });
  return bodies;
}

function contactPatchResponse(page:Page,path:string) {
  return page.waitForResponse(response=>new URL(response.url()).pathname===path && response.request().method()==='PATCH');
}

async function storedContact(page:Page,path:string) {
  const response=await page.request.get(path);
  expect(response.status()).toBe(200);
  return response.json();
}

function adoptButton(detail:Locator) {
  return detail.getByRole('button',{name:'Aktuelle Werte übernehmen',exact:true});
}

async function saveContact(page:Page,detail:Locator) {
  await saveButton(detail).press('Enter');
  await expect(page.getByText('Kontakt gespeichert.',{exact:true})).toBeVisible();
  await expect(saveButton(detail)).toBeEnabled();
}

for(const scenario of [
  {device:'Desktop',mobile:false,local:{label:'Notiz',key:'notes',value:'Rückruf am Donnerstag.'},
    remote:{label:'Telefon',key:'phone',value:'030 555 0101'}},
  {device:'Smartphone',mobile:true,local:{label:'E-Mail',key:'email',value:'kontakt-neu@kontor.example.test'},
    remote:{label:'Name',key:'name',value:'Kontor Muster Team'}},
] as const) {
  test(scenario.device+': getrennte Sitzungen speichern nur ihre eigenen Kontaktfelder',async({page,browser,baseURL})=>{
    if(scenario.mobile) await page.setViewportSize({width:390,height:844});
    const second=await browser.newContext({baseURL,viewport:page.viewportSize()!,locale:'de-DE'});
    try {
      await signIn(page);
      const oldName=original.name+' '+crypto.randomUUID().slice(0,8);
      const path=await createContact(page,{...original,name:oldName,phone:legacyPhone});
      await page.reload();
      const other=await second.newPage();
      await signIn(other,'noah@example.test');
      const detail=await openContact(page,oldName,scenario.mobile);
      const otherDetail=await openContact(other,oldName,scenario.mobile);
      const patches=watchPatches(page,path);
      const otherPatches=watchPatches(other,path);

      await expect(detail.getByLabel('Telefon')).toHaveValue(original.phone);
      await saveButton(detail).press('Enter');
      await expect(saveButton(detail)).toBeEnabled();
      await detail.getByLabel(scenario.local.label).fill(scenario.local.value);
      await otherDetail.getByLabel(scenario.remote.label).fill(scenario.remote.value);
      const newName=scenario.remote.key==='name'?scenario.remote.value:oldName;
      const renamedOther=other.getByRole('region',{name:newName,exact:true});
      await saveContact(other,renamedOther.or(otherDetail));
      await saveContact(page,page.getByRole('region',{name:newName,exact:true}).or(detail));
      const localPatch={
        [scenario.local.key]:scenario.local.value,expected_fields:{[scenario.local.key]:original[scenario.local.key]},
      };
      expect(otherPatches).toEqual([{
        [scenario.remote.key]:scenario.remote.value,
        expected_fields:{[scenario.remote.key]:scenario.remote.key==='phone'?legacyPhone:oldName},
      }]);
      expect(patches).toEqual([localPatch]);

      const current=page.getByRole('region',{name:newName,exact:true});
      await expect(current.getByLabel(scenario.remote.label)).toHaveValue(scenario.remote.value);
      await expect(current.getByLabel(scenario.local.label)).toHaveValue(scenario.local.value);
      await expect(saveButton(current)).toBeFocused();
      await saveButton(current).press('Enter');
      await expect(saveButton(current)).toBeEnabled();

      const followUpLabel=scenario.mobile?'Notiz':'E-Mail';
      const followUpKey=scenario.mobile?'notes':'email';
      await current.getByLabel(followUpLabel).clear();
      await saveContact(page,current);
      expect(patches).toEqual([localPatch,{[followUpKey]:'',expected_fields:{[followUpKey]:original[followUpKey]}}]);

      const response=await other.request.get(path);
      expect(response.ok()).toBe(true);
      expect(await response.json()).toMatchObject({
        [scenario.local.key]:scenario.local.value,[scenario.remote.key]:scenario.remote.value,[followUpKey]:'',
      });
    } finally {
      await second.close();
    }
  });
}

for(const {width,height,theme,mobile} of [
  {width:1440,height:950,theme:'light',mobile:false},
  {width:1440,height:950,theme:'dark',mobile:false},
  {width:390,height:844,theme:'light',mobile:true},
  {width:390,height:844,theme:'dark',mobile:true},
]) {
  test.describe(`Kontaktformular bei ${width} px im Design ${theme}`,()=>{
    test.use({viewport:{width,height},isMobile:mobile,hasTouch:mobile});

    test('Zwei Konten entscheiden über einen Notizkonflikt',async({page,browser,baseURL})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      const name=original.name+' '+crypto.randomUUID().slice(0,8);
      const path=await createContact(page,{...original,name});
      await page.reload();
      const otherContext=await browser.newContext({baseURL,viewport:{width:1440,height:950},isMobile:false,hasTouch:false});
      try {
        const other=await otherContext.newPage();
        await signIn(other,'noah@example.test');
        const detail=await openContact(page,name,mobile);
        const colleague=await openContact(other,name);
        await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
        const notes=detail.getByLabel('Notiz');
        const email=detail.getByLabel('E-Mail');
        const save=saveButton(detail);
        const adopt=adoptButton(detail);
        const alert=detail.getByRole('alert');
        const success=page.getByText('Kontakt gespeichert.',{exact:true});
        const patches=watchPatches(page,path);

        async function activate(button:Locator) {
          if(mobile) await button.tap();
          else {
            await expect(button).toBeFocused();
            await page.keyboard.press('Enter');
          }
        }

        async function rejectDraft(draft:string,remote:{notes:string;email:string},currentFields:object) {
          if(!mobile) await page.keyboard.press('Tab');
          const pending=contactPatchResponse(page,path);
          await activate(save);
          const response=await pending;
          expect(await storedContact(other,path),`Speichern aus älterem Formular ergab HTTP ${response.status()}`)
            .toMatchObject({name,phone:original.phone,...remote});
          expect(response.status()).toBe(409);
          const body=await response.json();
          expect(body.code).toBe('contact_fields_conflict');
          expect(body.current_fields).toEqual(currentFields);
          await expect(alert).toContainText(remote.notes);
          await expect(alert).toContainText('Notiz');
          await expect(alert).toBeInViewport();
          await expect(adopt).toBeInViewport();
          await expect(adopt).toHaveAccessibleDescription(/Kontaktfelder wurden inzwischen geändert/);
          await expect(save).toBeDisabled();
          await expect(save).toHaveAccessibleDescription(/Kontaktfelder wurden inzwischen geändert/);
          if(!mobile) await expect(adopt).toBeFocused();
          await expect(notes).toHaveValue(draft);
          await expect(email).toHaveValue('');
          await expect(success).toBeHidden();
        }

        async function adoptDraft(draft:string,remote:{notes:string;email:string},patchCount:number) {
          await activate(adopt);
          await expect(alert).toBeHidden();
          await expect(notes).toHaveValue(draft);
          await expect(email).toHaveValue('');
          await expect(save).toBeEnabled();
          if(!mobile) await expect(save).toBeFocused();
          expect(await storedContact(other,path)).toMatchObject(remote);
          expect(patches).toHaveLength(patchCount);
        }

        const first={notes:'Rückruf am Donnerstag um 14 Uhr.',email:original.email};
        const second={notes:'Rückruf am Montag um 11 Uhr.',email:'termin@kontor.example.test'};
        const draft='Rückruf am Freitag um 10 Uhr.';
        await expect(notes).toHaveValue(original.notes);
        await expect(colleague.getByLabel('Notiz')).toHaveValue(original.notes);
        await email.clear();
        await notes.fill(draft);
        await colleague.getByLabel('Notiz').fill(first.notes);
        await saveContact(other,colleague);
        await rejectDraft(draft,first,{notes:first.notes});
        await adoptDraft(draft,first,1);

        await notes.fill(original.notes);
        await colleague.getByLabel('Notiz').fill(second.notes);
        await colleague.getByLabel('E-Mail').fill(second.email);
        await saveContact(other,colleague);
        await rejectDraft(original.notes,second,second);
        await expect(alert).toContainText('E-Mail');
        await expect(alert).toContainText(second.email);
        await adoptDraft(original.notes,second,2);

        const saved=contactPatchResponse(page,path);
        await activate(save);
        expect((await saved).status()).toBe(200);
        await expect(success).toBeVisible();
        expect(await storedContact(other,path)).toMatchObject({name,notes:original.notes,email:'',phone:original.phone});
        expect(patches).toEqual([
          {notes:draft,email:'',expected_fields:{notes:original.notes,email:original.email}},
          {notes:original.notes,email:'',expected_fields:{notes:first.notes,email:original.email}},
          {notes:original.notes,email:'',expected_fields:second},
        ]);
      } finally {
        await otherContext.close();
      }
    });
  });
}

test('Bewusst korrigierte Telefonnummer bleibt nach Übernahme eines gleich angezeigten Altwerts speicherbar',async({page,browser,baseURL})=>{
  await signIn(page);
  const name=original.name+' '+crypto.randomUUID().slice(0,8);
  const path=await createContact(page,{...original,name,phone:legacyPhone});
  await page.reload();
  const detail=await openContact(page,name);
  const phone=detail.getByLabel('Telefon');
  const patches=watchPatches(page,path);
  await expect(phone).toHaveValue(original.phone);
  await saveButton(detail).press('Enter');
  expect(patches).toEqual([]);
  expect(await storedContact(page,path)).toMatchObject({phone:legacyPhone});

  const draft='030 555 0199';
  const remote='030\n 555 0199';
  await phone.fill(draft);
  const otherContext=await browser.newContext({baseURL});
  try {
    const other=await otherContext.newPage();
    await signIn(other,'noah@example.test');
    const saved=await other.request.patch(path,{
      headers:{origin:new URL(other.url()).origin},
      data:{phone:remote,expected_fields:{phone:legacyPhone}},
    });
    expect(saved.status()).toBe(200);
    expect(await saved.json()).toMatchObject({phone:remote});

    await other.reload();
    const otherDetail=await openContact(other,name);
    const otherPatches=watchPatches(other,path);
    await expect(otherDetail.getByLabel('Telefon')).toHaveValue(draft);
    await saveButton(otherDetail).press('Enter');
    expect(otherPatches).toEqual([]);

    const rejected=contactPatchResponse(page,path);
    await saveButton(detail).press('Enter');
    const conflict=await rejected;
    expect(conflict.status()).toBe(409);
    expect(await conflict.json()).toMatchObject({code:'contact_fields_conflict',current_fields:{phone:remote}});
    await expect(phone).toHaveValue(draft);
    await adoptButton(detail).press('Enter');
    await expect(detail.getByRole('alert')).toBeHidden();
    await expect(phone).toHaveValue(draft);
    expect(await storedContact(other,path)).toMatchObject({phone:remote});
    expect(patches).toEqual([{phone:draft,expected_fields:{phone:legacyPhone}}]);

    await saveButton(detail).press('Enter');
    await expect.poll(()=>patches.length,{message:'Die bewusst korrigierte Telefonnummer bleibt speicherbar'}).toBe(2);
    await expect(page.getByText('Kontakt gespeichert.',{exact:true})).toBeVisible();
    expect(patches.at(-1)).toEqual({phone:draft,expected_fields:{phone:remote}});
    expect(await storedContact(other,path)).toMatchObject({phone:draft});
    expect(otherPatches).toEqual([]);
  } finally {
    await otherContext.close();
  }
});

test('Kontaktentwurf übersteht Ablehnung und fehlgeschlagene sowie spätere Listenaktualisierung',async({page})=>{
  await signIn(page);
  const oldName=original.name+' '+crypto.randomUUID().slice(0,8);
  const path=await createContact(page,{...original,name:oldName});
  await page.reload();
  const originalDetail=await openContact(page,oldName);
  const patches=watchPatches(page,path);
  const rejected=holdRoute();
  const handleRejection=rejected.resolve;
  await page.route('**'+path,handleRejection,{times:1});
  await originalDetail.getByLabel('Notiz').fill('Entwurf der Notiz');
  await saveButton(originalDetail).press('Enter');
  const first=await rejected.request;
  await expect(originalDetail.getByRole('button',{name:'Wird gespeichert …'})).toBeDisabled();
  await expect(originalDetail.getByLabel('Notiz')).toBeDisabled();
  const search=page.getByRole('searchbox',{name:'Kontakte suchen'});
  await search.focus();
  await first.fulfill({status:400,json:{error:'Prüfe die Kontaktnotiz.'}});
  await expect(page.getByRole('alert')).toHaveText('Prüfe die Kontaktnotiz.');
  await expect(originalDetail.getByLabel('Notiz')).toHaveValue('Entwurf der Notiz');
  await expect(originalDetail.getByLabel('Notiz')).toBeEnabled();
  await expect(search).toBeFocused();

  const newName='Kontor Neu '+crypto.randomUUID().slice(0,8);
  await originalDetail.getByLabel('Name',{exact:true}).fill('  '+newName+'  ');
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({status:503,json:{error:'Listenabruf fehlgeschlagen.'}}),{times:1});
  await saveButton(originalDetail).press('Enter');
  const refresh=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
  await expect(refresh).toBeVisible();
  await expect(originalDetail.getByLabel('Name',{exact:true})).toHaveValue(newName);
  await expect(saveButton(originalDetail)).toBeFocused();
  await saveButton(originalDetail).press('Enter');
  await expect(saveButton(originalDetail)).toBeEnabled();
  expect(patches).toEqual([
    {notes:'Entwurf der Notiz',expected_fields:{notes:original.notes}},
    {name:'  '+newName+'  ',notes:'Entwurf der Notiz',expected_fields:{name:oldName,notes:original.notes}},
  ]);

  const remoteNotes='Inzwischen gespeicherte Notiz';
  const stored=await page.request.patch(path,{
    headers:{origin:new URL(page.url()).origin},data:{phone:'030 555 0102',notes:remoteNotes},
  });
  expect(stored.ok()).toBe(true);
  await originalDetail.getByLabel('Notiz').fill('Nächster Entwurf');
  await refresh.press('Enter');
  await expect(refresh).toHaveCount(0);
  const detail=page.getByRole('region',{name:newName,exact:true});
  await expect(detail.getByLabel('Notiz')).toHaveValue('Nächster Entwurf');
  expect(await storedContact(page,path)).toMatchObject({phone:'030 555 0102',notes:remoteNotes});
  const rejectedAfterRefresh=contactPatchResponse(page,path);
  await saveButton(detail).press('Enter');
  const conflict=await rejectedAfterRefresh;
  expect(conflict.status()).toBe(409);
  expect(await conflict.json()).toMatchObject({current_fields:{notes:remoteNotes}});
  expect(patches.at(-1)).toEqual({notes:'Nächster Entwurf',expected_fields:{notes:'Entwurf der Notiz'}});
  await adoptButton(detail).press('Enter');
  await saveContact(page,detail);
  expect(patches.at(-1)).toEqual({notes:'Nächster Entwurf',expected_fields:{notes:remoteNotes}});
  await expect(detail.getByLabel('Telefon')).toHaveValue('030 555 0102');
});

test('Haben-Aktualisierung erreicht das saubere Formular und erhält einen offenen Entwurf',async({page})=>{
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const oldName=original.name+' '+suffix;
  const path=await createContact(page,{...original,name:oldName});
  await page.reload();
  const initialDetail=await openContact(page,oldName);
  let update=0;
  const syncedNames=['Kontor Nord '+suffix,'Kontor Süd '+suffix];
  const syncedPhones=['030 555 0103','030 555 0104'];
  await page.route('**'+path+'/haben',async route=>{
    const saved=await page.request.patch(path,{
      headers:{origin:new URL(page.url()).origin},data:{name:syncedNames[update],phone:syncedPhones[update]},
    });
    expect(saved.ok()).toBe(true);
    update++;
    await route.fulfill({json:{action:'imported'}});
  });
  const patches=watchPatches(page,path);

  await initialDetail.getByText('Haben-Kontakt',{exact:true}).click();
  await initialDetail.getByRole('button',{name:'Abgleichen',exact:true}).press('Enter');
  const cleanDetail=page.getByRole('region',{name:syncedNames[0],exact:true});
  await expect(cleanDetail.getByLabel('Telefon')).toHaveValue(syncedPhones[0]);
  await saveButton(cleanDetail).press('Enter');
  await expect(saveButton(cleanDetail)).toBeEnabled();

  await cleanDetail.getByLabel('Notiz').fill('Entwurf beim Abgleich');
  await cleanDetail.getByRole('button',{name:'Abgleichen',exact:true}).press('Enter');
  const dirtyDetail=page.getByRole('region',{name:syncedNames[1],exact:true});
  await expect(dirtyDetail.getByLabel('Notiz')).toHaveValue('Entwurf beim Abgleich');
  await saveContact(page,dirtyDetail);
  expect(patches).toEqual([{notes:'Entwurf beim Abgleich',expected_fields:{notes:original.notes}}]);
  await expect(dirtyDetail.getByLabel('Telefon')).toHaveValue(syncedPhones[1]);
});

test('Ein überholender Listenabruf liefert nach dem Speichern die neuere Telefonnummer',async({page,browser,baseURL})=>{
  const second=await browser.newContext({baseURL});
  try {
    await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
    await signIn(page);
    const other=await second.newPage();
    await signIn(other,'noah@example.test');
    const name=original.name+' '+crypto.randomUUID().slice(0,8);
    const path=await createContact(page,{...original,name});
    await page.reload();
    const detail=await openContact(page,name);
    await detail.getByText('Haben-Kontakt',{exact:true}).click();

    const delayed=holdRoute();
    await page.route('**/api/v1/contacts?*',delayed.resolve,{times:1});
    const newPhone='030 555 0201';
    await page.route('**'+path+'/haben',async route=>{
      const changed=await other.request.patch(path,{
        headers:{origin:new URL(other.url()).origin},data:{phone:newPhone},
      });
      expect(changed.ok()).toBe(true);
      await route.fulfill({json:{action:'imported'}});
    });

    const notes=detail.getByLabel('Notiz');
    const newNotes='Neue Notiz beim überholenden Abruf';
    await notes.fill(newNotes);
    const patch=contactPatchResponse(page,path);
    await saveButton(detail).press('Enter');
    const saved=await patch;
    expect(saved.ok()).toBe(true);
    expect(saved.request().postDataJSON()).toEqual({notes:newNotes,expected_fields:{notes:original.notes}});
    expect(await saved.json()).toMatchObject({phone:original.phone,notes:newNotes});

    const older=await delayed.request;
    try {
      await expect(notes).toBeDisabled();
      await detail.getByRole('button',{name:'Abgleichen',exact:true}).press('Enter');
      await expect(page.getByRole('cell',{name:newPhone,exact:true})).toBeVisible();
      await expect(notes).toBeDisabled();
    } finally {
      await older.continue();
    }

    await expect(saveButton(detail)).toBeEnabled();
    await expect(notes).toHaveValue(newNotes);
    await expect(detail.getByLabel('Telefon')).toHaveValue(newPhone);
  } finally {
    await second.close();
  }
});
