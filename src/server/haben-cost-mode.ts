import { first, type Query } from './db';
import { DeskError } from './errors';

export const habenApiCostSource = 'haben-api';
export const habenCsvCostSource = 'haben-export';

export async function lockHabenCostImports(query: Query) {
  await query.unsafe('SELECT pg_advisory_xact_lock(61714,1)');
}

export async function hasHabenCsvCosts(query: Query) {
  return Boolean(await first(query,'SELECT 1 FROM costs WHERE source=$1 LIMIT 1',[habenCsvCostSource]));
}

export async function protectGeneralCostImport(query: Query, entries: readonly { source: string }[]) {
  if (entries.some(entry=>entry.source === habenApiCostSource)) {
    throw new DeskError(400,'Haben-API-Kosten müssen über die bestätigte Haben-Vorschau übernommen werden.');
  }
  if (!entries.some(entry=>entry.source === habenCsvCostSource)) return;
  await lockHabenCostImports(query);
  if (await first(query,'SELECT 1 FROM haben_cost_entries LIMIT 1')) {
    throw new DeskError(409,'Haben-Ist-Kosten werden bereits per API übernommen. Der Haben-CSV-Import ist gesperrt.');
  }
}

export async function protectHabenCostAssignment(query: Query, costId: string, projectId: string | null) {
  if (!await first(query,'SELECT 1 FROM haben_cost_entries WHERE cost_id=$1',[costId])) return;
  await lockHabenCostImports(query);
  const conflict = await first(query,`
    SELECT 1 FROM haben_cost_entries h JOIN costs c ON c.id=h.cost_id
    WHERE h.cost_id=$1 AND c.project_id IS DISTINCT FROM $2::uuid
      AND (h.reverses_entry_id IS NOT NULL OR EXISTS(
        SELECT 1 FROM haben_cost_entries r WHERE r.origin=h.origin AND r.reverses_entry_id=h.entry_id
      ))
  `,[costId,projectId]);
  if (conflict) throw new DeskError(409,'Diese Zuordnung würde eine Haben-Buchung von ihrer Gegenbuchung trennen.');
}
