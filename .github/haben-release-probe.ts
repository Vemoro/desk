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
    HABEN_URL: habenOrigin, HABEN_TOKEN: token, HABEN_OFFER_TAX_ORIGIN: habenOrigin,
    HABEN_OFFER_TAX_TREATMENT: 'regulaer', ZAMMAD_URL: '', ZAMMAD_TOKEN: '' };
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
    const route = path.replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '{id}');
    if (service === 'desk' && response.status !== status) {
      const knownCauses = new Map([
        ['Kunde, Positionen oder Angebotsverknüpfung wurden geändert. Lade die Vorschau neu.', 'veraltete Bestätigung'],
        ['Diese Haben-Version unterstützt die sichere Übergabe von Angebotsentwürfen nicht.', 'Angebotsvertrag'],
        ['Der Vorgangsschlüssel wurde bereits mit anderen Angaben verwendet.', 'Vorgangsschlüssel'],
        ['Unzulässige Zuordnung oder ungültiger Wert.', 'Datenbankzuordnung'],
        ['Dieser Wert oder diese Zuordnung ist bereits vorhanden.', 'Datenbankeindeutigkeit'],
        ['Die Haben-Adresse und ihre Steuerbehandlung müssen für Angebotsentwürfe bestätigt sein.', 'fehlende Angebotskonfiguration'],
        ['Die Haben-Adresse oder Steuerbehandlung wurde geändert. Lade die Vorschau neu.', 'geänderte Angebotskonfiguration'],
        ['Haben hat den Entwurf abgelehnt. Prüfe die Kundenrolle und die Angebotspositionen.', 'von Haben abgelehnter Entwurf'],
      ]);
      const body = await response.clone().json().catch(() => undefined);
      console.error('Desk-Fehlerkategorie:', knownCauses.get(body?.error) ?? 'unbekannt');
    }
    assert.equal(response.status, status, `${service} ${method} ${route}`);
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
  phase = 'Angebotsentwurf aus bestätigten Desk-Verkaufspositionen';
  const draftProject = await api('desk', '/projects', 'POST', {
    name: 'Veranstaltungsbetreuung – Musterabnahme', contact_id: contact.id,
  }, 201);
  const draftPath = `/projects/${draftProject.id}/haben-offer-draft`;
  const draftDetails = [
    { name: 'Einrichtung', quantity: 2, unit_cents: 4200, unit: 'Std.', taxRate: 1900 },
    { name: 'Programmbuch', quantity: 1, unit_cents: 3000, unit: 'Stk', taxRate: 700 },
  ];
  for (const { name, quantity, unit_cents } of draftDetails) {
    await api('desk', '/lines', 'POST', { project_id: draftProject.id, kind: 'sell', name, quantity, unit_cents }, 201);
  }
  const visible = await api('desk', draftPath);
  assert.equal(visible.state, 'ready');
  assert.equal(visible.customerId, linked.haben_id);
  assert.equal(visible.origin, habenOrigin);
  assert.equal(visible.taxTreatment, 'regulaer');

  const savedPositions = await api('desk', `/projects/${draftProject.id}/offer-positions`);
  assert.equal(savedPositions.length, draftDetails.length);
  const positions = savedPositions.map(({ name, quantity, unit_cents }: {
    name: string; quantity: number; unit_cents: number;
  }) => {
    const expected = draftDetails.find(position => position.name === name);
    assert.ok(expected);
    assert.equal(quantity, expected.quantity);
    assert.equal(unit_cents, expected.unit_cents);
    return expected;
  });
  const confirmation = {
    customerId: visible.customerId,
    origin: visible.origin,
    taxTreatment: visible.taxTreatment,
    positions,
  };
  const draft = await api('desk', draftPath, 'POST', confirmation, 201);
  assert.equal(draft.state, 'linked');
  const storedProject = await api('desk', `/projects/${draftProject.id}`);
  const offerId = storedProject.haben_offer_id;
  assert.ok(offerId);
  assert.equal(draft.url, `${habenOrigin}/angebote/${offerId}`);
  assert.equal(storedProject.haben_offer.status, 'entwurf');

  const target = await api('haben', `/angebote/${offerId}`);
  assert.equal(target.externalSource, 'desk');
  assert.equal(target.externalId, draftProject.id);
  assert.equal(target.contactId, linked.haben_id);
  assert.equal(target.listStatus, 'entwurf');
  assert.equal(target.number, null);
  assert.equal(target.net, 11400);
  assert.equal(target.gross, 13206);
  assert.deepEqual(
    target.lines.map(({ description, quantity, unit, unitPrice, taxRate }: {
      description: string; quantity: number; unit: string; unitPrice: number; taxRate: number;
    }) => ({ description, quantity, unit, unitPrice, taxRate })),
    positions.map(({ name, quantity, unit_cents, unit, taxRate }: (typeof draftDetails)[number]) => ({
      description: name, quantity: quantity * 1000, unit, unitPrice: unit_cents, taxRate,
    })),
  );

  phase = 'Wiederholung bleibt beim selben Angebotsentwurf';
  const refreshed = await api('desk', draftPath + '/retry', 'POST', {}, 201);
  assert.equal(refreshed.state, 'linked');
  assert.equal(refreshed.url, draft.url);
  await api('desk', draftPath, 'POST', confirmation, 409);
  const replay = await api('haben', '/angebote', 'POST', {
    externalSource: 'desk', externalId: draftProject.id, contactId: linked.haben_id,
    priceMode: 'netto', lines: draft.confirmedPositions,
  });
  assert.equal(replay.id, offerId);
  const listed = await api('haben', '/angebote');
  assert.equal(listed.total, 2);
  assert.equal(listed.data.filter((entry: { id: string }) => entry.id === offerId).length, 1);
  console.log(JSON.stringify({
    deskCommit: process.env.DESK_COMMIT, haben: '0.19.1', contactExport: true, contactPull: true, contactPush: true,
    conflictDetected: true, offerStatus: 'entwurf', deskDraftLinked: true, repeatKeptSingleDraft: true, publishedOrSent: false,
  }));
} catch (error) {
  console.error(`Haben-Probe fehlgeschlagen: ${phase}. ${error instanceof assert.AssertionError ? error.message : error instanceof Error ? error.name : 'Unbekannter Fehler'}`);
  process.exitCode = 1;
} finally {
  await browser.close();
  if (desk && desk.exitCode === null) { desk.kill(); await desk.exited; }
}
