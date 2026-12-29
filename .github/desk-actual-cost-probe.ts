import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';

const origin = 'http://127.0.0.1:4331';
const haben = 'http://127.0.0.1:4330';
const password = () => randomBytes(24).toString('hex');
const credentialFile = process.env.HABEN_PROBE_FILE;
assert.ok(credentialFile);
const { token, otherToken, originalId, replacementId } = await Bun.file(credentialFile).json();
const database = new URL(process.env.DATABASE_URL ?? '');
assert.equal(database.hostname, '127.0.0.1');
assert.equal(database.pathname, '/desk_test');
const deskPassword = password();
const env = {
  ...process.env, HOST: '127.0.0.1', PORT: '4331', NITRO_HOST: '127.0.0.1', NITRO_PORT: '4331',
  DESK_ORIGIN: origin, DESK_AUTH_SECRET: password(), DESK_ADMIN_PASSWORD: deskPassword,
  HABEN_URL: haben, HABEN_TOKEN: otherToken, HABEN_COSTS_TOKEN: token, HABEN_COSTS_DIMENSION: 'kost1',
  ZAMMAD_URL: '', ZAMMAD_TOKEN: '',
};
const admin = Bun.spawnSync(['bun', 'scripts/admin.ts', 'desk-probe@example.test', 'Muster Auftragsservice'], { env });
assert.equal(admin.exitCode, 0);
const desk = Bun.spawn(['bun', 'run', 'start'], { env, stdout: 'ignore', stderr: 'ignore' });

let phase = 'Haben-API-Rechte und Desk-Anmeldung';
try {
  const requestHaben = (path: string, value: string) => fetch(haben + '/api/v1' + path, {
    headers: { Authorization: 'Bearer ' + value }, signal: AbortSignal.timeout(10_000),
  });
  assert.equal((await requestHaben('/ist-kosten', otherToken)).status, 403);
  assert.equal((await requestHaben('/belege/' + originalId, token)).status, 403);
  const contract = await requestHaben('/openapi.json', token).then(response => response.json());
  assert.ok(contract.paths['/ist-kosten'].get);
  for (let attempt = 0; attempt < 40; attempt++) {
    if (await fetch(origin + '/api/v1/ready').then(response => response.ok).catch(() => false)) break;
    await Bun.sleep(250);
  }
  const login = await fetch(origin + '/api/v1/login', {
    method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'desk-probe@example.test', password: deskPassword }),
  });
  assert.equal(login.status, 200);
  const cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
  assert.ok(cookie);
  async function api(path: string, value?: object, expected = 200) {
    const response = await fetch(origin + '/api/v1' + path, {
      method: value === undefined ? 'GET' : 'POST',
      headers: { Cookie: cookie, Origin: origin, 'Content-Type': 'application/json' },
      body: value === undefined ? undefined : JSON.stringify(value), signal: AbortSignal.timeout(18_000),
    });
    assert.equal(response.status, expected, path.replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, '{id}'));
    return response.json();
  }
  const contact = await api('/contacts', { name: 'Muster Auftragsservice' }, 201);
  const setupProject = (name: string, cost_center: string) => api('/projects', { name, cost_center, contact_id: contact.id }, 201);
  const a = await setupProject('Büroinstallation', 'A');
  const b = await setupProject('Nacharbeit', 'B');
  const region = await setupProject('Region Nord', 'NORD');
  assert.equal((await api('/integrations')).habenCosts, true);
  const controlling = (project: { id: string }) => api('/projects/' + project.id + '/controlling');
  const january = { from: '2026-01-08', to: '2026-01-08' };
  const february = { from: '2026-02-01', to: '2026-02-28' };
  const preview = (range: { from: string; to: string }) => api('/integrations/haben/costs/preview', range);
  const confirm = (range: { from: string; to: string }, revision: string) =>
    api('/integrations/haben/costs/confirm', { ...range, revision });
  type Line = { amount: number; documentId: string; replacesDocumentId: string | null;
    reversesEntryId: string | null; entryId: string; bookingDate: string; suggestedProjectId: string | null };

  phase = 'Lesende Vorschau und erste Buchungsperiode';
  const original = await preview(january);
  assert.equal(original.blockedReason, null);
  assert.equal(original.dimension, 'kost1');
  assert.equal(original.rows.length, 2);
  assert.ok(original.rows.every((row: Line) => row.documentId === originalId && row.bookingDate === '2026-01-08'));
  const assigned = original.rows.find((row: Line) => row.amount === 6000);
  assert.equal(assigned?.suggestedProjectId, a.id);
  assert.deepEqual(assigned?.costCenters, { kost1: 'A', kost2: 'NORD' });
  assert.equal(original.rows.find((row: Line) => row.amount === 4000)?.suggestedProjectId, null);
  assert.equal((await api('/costs')).length, 0);
  assert.equal((await controlling(a)).actual, 0);
  assert.equal((await confirm(january, original.revision)).imported, 2);
  assert.equal((await controlling(a)).actual, 6000);
  assert.equal((await controlling(region)).actual, 0);

  phase = 'Gegenbuchungen und Ersatzbeleg aus der nächsten Periode';
  const correction = await preview(february);
  assert.equal(correction.blockedReason, null);
  assert.equal(correction.rows.length, 3);
  assert.equal(correction.rows.find((row: Line) => row.amount === -6000)?.suggestedProjectId, a.id);
  assert.equal(correction.rows.find((row: Line) => row.amount === -4000)?.suggestedProjectId, null);
  const reversed = correction.rows.filter((row: Line) => row.amount < 0);
  assert.ok(reversed.every((row: Line) => row.reversesEntryId === assigned.entryId && row.documentId === originalId));
  const replacement = correction.rows.find((row: Line) => row.amount === 10000);
  assert.equal(replacement?.documentId, replacementId);
  assert.equal(replacement?.replacesDocumentId, originalId);
  assert.equal(replacement?.suggestedProjectId, b.id);
  assert.equal((await controlling(a)).actual, 6000);
  assert.equal((await controlling(b)).actual, 0);
  assert.equal((await confirm(february, correction.revision)).imported, 3);
  assert.equal((await controlling(a)).actual, 0);
  assert.equal((await controlling(b)).actual, 10000);
  assert.equal((await controlling(region)).actual, 0);

  phase = 'Wiederholung und gespeicherter Belegbezug';
  assert.equal((await confirm(february, (await preview(february)).revision)).imported, 0);
  assert.equal((await confirm(january, (await preview(january)).revision)).imported, 0);
  const listed = await api('/costs');
  assert.equal(listed.length, 5);
  const replacementCost = listed.find((row: { cents: number }) => row.cents === 10000);
  const details = await api('/integrations/haben/costs/' + replacementCost.id);
  assert.equal(details.documentId, replacementId);
  assert.equal(details.replacesDocumentId, originalId);
  assert.equal((await controlling(b)).actual, 10000);
  console.log(JSON.stringify({ deskCommit: process.env.DESK_COMMIT, habenCommit: process.env.HABEN_COMMIT,
    separateReadScope: true, previewWithoutWrites: true, actualRows: 5, assignedAfterReversalCents: 0,
    replacementCents: 10000, repeatImported: 0, replacementReferenceVerified: true }));
} catch (error) {
  console.error('Ist-Kosten-Probe fehlgeschlagen: ' + phase + '. ' +
    (error instanceof assert.AssertionError ? error.message : error instanceof Error ? error.name : 'Unbekannter Fehler'));
  process.exitCode = 1;
} finally {
  if (desk.exitCode === null) { desk.kill(); await desk.exited; }
}
