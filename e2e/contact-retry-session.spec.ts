import { expect,test,type Page } from '@playwright/test';
import { signIn,suppressSessionSignals } from './session';

const path='/api/v1/contacts';
const contactRoute=(url:URL)=>url.pathname===path;
const retryButton=(page:Page)=>page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
const creationForm=(page:Page)=>page.getByRole('group').filter({
  has:page.getByRole('button',{name:'Kontakt speichern',exact:true}),
}).first();
const contactPost=(page:Page)=>page.waitForResponse(response=>
  response.request().method()==='POST'&&contactRoute(new URL(response.url())),
);

type Contact={id:string;name:string};

async function openContacts(page:Page) {
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).press('Enter');
}

async function logout(page:Page) {
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
}

async function loseSavedContactResponse(page:Page) {
  const suffix=crypto.randomUUID();
  const name=`Muster Kontaktanlage ${suffix}`;
  const email=`${suffix}@example.test`;
  await openContacts(page);
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
  const form=creationForm(page);
  await form.getByLabel('Name',{exact:true}).fill(name);
  await form.getByLabel('E-Mail',{exact:true}).fill(email);
  let key:string|undefined;
  let id:string|undefined;
  await page.route(contactRoute,async route=>{
    const request=route.request();
    if(request.method()!=='POST') return route.continue();
    key=request.headers()['idempotency-key'];
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    id=(await response.json() as Contact).id;
    await route.abort('failed');
  });
  await form.getByRole('button',{name:'Kontakt speichern',exact:true}).press('Enter');
  await expect(retryButton(page)).toBeVisible();
  await page.unroute(contactRoute);
  expect(key).toBeTruthy();
  expect(id).toBeTruthy();
  return {id,key,name,email};
}

async function contactIds(page:Page,name:string) {
  const ids:string[]=[];
  const limit=200;
  for(let offset=0;;offset+=limit) {
    const response=await page.request.get(path,{params:{limit,offset}});
    expect(response.status()).toBe(200);
    const contacts=await response.json() as Contact[];
    ids.push(...contacts.filter(contact=>contact.name===name).map(contact=>contact.id));
    if(contacts.length<limit) return ids;
  }
}

async function recover(page:Page,saved:Awaited<ReturnType<typeof loseSavedContactResponse>>) {
  const recovered=contactPost(page);
  await retryButton(page).press('Enter');
  const response=await recovered;
  expect(response.status()).toBe(201);
  expect(response.request().headers()['idempotency-key']).toBe(saved.key);
  expect((await response.json() as Contact).id).toBe(saved.id);
  await expect(retryButton(page)).toHaveCount(0);
  await expect(page.getByRole('region',{name:saved.name,exact:true})).toBeVisible();
  expect(await contactIds(page,saved.name)).toEqual([saved.id]);
}

test('Kontaktwiederholung bleibt bei Kontowechsel im zweiten Tab im ursprünglichen Konto',async({page,context})=>{
  await suppressSessionSignals(page);
  await signIn(page);
  const otherTab=await context.newPage();
  await otherTab.goto('/');
  await expect(otherTab.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  const saved=await loseSavedContactResponse(page);
  await page.reload();
  await expect(retryButton(page)).toBeVisible();
  await openContacts(otherTab);
  await expect(retryButton(otherTab)).toHaveCount(0);

  await logout(otherTab);
  await signIn(otherTab,'noah@example.test');
  const rejected=contactPost(page);
  await retryButton(page).press('Enter');
  const denial=await rejected;
  expect(denial.status()).toBe(403);
  expect(denial.request().headers()['idempotency-key']).toBe(saved.key);
  expect(await contactIds(page,saved.name)).toEqual([saved.id]);
  await expect(retryButton(page)).toBeVisible();

  await logout(otherTab);
  await signIn(otherTab);
  await recover(page,saved);
});

test('Kontaktwiederholung behält nach fehlender Sitzung Schlüssel und Entwurf nur im ursprünglichen Konto',async({page,context})=>{
  await suppressSessionSignals(page);
  await signIn(page);
  const otherTab=await context.newPage();
  await otherTab.goto('/');
  await expect(otherTab.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  const saved=await loseSavedContactResponse(page);
  await logout(otherTab);

  const rejected=contactPost(page);
  await retryButton(page).press('Enter');
  const denial=await rejected;
  expect(denial.status()).toBe(401);
  expect(denial.request().headers()['idempotency-key']).toBe(saved.key);
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,'noah@example.test');
  await openContacts(page);
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
  await expect(retryButton(page)).toHaveCount(0);
  await expect(creationForm(page).getByLabel('Name',{exact:true})).toHaveValue('');
  await logout(page);
  await signIn(page);
  await openContacts(page);
  await expect(retryButton(page)).toBeVisible();
  await expect(creationForm(page).getByLabel('Name',{exact:true})).toHaveValue(saved.name);
  await expect(creationForm(page).getByLabel('E-Mail',{exact:true})).toHaveValue(saved.email);
  await recover(page,saved);
});

test('Erster Kontaktentwurf bleibt nach Sitzungsende korrigierbar',async({page,context})=>{
  await suppressSessionSignals(page);
  await signIn(page);
  const otherTab=await context.newPage();
  await otherTab.goto('/');
  await expect(otherTab.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await openContacts(page);
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).first().press('Enter');
  const name=`Muster Erstentwurf ${crypto.randomUUID()}`;
  const form=creationForm(page);
  const nameField=form.getByLabel('Name',{exact:true});
  await nameField.fill(name);
  await logout(otherTab);

  const rejected=contactPost(page);
  await form.getByRole('button',{name:'Kontakt speichern',exact:true}).press('Enter');
  const denial=await rejected;
  expect(denial.status()).toBe(401);
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page);
  await openContacts(page);
  expect(await contactIds(page,name)).toEqual([]);
  await expect(nameField).toHaveValue(name);
  await form.getByRole('button',{name:'Neuen Vorgang beginnen',exact:true}).press('Enter');
  await expect(nameField).toBeEditable();
  await expect(nameField).toHaveValue(name);
  const corrected=name+' korrigiert';
  await nameField.fill(corrected);
  const created=contactPost(page);
  await form.getByRole('button',{name:'Kontakt speichern',exact:true}).press('Enter');
  const response=await created;
  expect(response.status()).toBe(201);
  expect(response.request().headers()['idempotency-key']).not.toBe(denial.request().headers()['idempotency-key']);
  await expect(page.getByRole('region',{name:corrected,exact:true})).toBeVisible();
});
