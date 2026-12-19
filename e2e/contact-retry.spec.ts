import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const path='/api/v1/contacts';
const fieldLabels={name:'Name',email:'E-Mail',phone:'Telefon',notes:'Notiz'};

function contactDraft() {
  const suffix=crypto.randomUUID();
  return {name:`Muster Montage ${suffix}`,email:`montage-${suffix}@example.test`,phone:'030 555 0100',notes:'Rückruf am Vormittag.'};
}

type ContactDraft=ReturnType<typeof contactDraft>;
type Contact=ContactDraft&{id:string};

function creationForm(page:Page) {
  return page.getByRole('group').filter({has:page.getByRole('button',{name:'Kontakt speichern',exact:true})}).first();
}

function saveButton(page:Page) {
  return creationForm(page).getByRole('button',{name:'Kontakt speichern',exact:true});
}

function retryButton(page:Page) {
  return page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
}

async function openContacts(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).press('Enter');
  await expect(page.getByRole('heading',{name:'Kontakte',exact:true})).toBeVisible();
}

async function openCreation(page:Page,draft:ContactDraft,mobile=false) {
  await openContacts(page,mobile);
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
  for(const field of Object.keys(fieldLabels) as (keyof ContactDraft)[]) {
    await creationForm(page).getByLabel(fieldLabels[field],{exact:true}).fill(draft[field]);
  }
}

async function savedContactIds(page:Page,name:string) {
  const ids:string[]=[];
  const limit=200;
  for(let offset=0;;offset+=limit) {
    const response=await page.request.get(path,{params:{limit,offset}});
    expect(response.status()).toBe(200);
    const contacts=await response.json() as Contact[];
    ids.push(...contacts.filter(contact=>contact.name===name).map(contact=>contact.id));
    if(contacts.length<limit) return ids.sort();
  }
}

async function interruptFirstPost(page:Page,committed:boolean) {
  const calls:{key?:string;draft:ContactDraft;id?:string}[]=[];
  await page.route(url=>url.pathname===path,async route=>{
    const request=route.request();
    if(request.method()!=='POST') return route.continue();
    const first=calls.length===0;
    const call:typeof calls[number]={key:request.headers()['idempotency-key'],draft:request.postDataJSON()};
    calls.push(call);
    if(first && !committed) return route.abort('failed');
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    call.id=(await response.json() as Contact).id;
    if(first) return route.abort('failed');
    await route.fulfill({response});
  });
  return calls;
}

function failedPost(page:Page) {
  return page.waitForEvent('requestfailed',{predicate:request=>request.method()==='POST'&&new URL(request.url()).pathname===path});
}

async function reloadAndRetry(page:Page,draft:ContactDraft) {
  const retry=retryButton(page);
  await expect(retry,'Nach der unklaren Antwort muss Desk eine Wiederholung anbieten.').toBeVisible();
  await page.reload();
  await expect(retry).toBeVisible();
  for(const field of Object.keys(fieldLabels) as (keyof ContactDraft)[]) {
    await expect(creationForm(page).getByLabel(fieldLabels[field],{exact:true})).toHaveValue(draft[field]);
  }
  await expect(saveButton(page)).toBeDisabled();
  await retry.press('Enter');
  const detail=page.getByRole('region',{name:draft.name,exact:true});
  await expect(detail.getByLabel('E-Mail',{exact:true})).toHaveValue(draft.email);
  await expect(retry).toHaveCount(0);
  return detail;
}

