import { strict as assert } from 'node:assert';
import { randomBytes, randomUUID } from 'node:crypto';
import { chromium } from '@playwright/test';

const habenOrigin = 'http://localhost:4330';
const deskOrigin = 'http://127.0.0.1:4331';
const password = () => randomBytes(24).toString('hex');
let phase = 'Haben-Ersteinrichtung';
let desk: ReturnType<typeof Bun.spawn> | undefined;
const browser = await chromium.launch();
const page = await browser.newPage();

try {
  await page.goto(habenOrigin + '/setup');
  await page.locator('html[data-bereit="1"]').waitFor({ state: 'attached' });
  await page.getByLabel('Einrichtungscode').fill(process.env.HABEN_SETUP_CODE ?? '');
  await page.locator('input[name=name]').fill('Muster Auftragsservice');
  await page.locator('input[name=email]').fill('haben-interop@example.test');
  await page.locator('input[name=password]').fill(password());
  phase = 'Haben-Konto anlegen';
  const [signup] = await Promise.all([
    page.waitForResponse(response => new URL(response.url()).pathname === '/api/auth/sign-up/email', { timeout: 15_000 }),
    page.getByRole('button', { name: 'Konto anlegen' }).click(),
  ]);
  assert.equal(signup.status(), 200, 'Haben-Anmeldung über den Einrichtungsdialog');
  phase = 'Optionale Haben-Einrichtungsfragen überspringen';
  await page.getByRole('link', { name: 'Später', exact: true }).click({ timeout: 20_000 });
  await page.getByRole('group', { name: 'Wie bist du selbständig?' }).waitFor();
  await page.getByRole('link', { name: 'Später', exact: true }).click();
  await page.waitForURL(url => url.pathname === '/');

  phase = 'Haben-API-Token in der Testinstanz';
  await page.goto(habenOrigin + '/einstellungen?bereich=ki');
  await page.locator('html[data-bereit="1"]').waitFor({ state: 'attached' });
  const access = page.getByLabel('Zugang für KI-Assistenten und API einschalten');
  if (!(await access.isChecked())) {
    await access.click();
    await page.getByRole('form', { name: 'Neues Token' }).waitFor();
  }
  const tokens = page.getByRole('region', { name: 'API-Tokens' });
  const form = tokens.getByRole('form', { name: 'Neues Token' });
  await form.getByLabel('Name', { exact: true }).fill('Desk Interop');
  for (const scope of ['haben:lesen', 'kontakte:lesen', 'kontakte:schreiben', 'angebote:lesen', 'angebote:entwuerfe']) {
    await form.locator(`input[name=scopes][value="${scope}"]`).setChecked(scope !== 'haben:lesen');
  }
  await form.getByRole('button', { name: 'Token anlegen' }).click();
  const token = await tokens.getByLabel('Token für „Desk Interop“').inputValue();
  if (!token.startsWith('hb_')) throw new Error('Zugangsformat stimmt nicht');
  await browser.close();

  const deskPassword = password();
  const deskEnv = { ...process.env, HOST: '127.0.0.1', PORT: '4331', NITRO_HOST: '127.0.0.1', NITRO_PORT: '4331',
    DESK_ORIGIN: deskOrigin, DESK_AUTH_SECRET: password(), DESK_ADMIN_PASSWORD: deskPassword,
    HABEN_URL: habenOrigin, HABEN_TOKEN: token, ZAMMAD_URL: '', ZAMMAD_TOKEN: '' };
  phase = 'Desk-Verbindung und lokales Konto';
  const admin = Bun.spawnSync(['bun', 'scripts/admin.ts', 'desk-interop@example.test', 'Muster Auftragsservice'], { env: deskEnv });
  assert.equal(admin.exitCode, 0);
  desk = Bun.spawn(['bun', 'run', 'start'], { env: deskEnv, stdout: 'ignore', stderr: 'ignore' });
  for (let attempt=0; attempt<40; attempt++) {
    if (await fetch(deskOrigin+'/api/v1/ready').then(response=>response.ok).catch(()=>false)) break;
    await Bun.sleep(250);
  }
  const login = await fetch(deskOrigin+'/api/v1/login', { method:'POST', headers:{Origin:deskOrigin,'Content-Type':'application/json'},
    body:JSON.stringify({email:'desk-interop@example.test',password:deskPassword}) });
  assert.equal(login.status,200);
  const cookie = login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
  assert.ok(cookie);
  async function api(service: 'desk'|'haben', path: string, method='GET', value?: object, status=200) {
    const origin=service==='desk' ? deskOrigin : habenOrigin;
    const auth=service==='desk' ? {Cookie:cookie} : {Authorization:`Bearer ${token}`};
    const response=await fetch(origin+'/api/v1'+path,{ method,redirect:'error',signal:AbortSignal.timeout(10_000),
      headers:new Headers({...auth,Origin:origin,'Content-Type':'application/json','Idempotency-Key':randomUUID()}),
      body:value===undefined?undefined:JSON.stringify(value) });
    assert.equal(response.status,status,`${service} ${method} ${path.split('/').slice(0,2).join('/')}`);
    return response.json();
  }
  assert.equal((await api('desk','/integrations')).haben,true);
  phase = 'Desk exportiert einen Musterkontakt zu Haben';
  const contact=await api('desk','/contacts','POST',{name:'Muster Auftragsservice',email:'kontakt@example.test',phone:'+49 30 555 0100'},201);
  const sync=`/contacts/${contact.id}/haben`;
  assert.equal((await api('desk',sync,'POST',{},201)).action,'exported');
  const linked=(await api('desk','/contacts')).find((row: {id:string})=>row.id===contact.id);
  assert.ok(linked?.haben_id);
  const upstream='/kontakte/'+linked.haben_id;
  assert.equal((await api('haben',upstream)).email,'kontakt@example.test');
  phase = 'Aktualisierungen in beiden Richtungen';
  await api('haben',upstream,'PATCH',{telefon:'+49 30 555 0101'});
  assert.equal((await api('desk',sync,'POST',{},201)).action,'pulled');
  assert.equal((await api('desk','/contacts')).find((row: {id:string})=>row.id===contact.id)?.phone,'+49 30 555 0101');
  await api('desk',`/contacts/${contact.id}`,'PATCH',{email:'buero@example.test'});
  assert.equal((await api('desk',sync,'POST',{},201)).action,'pushed');
  assert.equal((await api('haben',upstream)).email,'buero@example.test');
  phase = 'Kontaktkonflikt bleibt sichtbar';
  await api('haben',upstream,'PATCH',{telefon:'+49 30 555 0102'});
  await api('desk',`/contacts/${contact.id}`,'PATCH',{phone:'+49 30 555 0103'});
  assert.equal((await api('desk',sync,'POST',{},201)).action,'conflict');
  assert.equal((await api('haben',upstream)).telefon,'+49 30 555 0102');
  phase = 'Angebotsentwurf und Statusabgleich';
  const document=await api('haben','/openapi.json');
  assert.ok(document.paths['/angebote/{id}'].get);
  const quote=await api('haben','/angebote','POST',{contactId:linked.haben_id,lines:[{description:'Synthetische Planung',quantity:1000,unit:'Stk',unitPrice:4200,taxRate:1900}]},201);
  assert.equal(quote.listStatus,'entwurf');
  const project=await api('desk','/projects','POST',{name:'Büroinstallation – Musterabnahme',contact_id:contact.id},201);
  const updated=await api('desk',`/projects/${project.id}/haben-offer`,'POST',{id:quote.id},201);
  assert.equal(updated.haben_offer_id,quote.id);
  assert.equal(updated.haben_offer.status,'entwurf');
  console.log(JSON.stringify({deskCommit:process.env.DESK_COMMIT,haben:'0.19.1',contactExport:true,contactPull:true,contactPush:true,conflictDetected:true,offerStatus:'entwurf',publishedOrSent:false}));
} catch (error) {
  console.error(`Haben-Probe fehlgeschlagen: ${phase}. ${error instanceof assert.AssertionError ? error.message : error instanceof Error ? error.name : 'Unbekannter Fehler'}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  if (desk && desk.exitCode === null) { desk.kill(); await desk.exited; }
}
