import { test, expect, type Locator, type Page } from '@playwright/test';
import { holdRoute, signIn } from './session';

const original={name:'Kontor Muster',email:'kontakt@kontor.example.test',phone:'030 555 0100',notes:'Rückruf am Vormittag.'};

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
  const bodies:Record<string,string>[]=[];
  page.on('request',request=>{
    if(new URL(request.url()).pathname===path && request.method()==='PATCH') bodies.push(request.postDataJSON());
  });
  return bodies;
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
]) {
  test(scenario.device+': getrennte Sitzungen speichern nur ihre eigenen Kontaktfelder',async({page,browser,baseURL})=>{
    if(scenario.mobile) await page.setViewportSize({width:390,height:844});
    const second=await browser.newContext({baseURL,viewport:page.viewportSize()!,locale:'de-DE'});
    try {
      await signIn(page);
      const oldName=original.name+' '+crypto.randomUUID().slice(0,8);
      const path=await createContact(page,{...original,name:oldName,phone:'030\n 555 0100'});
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
      expect(otherPatches).toEqual([{[scenario.remote.key]:scenario.remote.value}]);
      expect(patches).toEqual([{[scenario.local.key]:scenario.local.value}]);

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
      expect(patches).toEqual([{[scenario.local.key]:scenario.local.value},{[followUpKey]:''}]);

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
  expect(patches).toEqual([{notes:'Entwurf der Notiz'},{name:'  '+newName+'  ',notes:'Entwurf der Notiz'}]);

  const stored=await page.request.patch(path,{
    headers:{origin:new URL(page.url()).origin},data:{phone:'030 555 0102'},
  });
  expect(stored.ok()).toBe(true);
  await originalDetail.getByLabel('Notiz').fill('Nächster Entwurf');
  await refresh.press('Enter');
  await expect(refresh).toHaveCount(0);
  const detail=page.getByRole('region',{name:newName,exact:true});
  await expect(detail.getByLabel('Notiz')).toHaveValue('Nächster Entwurf');
  await saveContact(page,detail);
  expect(patches.at(-1)).toEqual({notes:'Nächster Entwurf'});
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
  expect(patches).toEqual([{notes:'Entwurf beim Abgleich'}]);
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
    const patch=page.waitForResponse(response=>new URL(response.url()).pathname===path && response.request().method()==='PATCH');
    await saveButton(detail).press('Enter');
    const saved=await patch;
    expect(saved.ok()).toBe(true);
    expect(saved.request().postDataJSON()).toEqual({notes:newNotes});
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
