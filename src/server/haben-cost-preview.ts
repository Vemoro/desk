import type { z } from 'zod';
import { costBatchLimit } from './contracts';
import { rows, type Query } from './db';
import { DeskError } from './errors';
import { habenCostDimension, habenCostPage, habenCostPageSize, type HabenCostDimension, type HabenCostLine, type HabenCostPreviewInput } from './haben-cost-preview-contract';
import { habenCostIntegration, RemoteError } from './remote';

type CostPage = z.infer<typeof habenCostPage>;
type CostClient = ReturnType<typeof habenCostIntegration>;

async function readPage(client: CostClient, params: URLSearchParams, signal: AbortSignal) {
  const response = await client.request('/ist-kosten?' + params, 'GET', undefined, signal).catch(error => {
    if (error instanceof RemoteError && error.upstream === 404) {
      throw new RemoteError('Diese Haben-Version bietet noch keinen Ist-Kosten-Abruf an.', 404);
    }
    if (error instanceof RemoteError && (error.upstream === 401 || error.upstream === 403)) {
      throw new RemoteError('Prüfe den Haben-Token und das Recht ist-kosten:lesen.', error.upstream);
    }
    throw error;
  });
  const parsed = habenCostPage.safeParse(response);
  if (!parsed.success) throw new RemoteError('Haben hat keine gültige Ist-Kosten-Seite geliefert.');
  return parsed.data;
}

async function readHabenCosts(client: CostClient, range: HabenCostPreviewInput, signal: AbortSignal) {
  const params = new URLSearchParams({ ...range, limit: String(habenCostPageSize) });
  const result: CostPage['data'] = [];
  const ids = new Set<string>();
  let previousKey = '';
  for (;;) {
    const page = await readPage(client, params, signal);
    if ((page.nextCursor !== null && page.data.length !== habenCostPageSize)
      || (params.has('after') && page.data.length === 0)) {
      throw new RemoteError('Haben hat eine unvollständige Ist-Kosten-Seite geliefert.');
    }
    for (const row of page.data) {
      const id = row.id.toLowerCase();
      const key = row.bookingDate + '_' + id;
      if (ids.has(id) || row.bookingDate < range.from || row.bookingDate > range.to) {
        throw new RemoteError('Haben hat wiederholte oder außerhalb des Zeitraums liegende Ist-Kosten geliefert.');
      }
      if (key <= previousKey) throw new RemoteError('Haben hat die Ist-Kosten nicht aufsteigend geliefert.');
      previousKey = key;
      ids.add(id);
      result.push(row);
    }
    if (result.length > costBatchLimit) {
      throw new DeskError(400, 'Der Zeitraum umfasst mehr als 500 Ist-Kosten-Zeilen. Wähle einen kürzeren Zeitraum.');
    }
    if (page.nextCursor === null) return result;
    const last = page.data.at(-1);
    const expectedCursor = last && last.bookingDate + '_' + last.id;
    if (page.nextCursor !== expectedCursor) {
      throw new RemoteError('Haben hat einen ungültigen Ist-Kosten-Cursor geliefert.');
    }
    params.set('after', page.nextCursor);
  }
}

export async function fetchHabenCosts(range: HabenCostPreviewInput, signal: AbortSignal) {
  const client = habenCostIntegration();
  const dimension = habenCostDimension.safeParse(process.env.HABEN_COSTS_DIMENSION);
  if (!dimension.success) throw new DeskError(503, 'Setze HABEN_COSTS_DIMENSION auf kost1 oder kost2.');
  const costs = await readHabenCosts(client, range, AbortSignal.any([signal, AbortSignal.timeout(12_000)]));
  return { origin:client.origin, dimension:dimension.data, costs };
}

export type HabenCostFeed = Awaited<ReturnType<typeof fetchHabenCosts>>;

export async function suggestHabenCostProjects(query: Query, costs: HabenCostLine[], dimension: HabenCostDimension, lock = false) {
  const centers = [...new Set(costs.map(row => row.costCenters[dimension]).filter((value): value is string => Boolean(value)))];
  if (!centers.length) return new Map<string,string>();
  const projects = await rows<{ id: string; cost_center: string }>(
    query, `SELECT id,cost_center FROM projects WHERE cost_center IN (SELECT jsonb_array_elements_text($1::text::jsonb))
      ORDER BY id ${lock ? 'FOR SHARE' : ''}`,
    [JSON.stringify(centers)],
  );
  return new Map(projects.map(project => [project.cost_center, project.id]));
}
