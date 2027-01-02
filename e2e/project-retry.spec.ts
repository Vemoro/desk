import { expect,test,type Page } from '@playwright/test';
import { chooseObject,signIn,suppressSessionSignals } from './session';

const contact='Kontor West';
const due='2026-12-18';
const note='Material und Raum für den Werkstatttag abstimmen.';
const pending='Der letzte Vorgang kann bereits gespeichert sein.';
const projectPath='**/api/v1/projects';
const accountChanged='Das angemeldete Konto hat gewechselt. Melde dich mit dem ursprünglichen Konto an.';

async function fillForm(page:Page,name:string){
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
  await page.getByRole('button',{name:'Neues Projekt',exact:true}).press('Enter');
  const nameField=page.getByLabel('Projektname',{exact:true});
  await expect(nameField).toBeFocused();
  await nameField.fill(name);
  await chooseObject(page,page.getByRole('combobox',{name:'Interessent',exact:true}),contact);
  await page.getByLabel('Termin',{exact:true}).fill(due);
  await page.getByLabel('Notiz',{exact:true}).fill(note);
}

async function savedProjects(page:Page,name:string){
  const response=await page.request.get('/api/v1/projects?limit=200');
  expect(response.status()).toBe(200);
  const projects=await response.json() as {id:string;name:string}[];
  return projects.filter(project=>project.name===name).map(project=>project.id).sort();
}

function projectPost(page:Page){
  return page.waitForResponse(response=>
    response.request().method()==='POST' && new URL(response.url()).pathname==='/api/v1/projects',
  );
}

async function switchAccount(page:Page,email?:string){
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,email);
}

for(const committed of [true,false]) {
  test(`Projektanlage lässt sich nach ${committed?'verlorener Antwort':'unterbrochener Anfrage'} im selben Tab einmalig klären`,async({page})=>{
    const name=`Muster Werkstatttag ${crypto.randomUUID()}`;
    await signIn(page);
    await fillForm(page,name);
    const calls:{key?:string;input:unknown;id?:string}[]=[];
    await page.route(projectPath,async route=>{
      if(route.request().method()!=='POST') return route.continue();
      const call:typeof calls[number]={key:route.request().headers()['idempotency-key'],input:route.request().postDataJSON()};
      calls.push(call);
      if(!committed && calls.length===1) return route.abort('failed');
      const response=await route.fetch();
      expect(response.status()).toBe(201);
      call.id=(await response.json()).id;
      if(calls.length===1) return route.abort('failed');
      return route.fulfill({response});
    });

    const submit=page.getByRole('button',{name:'Projekt speichern',exact:true});
    await submit.press('Enter');
    await expect(page.getByText(pending,{exact:false})).toBeVisible();
    expect(calls[0].key).toBeTruthy();
    expect(await savedProjects(page,name)).toEqual(committed?[calls[0].id]:[]);
    await page.reload();
    await expect(page.getByText(pending,{exact:false})).toBeVisible();
    await expect(page.getByLabel('Projektname',{exact:true})).toHaveValue(name);
    await expect(page.getByRole('combobox',{name:'Interessent',exact:true})).toHaveValue(contact);
    await expect(page.getByLabel('Termin',{exact:true})).toHaveValue(due);
    await expect(page.getByLabel('Notiz',{exact:true})).toHaveValue(note);
    await expect(submit).toBeDisabled();
    await page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true}).press('Enter');
    await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
    expect(calls[1].input).toEqual(calls[0].input);
    expect(calls[1].key).toBe(calls[0].key);
    if(committed) expect(calls[1].id).toBe(calls[0].id);
    expect(await savedProjects(page,name)).toEqual([calls[1].id]);
    expect(new URL(page.url()).hash).toBe(`#projects/${calls[1].id}`);

    if(committed){
      await fillForm(page,name);
      await expect(page.getByText(pending,{exact:false})).toHaveCount(0);
      await submit.click();
      await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
      expect(calls[2].key).toBeTruthy();
      expect(calls[2].key).not.toBe(calls[1].key);
      expect(calls[2].input).toEqual(calls[1].input);
      expect(await savedProjects(page,name)).toEqual([calls[1].id,calls[2].id].sort());
    }
  });
}

for(const status of [400,409]) {
  test(`Projektanlage gibt nach erstmaligem HTTP ${status} die Eingaben zur Korrektur frei`,async({page})=>{
    const name=`Muster Korrektur ${crypto.randomUUID()}`;
    await signIn(page);
    await fillForm(page,name);
    const keys:(string|undefined)[]=[];
    await page.route(projectPath,async route=>{
      if(route.request().method()!=='POST') return route.continue();
      keys.push(route.request().headers()['idempotency-key']);
      const original=route.request().postDataJSON();
      const invalid=status===400 ? {...original,name:''} : {...original,contact_id:crypto.randomUUID()};
      const response=await route.fetch(keys.length===1?{postData:invalid}:{});
      expect(response.status()).toBe(keys.length===1?status:201);
      await route.fulfill({response});
    });
    const submit=page.getByRole('button',{name:'Projekt speichern',exact:true});
    await submit.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByText(pending,{exact:false})).toHaveCount(0);
    await expect(page.getByLabel('Projektname',{exact:true})).toBeEditable();
    await expect(page.getByRole('combobox',{name:'Interessent',exact:true})).toHaveValue(contact);
    expect(await savedProjects(page,name)).toEqual([]);
    await submit.click();
    await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
    expect(keys[0]).toBeTruthy();
    expect(keys[1]).toBeTruthy();
    expect(keys[1]).not.toBe(keys[0]);
    expect(await savedProjects(page,name)).toHaveLength(1);
  });
}