for(const committed of [true,false]) {
  test(`Manuellen Kontakt nach ${committed?'verlorener Antwort':'unterbrochener Anfrage'} im selben Tab einmalig anlegen`,async({page})=>{
    const draft=contactDraft();
    await signIn(page);
    await openCreation(page,draft);
    const calls=await interruptFirstPost(page,committed);
    const failed=failedPost(page);
    await saveButton(page).press('Enter');
    await failed;
    expect(calls).toHaveLength(1);
    expect(await savedContactIds(page,draft.name)).toEqual(committed?[calls[0].id]:[]);

    await reloadAndRetry(page,draft);
    expect(calls).toHaveLength(2);
    expect(calls[0].key).toBeTruthy();
    expect(calls[1].key).toBe(calls[0].key);
    expect(calls[0].draft).toEqual(draft);
    expect(calls[1].draft).toEqual(draft);
    if(committed) expect(calls[1].id).toBe(calls[0].id);
    expect(await savedContactIds(page,draft.name)).toEqual([calls[1].id]);
    expect(new URL(page.url()).hash).toBe(`#contacts/${calls[1].id}`);
    await expect(page.getByRole('table').getByRole('button',{name:draft.name,exact:true})).toHaveCount(1);
  });
}

for(const theme of ['light','dark'] as const) {
  test.describe(theme==='light'?'Smartphone in Hell':'Smartphone in Dunkel',()=>{
    test.use({viewport:{width:390,height:844},hasTouch:true,isMobile:true});

    test('Dublettenbestätigung abbrechen und eine bewusst angelegte Dublette sicher wiederholen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await signIn(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      const draft=contactDraft();
      const existingEmail=`bestand-${draft.email}`;
      const response=await page.request.post(path,{
        headers:{origin:new URL(page.url()).origin},data:{name:draft.name,email:existingEmail},
      });
      expect(response.status()).toBe(201);
      const existing=await response.json() as Contact;
      await page.reload();
      await openCreation(page,draft,true);
      await expect(page.getByText(existingEmail,{exact:true})).toBeVisible();

      const calls=await interruptFirstPost(page,true);
      const submit=saveButton(page);
      const warning=page.getByRole('region',{name:'Mögliche Dubletten',exact:true});
      const override=warning.getByRole('button',{name:'Trotzdem anlegen',exact:true});
      const dialog=page.getByRole('dialog',{name:'Neuen Kontakt anlegen',exact:true});
      await submit.press('Enter');
      await expect(warning.getByRole('listitem')).toHaveCount(1);
      await override.press('Enter');
      await expect(dialog.getByRole('button',{name:'Abbrechen',exact:true})).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(override).toBeFocused();
      expect(calls).toHaveLength(0);
      expect(await savedContactIds(page,draft.name)).toEqual([existing.id]);

      const notes=creationForm(page).getByLabel('Notiz',{exact:true});
      await expect(notes).toHaveValue(draft.notes);
      await notes.fill('Rückruf am Nachmittag.');
      const revised={...draft,notes:'Rückruf am Nachmittag.'};
      await expect(warning).toBeHidden();
      await submit.press('Enter');
      await override.press('Enter');
      const failed=failedPost(page);
      await dialog.getByRole('button',{name:'Kontakt anlegen',exact:true}).press('Enter');
      await failed;
      expect(calls).toHaveLength(1);
      expect(calls[0].id).not.toBe(existing.id);
      const expected=[existing.id,calls[0].id].sort();
      expect(await savedContactIds(page,draft.name)).toEqual(expected);

      await expect(retryButton(page)).toBeFocused();
      const detail=await reloadAndRetry(page,revised);
      await expect(detail.getByLabel('Notiz',{exact:true})).toHaveValue(revised.notes);
      expect(calls).toHaveLength(2);
      expect(calls[0].key).toBeTruthy();
      expect(calls[1]).toEqual(calls[0]);
      expect(calls[0].draft).toEqual(revised);
      expect(new URL(page.url()).hash).toBe(`#contacts/${calls[0].id}`);
      expect(await savedContactIds(page,draft.name)).toEqual(expected);
      await expect(page.getByRole('table').getByRole('button',{name:draft.name,exact:true})).toHaveCount(2);

      await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
      await creationForm(page).getByLabel('Name',{exact:true}).fill(draft.name);
      await submit.press('Enter');
      await expect(warning.getByRole('listitem')).toHaveCount(2);
      expect(calls).toHaveLength(2);
    });
  });
}

