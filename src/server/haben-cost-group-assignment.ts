import { first, rows, type Query } from './db';
import { DeskError } from './errors';
import { lockHabenCostImports } from './haben-cost-mode';
import { HabenCostPlanConflict, habenCostPairKey, resolveReversalGroup } from './haben-cost-plan';
import { habenCostLine } from './haben-cost-preview-contract';
import type { HabenCostAssignmentGroup, HabenCostGroupAssignment } from './haben-cost-group-contract';

type StoredCost = {
  id:string;
  entry_id:string;
  reverses_entry_id:string|null;
  project_id:string|null;
  auto_assignment_blocked:boolean;
  booked_line:unknown;
};

const notFound = 'Zu dieser Zeile ist keine gemeinsame Haben-Zuordnung verfügbar.';

function conflict(message:string) {
  return new DeskError(409,message,'haben_cost_group_assignment_conflict');
}

async function linkedCosts(query:Query, costId:string) {
  return rows<StoredCost>(query,`
    WITH picked AS (
      SELECT origin,coalesce(reverses_entry_id,entry_id) AS root
      FROM haben_cost_entries WHERE cost_id=$1
    ), entries AS (
      SELECT DISTINCT h.entry_id
      FROM haben_cost_entries h JOIN picked p ON h.origin=p.origin
      WHERE h.entry_id=p.root OR h.reverses_entry_id=p.root
    )
    SELECT c.id,c.project_id,c.auto_assignment_blocked,h.entry_id,h.reverses_entry_id,h.booked_line
    FROM picked p JOIN haben_cost_entries h ON h.origin=p.origin
    JOIN costs c ON c.id=h.cost_id
    WHERE h.entry_id IN (SELECT entry_id FROM entries) OR h.reverses_entry_id IN (SELECT entry_id FROM entries)
    ORDER BY c.id
  `,[costId]);
}

function originalAndReversal(stored:StoredCost[], picked:StoredCost) {
  const root = picked.reverses_entry_id ?? picked.entry_id;
  const originals = stored.filter(row=>row.entry_id===root);
  const reversals = stored.filter(row=>row.reverses_entry_id===root && row.entry_id!==root);
  const reversalEntries = new Set(reversals.map(row=>row.entry_id));
  if (originals.some(row=>row.reverses_entry_id) || originals.length+reversals.length!==stored.length
    || originals.length===0 || reversalEntries.size!==1) {
    throw conflict('Die Buchungsbezüge sind unvollständig, mehrdeutig oder verkettet. Die Zuordnung kann nicht gemeinsam geändert werden.');
  }
  return { originals, reversals };
}

function storedBooking(row:StoredCost) {
  const booking = habenCostLine.parse(row.booked_line);
  if (booking.entryId.toLowerCase()!==row.entry_id || (booking.reversesEntryId?.toLowerCase() ?? null)!==row.reverses_entry_id) {
    throw conflict('Die gespeicherten Buchungsbezüge stimmen nicht überein.');
  }
  return booking;
}

function verifyCompleteReversal(originals:StoredCost[], reversals:StoredCost[]) {
  const withAssignment = (row:StoredCost)=>({...storedBooking(row),suggestedProjectId:row.project_id});
  const originalBookings = originals.map(withAssignment);
  const reversalBookings = reversals.map(withAssignment);
  try {
    const matches = resolveReversalGroup(reversalBookings,originalBookings);
    if (reversalBookings.some(row=>matches.get(row.id.toLowerCase())!==row.suggestedProjectId)) {
      throw conflict('Die Aufwands- und Gegenzeilen sind unterschiedlich zugeordnet.');
    }
  } catch (problem) {
    if (problem instanceof HabenCostPlanConflict) throw conflict(problem.message);
    throw problem;
  }
}

export async function readHabenCostAssignmentGroup(query:Query, costId:string):Promise<HabenCostAssignmentGroup> {
  const stored = await linkedCosts(query,costId);
  const picked = stored.find(row=>row.id===costId.toLowerCase());
  if (!picked || (stored.every(row=>!row.reverses_entry_id))) throw new DeskError(404,notFound);
  const { originals, reversals } = originalAndReversal(stored,picked);
  verifyCompleteReversal(originals,reversals);
  const key = habenCostPairKey(storedBooking(picked));
  const select = (items:StoredCost[])=>items.map(row=>({row,booking:storedBooking(row)}))
    .filter(({booking})=>habenCostPairKey(booking)===key);
  const originalLines = select(originals);
  const reversalLines = select(reversals);
  const lines = [...originalLines,...reversalLines];
  return {lines:lines.map(({row,booking})=>({
    id:row.id,project_id:row.project_id,auto_assignment_blocked:row.auto_assignment_blocked,booking,
  }))};
}

export async function assignHabenCostGroup(query:Query, costId:string, input:HabenCostGroupAssignment) {
  await lockHabenCostImports(query);
  const { lines } = await readHabenCostAssignmentGroup(query,costId);
  const expected = new Map(input.expected.map(row=>[row.id.toLowerCase(),row]));
  if (lines.length!==input.expected.length || expected.size!==lines.length || lines.some(row=>{
    const before = expected.get(row.id);
    return before?.project_id?.toLowerCase()!==row.project_id?.toLowerCase()
      || before?.auto_assignment_blocked!==row.auto_assignment_blocked;
  })) {
    throw conflict('Die Buchungsgruppe oder ihre Projektzuordnung wurde geändert. Lade die Gruppe erneut.');
  }
  const projectId = input.project_id?.toLowerCase() ?? null;
  if (projectId && !await first(query,'SELECT id FROM projects WHERE id=$1 FOR SHARE',[projectId])) {
    throw conflict('Das gewählte Projekt ist nicht mehr verfügbar.');
  }
  const auto_assignment_blocked = projectId===null;
  if (lines.every(row=>row.project_id===projectId && row.auto_assignment_blocked===auto_assignment_blocked)) {
    throw conflict('Die Buchungszeilen haben bereits diese Zuordnung.');
  }
  await query.unsafe('UPDATE costs SET project_id=$2,auto_assignment_blocked=$3 WHERE id=ANY($1::uuid[])',[
    lines.map(row=>row.id),projectId,auto_assignment_blocked,
  ]);
  return {lines:lines.map(row=>({...row,project_id:projectId,auto_assignment_blocked}))};
}
