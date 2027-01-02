import { expect,test,type BrowserContext,type Page,type Route } from '@playwright/test';
import { holdRoute,projectByName,signIn } from './session';

async function switchAccount(page:Page) {
  const other=await page.context().newPage();
  await other.goto('/');
  await expect(other.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await other.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(other,'noah@example.test');
  await other.close();
}

async function blockSessionSignal(context:BrowserContext) {
  await context.addInitScript(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if(key==='desk-session-change') throw new DOMException('Testspeicher gesperrt','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
}

const signalStorage=async(page:Page)=>page.evaluate(()=>{
  window.dispatchEvent(new StorageEvent('storage',{key:'desk-session-change',newValue:'muster-geändert'}));
});
const signalVisibility=async(page:Page)=>page.evaluate(()=>{
  document.dispatchEvent(new Event('visibilitychange'));
});
const checkDialog=(page:Page)=>page.getByRole('dialog',{name:'Sitzung prüfen',exact:true});
const loginHeading=(page:Page)=>page.getByRole('heading',{name:'Anmelden',exact:true});

test('Eine offene Projektliste schließt beim Kontowechsel in einem anderen Tab',async({page})=>{
  await signIn(page);
  await page.getByRole('button',{name:'Projekte',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Projekte',level:1,exact:true})).toBeVisible();
  await switchAccount(page);
  await expect(loginHeading(page)).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toBeVisible();
  await expect(page.getByRole('button',{name:'Einstellungen',exact:true})).toHaveCount(0);
  await expect(page.getByText('Noah Beispiel',{exact:true})).toBeVisible();
});

test('Sichtbarkeit prüft das Konto auch ohne verfügbaren Sitzungsmarker',async({page,context})=>{
  await blockSessionSignal(context);
  await signIn(page);
  await page.getByRole('button',{name:'Projekte',exact:true}).click();
  await switchAccount(page);
  await signalVisibility(page);
  await expect(loginHeading(page)).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
});

test('Die Prüfung sperrt die Arbeitsansicht und erhält den Kostenentwurf desselben Kontos',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,'Büroinstallation Westflügel');
  await page.goto('/#projects/'+project.id+'/finance');
  await page.getByText('Ist-Kosten erfassen',{exact:true}).click();
  const draft=page.getByLabel('Bezeichnung',{exact:true});
  await draft.fill('Musterentwurf bleibt');
  const held=holdRoute();
  await page.route('**/api/v1/me',held.resolve,{times:1});
  await signalStorage(page);
  const pending=await held.request;
  await expect(checkDialog(page)).toBeVisible();
  await expect(page.locator('.frame')).toHaveAttribute('inert','');
  await page.keyboard.press('Control+k');
  await expect(page.getByRole('searchbox',{name:'Desk durchsuchen'})).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(checkDialog(page)).toBeVisible();
  await pending.continue();
  await expect(checkDialog(page)).toHaveCount(0);
  await expect(draft).toHaveValue('Musterentwurf bleibt');
});

test('Erneute Prüfung nach einem Netzfehler lässt eine alte Antwort nach Abmeldung wirkungslos',async({page})=>{
  await signIn(page);
  await page.route('**/api/v1/me',route=>route.fulfill({status:503,json:{error:'Musterfehler'}}),{times:1});
  await signalStorage(page);
  await expect(checkDialog(page).getByRole('alert')).toHaveText('Die Desk-Sitzung konnte nicht geprüft werden.');
  const held=holdRoute();
  const pendingChecks:Route[]=[];
  await page.route('**/api/v1/me',route=>{
    pendingChecks.push(route);
    held.resolve(route);
  });
  await checkDialog(page).getByRole('button',{name:'Erneut prüfen'}).click();
  await held.request;
  const oldIdentity=await (await page.request.get('/api/v1/me')).json();
  await page.route('**/api/v1/logout',route=>route.fulfill({status:503,json:{error:'Musterfehler'}}),{times:1});
  await checkDialog(page).getByRole('button',{name:'Abmelden'}).click();
  await expect(checkDialog(page).getByText('Abmelden fehlgeschlagen.',{exact:true})).toBeVisible();
  await checkDialog(page).getByRole('button',{name:'Abmelden'}).click();
  await expect(loginHeading(page)).toBeVisible();
  await Promise.all(pendingChecks.map(route=>route.fulfill({json:oldIdentity}).catch(()=>{})));
  await expect(loginHeading(page)).toBeVisible();
  await expect(checkDialog(page)).toHaveCount(0);
});

test('Ein späteres Sichtbarkeitssignal ersetzt die Prüfung mit der alten Identität',async({page,context})=>{
  await blockSessionSignal(context);
  await signIn(page);
  await page.getByRole('button',{name:'Projekte',exact:true}).click();
  const held=holdRoute();
  await page.route('**/api/v1/me',held.resolve,{times:1});
  await signalVisibility(page);
  const pending=await held.request;
  const oldIdentity=await (await pending.fetch()).json();
  expect(oldIdentity).toMatchObject({email:'mira@example.test'});
  await switchAccount(page);
  await signalVisibility(page);
  await pending.fulfill({json:oldIdentity}).catch(()=>{});
  await expect(loginHeading(page)).toBeVisible();
  await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toHaveCount(0);
});

test('Eine neue Rolle für dasselbe Konto schließt die alte Arbeitsansicht',async({page})=>{
  await signIn(page);
  const former=await (await page.request.get('/api/v1/me')).json();
  await page.route('**/api/v1/me',route=>route.fulfill({json:{...former,role:'member'}}),{times:1});
  await signalStorage(page);
  await expect(loginHeading(page)).toBeVisible();
  await expect(page.getByText('Das Konto oder seine Rolle hat gewechselt. Melde dich erneut an.')).toBeVisible();
});