test('Ein simulierter HTTP 403 bei der Wiederholung lässt den unklaren Vorgang bestehen',async({page})=>{
  const draft=contactDraft();
  await signIn(page);
  await openCreation(page,draft);
  const calls=await interruptFirstPost(page,true);
  const failed=failedPost(page);
  await saveButton(page).press('Enter');
  await failed;
  expect(calls).toHaveLength(1);
  expect(await savedContactIds(page,draft.name)).toEqual([calls[0].id]);

  const message='Keine Berechtigung zum Speichern des Kontakts.';
  const refused:{key?:string;draft?:ContactDraft}={};
  await page.route(path,route=>{
    refused.key=route.request().headers()['idempotency-key'];
    refused.draft=route.request().postDataJSON();
    return route.fulfill({status:403,json:{error:message}});
  },{times:1});
  await retryButton(page).press('Enter');
  await expect(page.getByRole('alert')).toHaveText(message);
  expect(refused.key).toBeTruthy();
  expect(refused.key).toBe(calls[0].key);
  expect(refused.draft).toEqual(draft);
  await expect(saveButton(page)).toBeDisabled();
  expect(await savedContactIds(page,draft.name)).toEqual([calls[0].id]);

  await reloadAndRetry(page,draft);
  expect(calls).toHaveLength(2);
  expect(calls[1]).toEqual(calls[0]);
  expect(await savedContactIds(page,draft.name)).toEqual([calls[0].id]);
});

test('Im selben Tab bleibt ein unklarer Kontaktvorgang auf das ursprüngliche Konto beschränkt',async({page})=>{
  const draft=contactDraft();
  await signIn(page);
  await openCreation(page,draft);
  const calls=await interruptFirstPost(page,true);
  const failed=failedPost(page);
  await saveButton(page).press('Enter');
  await failed;
  await expect(retryButton(page)).toBeVisible();

  const logout=page.getByRole('button',{name:'Abmelden',exact:true});
  await logout.press('Enter');
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,'noah@example.test');
  await openContacts(page);
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
  await expect(creationForm(page).getByLabel('Name',{exact:true})).toHaveValue('');
  await expect(retryButton(page)).toHaveCount(0);
  expect(calls).toHaveLength(1);

  await logout.press('Enter');
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page);
  await openContacts(page);
  await reloadAndRetry(page,draft);
  expect(calls).toHaveLength(2);
  expect(calls[0].key).toBeTruthy();
  expect(calls[1]).toEqual(calls[0]);
  expect(await savedContactIds(page,draft.name)).toEqual([calls[0].id]);
});

test('Eine mit HTTP 400 abgelehnte erste Anlage lässt sich korrigieren',async({page})=>{
  const draft=contactDraft();
  await signIn(page);
  await openCreation(page,draft);
  const keys:(string|undefined)[]=[];
  await page.route(url=>url.pathname===path,async route=>{
    const request=route.request();
    if(request.method()!=='POST') return route.continue();
    keys.push(request.headers()['idempotency-key']);
    const first=keys.length===1;
    const response=await route.fetch(first?{postData:{...request.postDataJSON(),name:''}}:{});
    expect(response.status()).toBe(first?400:201);
    await route.fulfill({response});
  });
  await saveButton(page).press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(retryButton(page)).toHaveCount(0);
  const name=creationForm(page).getByLabel('Name',{exact:true});
  await expect(name).toHaveValue(draft.name);
  await expect(name).toBeEditable();
  expect(await savedContactIds(page,draft.name)).toEqual([]);

  const corrected=`${draft.name} Service`;
  await name.fill(corrected);
  await saveButton(page).press('Enter');
  await expect(page.getByRole('region',{name:corrected,exact:true})).toBeVisible();
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBeTruthy();
  expect(keys[1]).toBeTruthy();
  expect(keys[1]).not.toBe(keys[0]);
  expect(await savedContactIds(page,corrected)).toHaveLength(1);
});
