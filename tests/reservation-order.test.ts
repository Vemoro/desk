import { expect, test } from 'bun:test';
import { fixture } from './fixture';
import { required } from '../src/server/errors';

const database = process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const { createAccount, createToken } = await import('../src/server/auth');
const { handle } = await import('../src/server/api');
const { saveCore } = await import('../src/server/core');
const { db, first } = await import('../src/server/db');
const { createMovement, createReservation } = await import('../src/server/stock');
const { reservationListResponse } = await import('../src/server/contracts');

test('Reservierungsseiten behalten die Zeitfolge bei Offset-Gleichstand und Mikrosekunden', async () => {
  const actor = await createAccount({
    email: `sortierung-${crypto.randomUUID()}@example.test`, name: 'Muster Planung',
    password: 'muster-test-passwort', role: 'admin',
  });
  if (!actor) throw new Error('Das Testkonto konnte nicht angelegt werden.');
  const data = await fixture(saveCore, 'Muster Reservierungsfolge');
  // Use an empty day after existing fixtures so this test can run again on the same database.
  const { count: offset, day } = required(await first<{ count: number; day: string }>(db, `
    SELECT count(*)::int AS count,
      to_char(greatest(current_date, max(starts_at AT TIME ZONE 'UTC')::date) + 1, 'YYYY-MM-DD') AS day
    FROM reservations
  `));
  const firstStart = `${day}T08:00:00.000050Z`;
  const base = { project_id: data.project, quantity: 1, ends_at: `${day}T10:00:00Z` };
  const item = { item_id: data.material, location_id: data.location };
  await createMovement({...item,action:'receive',quantity:1},actor.id);
  const reserve = async (input: Parameters<typeof createReservation>[0]) => {
    const reservation = required(await createReservation(input));
    return reservation.id;
  };
  const last = await reserve({ ...base, ...item, starts_at: `${day}T08:00:00.000900Z` });
  const tiedItem = await reserve({ ...base, ...item, starts_at: `${day}T09:00:00.000100+01:00` });
  const secondTiedItem = await reserve({ ...base, ...item, starts_at: `${day}T08:00:00.000100Z` });
  const tiedPerson = await reserve({ ...base, user_id: actor.id, starts_at: `${day}T08:00:00.000100Z` });
  const firstItem = await reserve({ ...base, ...item, starts_at: firstStart });
  await db.unsafe("UPDATE reservations SET status='firm' WHERE id=$1",[tiedPerson]);

  const { token } = await createToken(actor, { label: 'Reservierungen lesen', scope: 'read' });
  async function page(pageOffset: number, limit: number) {
    const params = new URLSearchParams({ limit: String(limit), offset: String(pageOffset) });
    const request = new Request(`http://desk.local/api/v1/reservations?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const response = await handle(request);
    expect(response.status).toBe(200);
    return await response.json() as { id: string; status: string; bookable_quantity: number; checked_out: number }[];
  }
  const [lowerId, higherId] = [tiedItem, secondTiedItem].sort();
  const firstPage=await page(offset,3);
  expect(firstPage.map(row=>row.id)).toEqual([firstItem,tiedPerson,lowerId]);
  expect(firstPage[0]).toMatchObject({status:'tentative',bookable_quantity:0,checked_out:0});
  expect(firstPage[1]).toMatchObject({status:'firm',bookable_quantity:0,checked_out:0});
  expect((await page(offset+3,2)).map(row=>row.id)).toEqual([higherId,last]);

  const expanded=await reserve({...base,...item,
    starts_at:'9999-12-31T23:59:00-01:00',ends_at:'9999-12-31T23:59:30-01:00',
  });
  try {
    const expandedPage=await page(offset+5,1);
    expect(reservationListResponse.parse(expandedPage)[0]).toMatchObject({
      id:expanded,starts_at:'+010000-01-01T00:59:00.000Z',ends_at:'+010000-01-01T00:59:30.000Z',
    });
  } finally {
    await db.unsafe('DELETE FROM reservations WHERE id=$1',[expanded]);
  }
});
