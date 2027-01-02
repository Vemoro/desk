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

async function validateHabenCostPage(client: CostClient, range: HabenCostPreviewInput, after: string | null, signal: AbortSignal) {
  const params = new URLSearchParams({ ...range, limit: String(habenCostPageSize) });
  if (after !== null) params.set('after',after);
  const page = await readPage(client,params,signal);
  if ((page.nextCursor !== null && page.data.length !== habenCostPageSize) || (after !== null && !page.data.length)) {
    throw new RemoteError('Haben hat eine unvollständige Ist-Kosten-Seite geliefert.');
  }
  let previousKey = after?.toLowerCase() ?? '';
  for (const row of page.data) {
    const key = row.bookingDate + '_' + row.id.toLowerCase();
    if (row.bookingDate < range.from || row.bookingDate > range.to) {
      throw new RemoteError('Haben hat wiederholte oder außerhalb des Zeitraums liegende Ist-Kosten geliefert.');
    }
    if (key <= previousKey) throw new RemoteError('Haben hat die Ist-Kosten nicht aufsteigend geliefert.');
    previousKey = key;
  }
  const last = page.data.at(-1);
  if (page.nextCursor !== null && (!last || page.nextCursor !== last.bookingDate + '_' + last.id)) {
    throw new RemoteError('Haben hat einen ungültigen Ist-Kosten-Cursor geliefert.');
  }
  return page;
}

async function readHabenCosts(client: CostClient, range: HabenCostPreviewInput, signal: AbortSignal) {
  const result: CostPage['data'] = [];
  const ids = new Set<string>();
  let after: string | null = null;
  for (;;) {
    const page = await validateHabenCostPage(client,range,after,signal);
    for (const row of page.data) {
      const id = row.id.toLowerCase();
      if (ids.has(id)) {
        throw new RemoteError('Haben hat wiederholte oder außerhalb des Zeitraums liegende Ist-Kosten geliefert.');
      }
      ids.add(id);
      result.push(row);
    }
    if (result.length > costBatchLimit) {
      throw new DeskError(400, range.from === range.to
        ? 'Der Buchungstag umfasst mehr als 500 Ist-Kosten-Zeilen. Verwende den schrittweisen Tagesabruf über die REST-API.'
        : 'Der Zeitraum umfasst mehr als 500 Ist-Kosten-Zeilen. Wähle einen kürzeren Zeitraum oder einen einzelnen Buchungstag für den schrittweisen Abruf. Gib dafür in beiden Datumsfeldern dasselbe Datum ein.');
    }
    if (page.nextCursor === null) return result;
    after = page.nextCursor;
  }
}

export function habenCostSource() {
  const client = habenCostIntegration();
  const dimension = habenCostDimension.safeParse(process.env.HABEN_COSTS_DIMENSION);
  if (!dimension.success) throw new DeskError(503, 'Setze HABEN_COSTS_DIMENSION auf kost1 oder kost2.');
  return { client, origin:client.origin, dimension:dimension.data };
}

const costCheckHints: Record<number,string> = {
  401: 'Prüfe den API-Zugang in Haben und HABEN_COSTS_TOKEN.',
  403: 'Prüfe das Tokenrecht ist-kosten:lesen.',
  404: 'Prüfe, ob die Haben-Version den Ist-Kosten-Endpunkt unterstützt.',
};

export async function checkHabenCostConnection(signal:AbortSignal) {
  const {client,origin,dimension} = habenCostSource();
  const timeout = AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
  let page: CostPage;
  try {
    page = await readPage(client,new URLSearchParams({limit:'1'}),timeout);
  } catch(error) {
    if (!(error instanceof RemoteError)) throw error;
    const hint = costCheckHints[error.upstream ?? 0] ?? 'Prüfe die Erreichbarkeit und die Ist-Kosten-API von Haben.';
    throw new DeskError(502,`Ist-Kosten-Zugriff auf ${origin} fehlgeschlagen. ${hint}`);
  }
  const line = page.data[0];
  const lineCursor = line ? `${line.bookingDate}_${line.id}` : null;
  if (page.data.length > 1 || (page.nextCursor !== null && page.nextCursor !== lineCursor)) {
    throw new DeskError(502,`Ungültige Ist-Kosten-Seite von ${origin}. Prüfe die Ist-Kosten-API von Haben.`);
  }
  return {origin,dimension};
}

export async function fetchHabenCostDayPage(source: ReturnType<typeof habenCostSource>, day: string, after: string | null, signal: AbortSignal) {
  return validateHabenCostPage(source.client,{from:day,to:day},after,AbortSignal.any([signal,AbortSignal.timeout(12_000)]));
}

export async function fetchHabenCosts(range: HabenCostPreviewInput, signal: AbortSignal) {
  const {client,origin,dimension} = habenCostSource();
  const costs = await readHabenCosts(client,range,AbortSignal.any([signal,AbortSignal.timeout(12_000)]));
  return { origin,dimension,costs };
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
