import { createHmac, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { withAccountAccess } from './accounts';
import { first, rows, type Query } from './db';
import { DeskError } from './errors';
import { habenApiCostSource, hasHabenCsvCosts, lockHabenCostImports } from './haben-cost-mode';
import { HabenCostPlanConflict, planHabenCosts, type KnownHabenCost, type PlannedHabenCost } from './haben-cost-plan';
import { type HabenCostConfirmInput, type HabenCostPreview, type HabenCostPreviewInput } from './haben-cost-preview-contract';
import { fetchHabenCosts, suggestHabenCostProjects, type HabenCostFeed } from './haben-cost-preview';

const csvConflict = 'Haben-CSV-Kosten sind vorhanden. Kläre zuerst den Übergang zum API-Import.';

export async function requireCurrentAdminSession(query: Query, accountId: string, sessionId: string) {
  const session = await first(query,`
    SELECT s.id FROM auth_sessions s JOIN users u ON u.id=s."userId"
    WHERE s.id=$1 AND u.id=$2 AND s."expiresAt">clock_timestamp() AND u.role='admin' AND NOT u.blocked
    FOR SHARE OF s,u
  `,[sessionId,accountId]);
  if (!session) throw new DeskError(403,'Eine aktive Administratorsitzung ist erforderlich.');
}

async function knownHabenCosts(query: Query, feed: HabenCostFeed) {
  const ids = feed.costs.map(row=>row.id);
  const reversed = [...new Set(feed.costs.flatMap(row=>row.reversesEntryId ? [row.reversesEntryId] : []))];
  return rows<KnownHabenCost>(query,`
    SELECT h.booked_line,c.project_id
    FROM haben_cost_entries h JOIN costs c ON c.id=h.cost_id
    WHERE h.origin=$1 AND (h.line_id=ANY($2::uuid[]) OR h.entry_id=ANY($3::uuid[]) OR h.reverses_entry_id=ANY($3::uuid[]))
  `,[feed.origin,ids,reversed]);
}

async function resolveImport(query: Query, feed: HabenCostFeed, lock: boolean, projects?: Map<string,string>) {
  if (await hasHabenCsvCosts(query)) throw new HabenCostPlanConflict(csvConflict);
  if (!feed.costs.length) throw new HabenCostPlanConflict('Im Zeitraum liegen keine gebuchten Haben-Ist-Kosten vor.');
  if (feed.costs.some(row=>!z.int32().safeParse(row.amount).success)) {
    throw new HabenCostPlanConflict('Mindestens ein Haben-Betrag liegt außerhalb des speicherbaren Desk-Cent-Bereichs.');
  }
  const existing = await first(query,`
    SELECT cost_id FROM haben_cost_entries WHERE origin=$1 AND dimension<>$2 LIMIT 1
  `,[feed.origin,feed.dimension]);
  if (existing) throw new HabenCostPlanConflict('Die Kostenstellendimension dieses Haben-Bestands wurde geändert.');
  const suggestions = projects ?? await suggestHabenCostProjects(query,feed.costs,feed.dimension,lock);
  const known = await knownHabenCosts(query,feed);
  return { known, planned:planHabenCosts(feed,suggestions,known) };
}

function revisionFor(sessionId: string, range: HabenCostPreviewInput, feed: HabenCostFeed, planned: PlannedHabenCost[]) {
  const secret = process.env.DESK_AUTH_SECRET;
  if (!secret || secret.length < 32) throw new DeskError(503,'Die Desk-Anmeldung ist nicht eingerichtet.');
  const snapshot = ['desk:haben-actual-cost:preview:v1',sessionId,range.from,range.to,feed.origin,feed.dimension,planned];
  return createHmac('sha256',secret).update(JSON.stringify(snapshot)).digest('hex');
}

export async function previewHabenCostFeed(query: Query, range: HabenCostPreviewInput, sessionId: string, feed: HabenCostFeed): Promise<HabenCostPreview> {
  const projects = await suggestHabenCostProjects(query,feed.costs,feed.dimension);
  const identity = { origin:feed.origin, dimension:feed.dimension };
  try {
    const { planned } = await resolveImport(query,feed,false,projects);
    return {...identity,rows:planned,blockedReason:null,revision:revisionFor(sessionId,range,feed,planned)};
  } catch (error) {
    if (!(error instanceof HabenCostPlanConflict)) throw error;
    return {
      ...identity, blockedReason:error.message, revision:null,
      rows:feed.costs.map(row=>({...row,suggestedProjectId:projects.get(row.costCenters[feed.dimension] ?? '') ?? null})),
    };
  }
}

export async function previewHabenCosts(range: HabenCostPreviewInput, accountId: string, sessionId: string, signal: AbortSignal) {
  const feed = await fetchHabenCosts(range,signal);
  return withAccountAccess('shared',async query=>{
    await requireCurrentAdminSession(query,accountId,sessionId);
    return previewHabenCostFeed(query,range,sessionId,feed);
  });
}

async function insertHabenCosts(query: Query, feed: HabenCostFeed, additions: PlannedHabenCost[]) {
  if (!additions.length) return;
  const entries = additions.map(({ suggestedProjectId, ...bookedLine }) => ({
    project_id: suggestedProjectId,
    reference: feed.origin + '#' + bookedLine.id.toLowerCase(),
    cost_center: bookedLine.costCenters[feed.dimension] ?? '',
    name: (bookedLine.reversesEntryId ? 'Haben-Gegenbuchung ' : 'Haben-Aufwand ') + bookedLine.bookingDate,
    cents: bookedLine.amount,
    booked_line: bookedLine,
  }));
  const inserted = await first<{count:number}>(query,`
    WITH proposed AS (
      SELECT * FROM jsonb_to_recordset($1::text::jsonb) AS entry(
        project_id uuid, reference text, cost_center text, name text, cents integer, booked_line jsonb
      )
    ), new_costs AS (
      INSERT INTO costs(project_id,source,reference,cost_center,name,cents)
      SELECT project_id,$2,reference,cost_center,name,cents FROM proposed
      ON CONFLICT(source,reference) DO NOTHING RETURNING id,reference
    ), new_entries AS (
      INSERT INTO haben_cost_entries(cost_id,origin,line_id,entry_id,reverses_entry_id,dimension,booked_line)
      SELECT new_costs.id,$3,(booked_line->>'id')::uuid,(booked_line->>'entryId')::uuid,
        (booked_line->>'reversesEntryId')::uuid,$4,booked_line
      FROM new_costs JOIN proposed USING(reference) RETURNING cost_id
    )
    SELECT count(*)::integer AS count FROM new_entries
  `,[JSON.stringify(entries),habenApiCostSource,feed.origin,feed.dimension]);
  if (inserted?.count !== additions.length) {
    throw new HabenCostPlanConflict('Die Haben-API-Referenz wird bereits von einem anderen Kosteneintrag verwendet.');
  }
}

export async function confirmLockedHabenCostFeed(transaction: Query, input: HabenCostConfirmInput, accountId: string, sessionId: string, feed: HabenCostFeed) {
  await requireCurrentAdminSession(transaction,accountId,sessionId);
  const { known, planned } = await resolveImport(transaction,feed,true);
  const revision = revisionFor(sessionId,input,feed,planned);
  if (!timingSafeEqual(Buffer.from(input.revision,'hex'),Buffer.from(revision,'hex'))) {
    throw new HabenCostPlanConflict('Die Haben-Vorschau ist nicht mehr aktuell. Prüfe den Zeitraum erneut.');
  }
  const stored = new Set(known.map(row=>row.booked_line.id.toLowerCase()));
  const additions = planned.filter(row=>!stored.has(row.id.toLowerCase()));
  await insertHabenCosts(transaction,feed,additions);
  return { imported:additions.length };
}

export async function confirmHabenCosts(input: HabenCostConfirmInput, accountId: string, sessionId: string, signal: AbortSignal) {
  const feed = await fetchHabenCosts({from:input.from,to:input.to},signal);
  return withAccountAccess('shared',async transaction=>{
    await lockHabenCostImports(transaction);
    return confirmLockedHabenCostFeed(transaction,input,accountId,sessionId,feed);
  });
}
