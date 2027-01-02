import { expect,test,type Page,type Route } from '@playwright/test';
import { holdRoute,projectByName,signIn } from './session';

const contacts='**/api/v1/contacts?*';
const failed='Desk-Daten konnten nicht geladen werden.';
const unavailable={status:503,json:{error:'Kontakte sind vorübergehend nicht verfügbar.'}};

async function signInFromForm(page:Page) {
  await page.getByLabel('E-Mail').fill('mira@example.test');
  await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
}

test('Direkter Projektlink lädt nach einem Startfehler in derselben Sitzung',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,'Büroinstallation Westflügel');
  let signIns=0;
  let mode:'fail'|'hold'='fail';
  const held=holdRoute();
  await page.route('**/api/v1/login',route=>{signIns++;return route.continue();});
  await page.route(contacts,route=>mode==='fail' ? route.fulfill(unavailable) : held.resolve(route));
  await page.goto('/#projects/'+project.id);
  await page.reload();
  const heading=page.getByRole('heading',{name:project.name,exact:true});
  const retry=page.getByRole('button',{name:'Erneut laden',exact:true});
  await expect(page.getByRole('alert')).toHaveText(failed);
  await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toHaveCount(0);
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
  await expect(heading).toHaveCount(0);

  await retry.press('Enter');
  await expect(page.getByRole('alert')).toHaveText(failed);
  await expect(retry).toBeEnabled();

  mode='hold';
  await retry.press('Enter');
  const pending=await held.request;
  await expect(page.getByRole('button',{name:'Desk-Daten werden geladen …',exact:true})).toBeDisabled();
  await pending.continue();
  await expect(heading).toBeVisible();
  expect(signIns).toBe(0);
});

test.describe('Startfehler am Smartphone',()=>{
  test.use({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  test('Frische Anmeldung bleibt bei 503 gültig und führt bei 401 wieder zur Anmeldung',async({page})=>{
    let expired=false;
    await page.route(contacts,route=>expired
      ? route.fulfill({status:401,json:{error:'Anmeldung erforderlich.'}})
      : route.fulfill(unavailable));
    await page.goto('/');
    await signInFromForm(page);
    await expect(page.getByRole('alert')).toHaveText(failed);
    expect((await page.request.get('/api/v1/me')).status()).toBe(200);
    await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
    expired=true;
    await page.getByRole('button',{name:'Erneut laden',exact:true}).tap();
    await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await expect(page.getByRole('button',{name:'Erneut laden',exact:true})).toHaveCount(0);
  });
});

test('Verspätete Startdaten bleiben nach der Abmeldung ausgeblendet',async({page})=>{
  const held=holdRoute();
  let hold=false;
  await page.route(contacts,route=>hold ? held.resolve(route) : route.fulfill(unavailable));
  await page.goto('/');
  await signInFromForm(page);
  await expect(page.getByRole('alert')).toHaveText(failed);
  hold=true;
  await page.getByRole('button',{name:'Erneut laden',exact:true}).click();
  const pending=await held.request;
  const response=await pending.fetch();
  expect(response.ok()).toBe(true);
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await pending.fulfill({response});
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
  expect((await page.request.get('/api/v1/me')).status()).toBe(401);
});

test('Ein in einem anderen Tab gewechseltes Konto übernimmt keine Startdaten der alten Sitzung',async({page})=>{
  let failedLoads=0;
  await page.route(contacts,route=>{
    failedLoads++;
    return route.fulfill(unavailable);
  });
  await page.goto('/');
  await signInFromForm(page);
  await expect(page.getByRole('alert')).toHaveText(failed);
  const oldLoads=failedLoads;

  await switchAccount(page);

  await page.getByRole('button',{name:'Erneut laden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByText('Das angemeldete Konto hat gewechselt. Melde dich erneut an.')).toBeVisible();
  expect(failedLoads).toBe(oldLoads);
});

async function switchAccount(page:Page) {
  const other=await page.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await other.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(other,'noah@example.test');
  await other.close();
}

test('Verspätete Identitätsantwort kann die Daten eines anderen Kontos nicht öffnen',async({page})=>{
  await signIn(page);
  const firstIdentity=holdRoute();
  const pendingIdentities:Route[]=[];
  let loading=true;
  await page.route('**/api/v1/me',route=>{
    if(!loading) return route.continue();
    pendingIdentities.push(route);
    firstIdentity.resolve(route);
  });
  await page.reload();
  await firstIdentity.request;
  const oldIdentity=await (await page.request.get('/api/v1/me')).json();
  expect(oldIdentity).toMatchObject({email:'mira@example.test'});
  await switchAccount(page);
  expect(await (await page.request.get('/api/v1/me')).json()).toMatchObject({email:'noah@example.test'});
  loading=false;
  await Promise.all(pendingIdentities.map(route=>route.fulfill({json:oldIdentity})));
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByText('Das angemeldete Konto hat gewechselt. Melde dich erneut an.')).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
});

test('Kontowechsel während des Wiederholens wird auch ohne Browser-Speicher erkannt',async({page})=>{
  await page.context().addInitScript(()=>{
    const setItem=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if(key==='desk-session-change') throw new Error('Testspeicher gesperrt');
      return setItem.call(this,key,value);
    };
  });
  const held=holdRoute();
  let hold=false;
  await page.route(contacts,route=>hold ? held.resolve(route) : route.fulfill(unavailable));
  await page.goto('/');
  await signInFromForm(page);
  await expect(page.getByRole('alert')).toHaveText(failed);
  hold=true;
  await page.getByRole('button',{name:'Erneut laden',exact:true}).click();
  const pending=await held.request;
  await switchAccount(page);
  const response=await page.request.get(pending.request().url(),{
    headers:Object.fromEntries(Object.entries(pending.request().headers()).filter(([name])=>name!=='cookie')),
  });
  await pending.fulfill({response});
  expect(response.status()).toBe(403);
  expect(await response.json()).toMatchObject({code:'desk_account_changed'});
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
});

test('Alle Startdaten-Endpunkte verweigern eine abweichende Konto-ID',async({page})=>{
  await signIn(page);
  const identity=await (await page.request.get('/api/v1/me')).json();
  const endpoints=['me','integrations','contacts','projects','tasks/kanban','users','reservations','locations','items'];
  for(const endpoint of endpoints) {
    const path='/api/v1/'+endpoint;
    const matched=await page.request.get(path,{headers:{'Desk-Expected-Account':identity.id}});
    expect(matched.status(),endpoint).toBe(200);
    const changed=await page.request.get(path,{headers:{'Desk-Expected-Account':'10000000-0000-4000-8000-000000000001'}});
    expect(changed.status(),endpoint).toBe(403);
    expect(await changed.json(),endpoint).toMatchObject({code:'desk_account_changed'});
  }
});
