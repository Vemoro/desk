import { beforeAll, expect, test } from 'bun:test';

const database = process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');

const { handle } = await import('../src/server/api');
const { createAccount, createToken } = await import('../src/server/auth');
const { saveCore } = await import('../src/server/core');
const { db } = await import('../src/server/db');

let large: string;
let small: string;
let empty: string;
let token: string;

beforeAll(async () => {
  const account = await createAccount({
    email: crypto.randomUUID() + '@example.test',
    name: 'Muster Auftragsservice',
    password: 'muster-test-passwort',
    role: 'admin',
  });
  if (!account) throw new Error('Testkonto konnte nicht angelegt werden.');
  ({ token } = await createToken(account, { label: 'Projektcontrolling lesen', scope: 'read' }));
  const contact = await saveCore('contacts', { name: 'Muster Auftragsservice' });
  const project = (name: string) => saveCore('projects', { name, contact_id: contact.id });
  large = (await project('Großer Musterauftrag')).id;
  small = (await project('Musterauftrag mit Gutschrift')).id;
  empty = (await project('Leerer Musterauftrag')).id;
  await db.unsafe(`
    INSERT INTO lines(project_id,kind,name,quantity,unit_cents)
    SELECT $1::uuid,'buy','Einkauf ' || number,1000000,100000000 FROM generate_series(1,91) AS number
    UNION ALL SELECT $1::uuid,'sell','Verkauf ' || number,1000000,100000000 FROM generate_series(1,71) AS number
    UNION ALL VALUES ($1::uuid,'buy','Einkauf Cent',1,1),($1::uuid,'sell','Verkauf Cent',1,1),($2::uuid,'buy','Montage',2,1)
  `, [large, small]);
  await db.unsafe(`
    INSERT INTO costs(project_id,source,reference,name,cents)
    VALUES($1,'manual',$1::uuid::text,'Mustergutschrift',-1)
  `, [small]);
});

function read(project: string, search = '', authenticated = true) {
  const headers = authenticated ? { Authorization: `Bearer ${token}` } : undefined;
  return handle(new Request(`http://desk.local/api/v1/projects/${project}/controlling${search}`, { headers }));
}

const exact = '?amount_format=exact';

async function amounts(project: string, search = '') {
  const response = await read(project, search);
  expect(response.status).toBe(200);
  return response.json();
}

test('Der exakte REST-Abruf erhält bei großen Projektbeträgen den letzten Cent', async () => {
  expect(await amounts(large)).toEqual({
    planned_buy: 9_100_000_000_000_000, planned_sell: 7_100_000_000_000_001, actual: 0,
    difference: -9_100_000_000_000_000,
  });
  expect(await amounts(large, exact)).toEqual({
    planned_buy: '9100000000000001', planned_sell: '7100000000000001', actual: '0',
    difference: '-9100000000000001',
  });
});

test('Controlling liefert Gutschriften und leere Summen in beiden Ausgabeformaten', async () => {
  expect(await amounts(small)).toEqual({ planned_buy: 2, planned_sell: 0, actual: -1, difference: -3 });
  expect(await amounts(small, exact)).toEqual({ planned_buy: '2', planned_sell: '0', actual: '-1', difference: '-3' });
  expect(await amounts(empty)).toEqual({ planned_buy: 0, planned_sell: 0, actual: 0, difference: 0 });
  expect(await amounts(empty, exact)).toEqual({ planned_buy: '0', planned_sell: '0', actual: '0', difference: '0' });
});

test('Der exakte REST-Abruf schützt den Projektzugriff und prüft das Ausgabeformat', async () => {
  expect((await read(large, exact, false)).status).toBe(401);
  expect((await read(crypto.randomUUID(), exact)).status).toBe(404);
  expect((await read(large, '?amount_format=unsupported')).status).toBe(400);
});