test('Projektanlage lässt nach einem Konflikt bei der Wiederholung einen bewussten neuen Vorgang zu',async({page})=>{
  const name=`Muster Neuer Vorgang ${crypto.randomUUID()}`;
  await signIn(page);
  await fillForm(page,name);
  const keys:string[]=[];
  await page.route(projectPath,async route=>{
    if(route.request().method()!=='POST') return route.continue();
    keys.push(route.request().headers()['idempotency-key']);
    const changed={...route.request().postDataJSON(),notes:'Eine andere Notiz'};
    const response=await route.fetch(keys.length===2?{postData:changed}:{});
    expect(response.status()).toBe(keys.length===2?409:201);
    if(keys.length===1) return route.abort('failed');
    await route.fulfill({response});
  });

  const submit=page.getByRole('button',{name:'Projekt speichern',exact:true});
  await submit.click();
  await expect(page.getByText('Ein neuer Vorgang kann ein weiteres Projekt anlegen.',{exact:false})).toBeVisible();
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true}).click();
  await expect(page.getByRole('alert')).toHaveText('Der Vorgangsschlüssel wurde bereits mit anderen Angaben verwendet.');
  await expect(submit).toBeDisabled();
  expect(keys[1]).toBe(keys[0]);
  expect(await savedProjects(page,name)).toHaveLength(1);

  await page.getByRole('button',{name:'Neuen Vorgang beginnen',exact:true}).press('Enter');
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
  await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
  expect(keys[2]).toBeTruthy();
  expect(keys[2]).not.toBe(keys[0]);
  expect(await savedProjects(page,name)).toHaveLength(2);
});

test('Erster Projektentwurf bleibt nach einem Kontowechsel im zweiten Tab bearbeitbar',async({page,context})=>{
  await suppressSessionSignals(page);
  const name=`Muster Erstentwurf ${crypto.randomUUID()}`;
  await signIn(page);
  await fillForm(page,name);
  const otherTab=await context.newPage();
  await otherTab.goto('/');
  await switchAccount(otherTab,'noah@example.test');

  const rejected=projectPost(page);
  const submit=page.getByRole('button',{name:'Projekt speichern',exact:true});
  await submit.press('Enter');
  expect((await rejected).status()).toBe(403);
  await expect(page.getByRole('alert')).toHaveText(accountChanged);
  await expect(page.getByText(pending,{exact:false})).toHaveCount(0);
  await expect(page.getByLabel('Projektname',{exact:true})).toBeEditable();
  await expect(page.getByLabel('Projektname',{exact:true})).toHaveValue(name);
  expect(await savedProjects(otherTab,name)).toEqual([]);

  await switchAccount(otherTab);
  const accepted=projectPost(page);
  await submit.press('Enter');
  expect((await accepted).status()).toBe(201);
  await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
  expect(await savedProjects(page,name)).toHaveLength(1);
});

test('Projektwiederholung behält Schlüssel und Projekt-ID beim Kontowechsel im zweiten Tab',async({page,context})=>{
  await suppressSessionSignals(page);
  const name=`Muster Wiederholung ${crypto.randomUUID()}`;
  const retry=page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
  let key:string|undefined;
  let originalId:string|undefined;
  await signIn(page);
  await fillForm(page,name);
  await page.route(projectPath,async route=>{
    if(route.request().method()!=='POST') return route.continue();
    key=route.request().headers()['idempotency-key'];
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    originalId=(await response.json()).id;
    await route.abort('failed');
  });
  await page.getByRole('button',{name:'Projekt speichern',exact:true}).press('Enter');
  await expect(retry).toBeVisible();
  await page.unroute(projectPath);
  expect(key).toBeTruthy();
  expect(originalId).toBeTruthy();

  const otherTab=await context.newPage();
  await otherTab.goto('/');
  await switchAccount(otherTab,'noah@example.test');
  const rejected=projectPost(page);
  await retry.press('Enter');
  const denial=await rejected;
  expect(denial.status()).toBe(403);
  expect(denial.request().headers()['idempotency-key']).toBe(key);
  await expect(page.getByRole('alert')).toHaveText(accountChanged);
  await expect(retry).toBeVisible();
  expect(await savedProjects(otherTab,name)).toEqual([originalId]);

  await switchAccount(otherTab);
  const recovered=projectPost(page);
  await retry.press('Enter');
  const response=await recovered;
  expect(response.status()).toBe(201);
  expect(response.request().headers()['idempotency-key']).toBe(key);
  expect((await response.json()).id).toBe(originalId);
  await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
  expect(await savedProjects(page,name)).toEqual([originalId]);
});
