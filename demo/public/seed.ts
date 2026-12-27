import { demoOrigin, guestEmail, seedAdminEmail, upstreamDesk } from './settings';

const origin = demoOrigin(process.env.DESK_DEMO_ORIGIN);
const adminPassword = process.env.DESK_DEMO_ADMIN_PASSWORD;
const guestPassword = process.env.DESK_DEMO_GUEST_PASSWORD;
if (!adminPassword || !/^[0-9a-f]{48,}$/i.test(adminPassword) || !guestPassword ||
  guestPassword.length < 12 || guestPassword.length > 200 || adminPassword === guestPassword) {
  throw new Error('Unterschiedliche Demo-Passwörter setzen. Für die Administration mindestens 48 zufällige Hex-Zeichen verwenden.');
}

async function request(path: string, method: 'GET' | 'POST' | 'PATCH', cookie?: string, value?: object) {
  const headers = new Headers({ Origin: origin });
  if (cookie) headers.set('Cookie', cookie);
  if (value) headers.set('Content-Type', 'application/json');
  const response = await fetch(upstreamDesk + '/api/v1/' + path, {
    method, headers, body: value && JSON.stringify(value), redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(method + ' ' + path + ' meldete HTTP ' + response.status);
  return response;
}

const login = await request('login', 'POST', undefined, { email: seedAdminEmail, password: adminPassword });
const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
if (!cookie) throw new Error('Die Admin-Sitzung für die Demo konnte nicht angelegt werden.');

type RecordId = { id: string };
async function create(path: string, value: object) {
  return (await (await request(path, 'POST', cookie, value)).json() as RecordId).id;
}

async function seedExamples() {
  const existing = await (await request('projects?limit=1', 'GET', cookie)).json() as RecordId[];
  if (existing.length) throw new Error('Zum Befüllen der Demo ist eine leere Projektdatenbank erforderlich.');

  const guestId = await create('users', {
    name: 'Noah Beispiel', email: guestEmail, password: guestPassword, role: 'member',
  });
  const locationId = await create('locations', { name: 'Musterlager' });
  const deviceId = await create('items', {
    name: 'Mobiles Technikset', code: 'DEMO-GER-01', kind: 'equipment', inventory_number: 'INV-DEMO-01',
  });
  const materialId = await create('items', { name: 'Montageband', code: 'DEMO-MAT-01', kind: 'consumable' });
  const contactId = await create('contacts', { name: 'Kulturhaus am Park', email: 'anfrage@kulturhaus.example.test' });
  const projectId = await create('projects', {
    name: 'Veranstaltungsbetreuung im Kulturhaus', contact_id: contactId,
    due: new Date().toISOString().slice(0, 10), cost_center: 'DEMO-101', offer_ref: 'DEMO-ANG-101', invoice_ref: 'DEMO-RE-101',
    notes: 'Abgeschlossenes Beispiel von Muster Auftragsservice. Kontakt, Aufgaben, Kalkulation, Lager und Ist-Kosten sind fiktiv.',
  });
  await request('projects/' + projectId + '/stage', 'PATCH', cookie, { stage: 'planning' });
  await create('tasks', { project_id: projectId, name: 'Technikbedarf abgleichen', status: 'done', assignee_id: guestId });
  await create('lines', { project_id: projectId, kind: 'buy', name: 'Geplantes Material', quantity: 2, unit_cents: 4000 });
  await create('lines', { project_id: projectId, kind: 'sell', name: 'Veranstaltungsbetreuung', quantity: 1, unit_cents: 18000 });
  await create('movements', { action: 'receive', item_id: deviceId, location_id: locationId, project_id: projectId, quantity: 1 });
  await create('movements', { action: 'receive', item_id: materialId, location_id: locationId, project_id: projectId, quantity: 4 });

  const now = Date.now();
  const period = {
    project_id: projectId,
    starts_at: new Date(now - 3600_000).toISOString(),
    ends_at: new Date(now + 3600_000).toISOString(),
  };
  const person = await create('reservations', { ...period, user_id: guestId, quantity: 1 });
  const device = await create('reservations', { ...period, item_id: deviceId, location_id: locationId, quantity: 1 });
  const material = await create('reservations', { ...period, item_id: materialId, location_id: locationId, quantity: 4 });
  for (const stage of ['offered', 'confirmed']) await request('projects/' + projectId + '/stage', 'PATCH', cookie, { stage });
  for (const reservationId of [person, device, material]) {
    await request('reservations/' + reservationId, 'PATCH', cookie, { status: 'firm' });
  }
  await request('projects/' + projectId + '/stage', 'PATCH', cookie, { stage: 'running' });
  for (const action of ['issue', 'return']) await create('movements', { action, reservation_id: device, quantity: 1 });
  await create('movements', { action: 'consume', reservation_id: material, quantity: 2 });
  await create('projects/' + projectId + '/costs', { reference: 'DEMO-BEL-101', name: 'Verwendetes Material', cents: 6290 });
  await request('projects/' + projectId + '/stage', 'PATCH', cookie, { stage: 'complete' });

  const officeContact = await create('contacts', { name: 'Kontor West', email: 'anfrage@kontor.example.test' });
  const office = await create('projects', {
    name: 'Büroinstallation Westflügel', contact_id: officeContact, cost_center: 'DEMO-102',
    due: new Date(now + 86400_000).toISOString().slice(0, 10),
    notes: 'Offene Musteranfrage als Einstieg in einen neuen Projektablauf.',
  });
  await create('tasks', { project_id: office, name: 'Auftrag besprechen', status: 'todo', assignee_id: guestId });
}

try {
  await seedExamples();
  console.log('Demo-Aufträge und Gastkonto angelegt.');
} finally {
  await request('logout', 'POST', cookie);
}
