import { DeskError } from './errors';
import { habenCostLine, type HabenCostLine } from './haben-cost-preview-contract';
import type { HabenCostFeed } from './haben-cost-preview';

export type KnownHabenCost = { booked_line: HabenCostLine; project_id: string | null };
export type PlannedHabenCost = HabenCostLine & { suggestedProjectId: string | null };

export class HabenCostPlanConflict extends DeskError {
  constructor(message: string) { super(409,message,'haben_cost_preview_conflict'); }
}

const lineId = (row: HabenCostLine) => row.id.toLowerCase();
const matchKey = (row: HabenCostLine, amount: number) => JSON.stringify([row.costCenters.kost1,row.costCenters.kost2,amount]);

export const habenCostPairKey = (row: HabenCostLine) => matchKey(row,row.reversesEntryId ? -row.amount : row.amount);

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string) {
  const groups = new Map<string,T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group) group.push(item);
    else groups.set(key,[item]);
  }
  return groups;
}

export function resolveReversalGroup(reversals: PlannedHabenCost[], originals: PlannedHabenCost[]) {
  const byKey = groupBy(originals,row=>matchKey(row,row.amount));
  const reversedByKey = groupBy(reversals,row=>matchKey(row,-row.amount));
  const resolved = new Map<string,string|null>();
  const ambiguous = () => new HabenCostPlanConflict(
    'Die Gegenbuchung lässt sich den ursprünglichen Aufwandszeilen nicht eindeutig zuordnen.',
  );
  if (byKey.size !== reversedByKey.size) throw ambiguous();
  for (const [key,group] of reversedByKey) {
    const matches = byKey.get(key);
    if (!matches || matches.length !== group.length) throw ambiguous();
    const projects = new Set(matches.map(row=>row.suggestedProjectId));
    if (projects.size !== 1) throw ambiguous();
    for (const reversal of group) resolved.set(lineId(reversal),matches[0].suggestedProjectId);
  }
  return resolved;
}

export function planHabenCosts(feed: HabenCostFeed, projects: Map<string,string>, knownRows: KnownHabenCost[]) {
  const known = new Map(knownRows.map(row=>[lineId(row.booked_line),row]));
  const estimates = new Map<string,PlannedHabenCost>();
  for (const row of knownRows) {
    estimates.set(lineId(row.booked_line),{...row.booked_line,suggestedProjectId:row.project_id});
  }
  const requested = feed.costs.map(row=>{
    const existing = known.get(lineId(row));
    if (existing && JSON.stringify(habenCostLine.parse(existing.booked_line)) !== JSON.stringify(row)) {
      throw new HabenCostPlanConflict('Eine bereits übernommene Haben-Buchungszeile hat sich geändert.');
    }
    const project = existing ? existing.project_id : projects.get(row.costCenters[feed.dimension] ?? '') ?? null;
    return {...row,suggestedProjectId:project};
  });
  for (const row of requested) {
    if (!row.reversesEntryId) estimates.set(lineId(row),row);
  }
  const originals = groupBy([...estimates.values()],row=>row.entryId.toLowerCase());
  const reversals = groupBy(requested.filter(row=>row.reversesEntryId),row=>row.entryId.toLowerCase());
  const reversingEntries = groupBy(
    [...requested,...knownRows.map(row=>row.booked_line)].filter(row=>row.reversesEntryId),
    row=>row.reversesEntryId!.toLowerCase(),
  );
  const resolved = new Map<string,string|null>();
  for (const group of reversals.values()) {
    const target = group[0].reversesEntryId!.toLowerCase();
    const matches = originals.get(target);
    if (!matches || group.some(row=>row.reversesEntryId!.toLowerCase() !== target)) {
      throw new HabenCostPlanConflict('Die ursprüngliche Haben-Buchung fehlt oder ist nicht eindeutig.');
    }
    if (new Set(reversingEntries.get(target)?.map(row=>row.entryId.toLowerCase())).size !== 1) {
      throw new HabenCostPlanConflict('Für dieselbe Haben-Buchung liegen mehrere Gegenbuchungen vor.');
    }
    for (const [id,project] of resolveReversalGroup(group,matches)) {
      const existing = known.get(id);
      if (existing && existing.project_id !== project) {
        throw new HabenCostPlanConflict('Original und Gegenbuchung haben unterschiedliche Projektzuordnungen.');
      }
      resolved.set(id,project);
    }
  }
  return requested.map(row=>resolved.has(lineId(row)) ? {...row,suggestedProjectId:resolved.get(lineId(row)) ?? null} : row);
}
