import { expect,test,type Page } from '@playwright/test';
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

  const other=await page.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await other.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(other,'noah@example.test');
  await other.close();

  await page.getByRole('button',{name:'Erneut laden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByText('Das angemeldete Konto hat gewechselt. Melde dich erneut an.')).toBeVisible();
  expect(failedLoads).toBe(oldLoads);
});
