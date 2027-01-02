import { z } from 'zod';
import { withAccountAccess } from './accounts';
import { first, type Query } from './db';
import { DeskError } from './errors';
import { habenCostDayLimit, type HabenCostDayInput, type HabenCostDayResponse, type HabenCostDayStatus, type StartExpectation } from './haben-cost-day-contract';
import { confirmLockedHabenCostFeed, previewHabenCostFeed, requireCurrentAdminSession } from './haben-cost-import';
import { lockHabenCostImports } from './haben-cost-mode';
import { habenCostLine, habenCostPageSize, habenCostPreviewRow } from './haben-cost-preview-contract';
import { fetchHabenCostDayPage, habenCostSource } from './haben-cost-preview';

type Day = Omit<HabenCostDayResponse,'rows'|'count'|'blockedReason'|'day'> & {
  day_text:string; cursor:string|null; lines:unknown; revision:string|null; blocked_reason:string|null;
};
type AdminSession = { accountId:string; sessionId:string };

function staleDay() {
  return new DeskError(409,'Die Tagesvorschau wurde geändert oder ist abgelaufen. Lade sie erneut.','haben_day_stale');
}

function withDayAccess<T>({accountId,sessionId}:AdminSession, action:(query:Query)=>Promise<T>) {
  return withAccountAccess('shared',async query=>{
    await requireCurrentAdminSession(query,accountId,sessionId);
    return action(query);
  });
}

async function readDay(query:Query, sessionId:string, id:string, lock = false) {
  const day = await first<Day>(query,`
    SELECT *,to_char(day,'YYYY-MM-DD') AS day_text FROM haben_cost_day_previews
    WHERE session_id=$1 AND id=$2 AND expires_at>clock_timestamp() ${lock ? 'FOR UPDATE' : ''}
  `,[sessionId,id]);
  if (!day) throw staleDay();
  return day;
}

function summary(day:Day, count:number, rows:HabenCostDayResponse['rows'] = []):HabenCostDayResponse {
  return {
    id:day.id,day:day.day_text,origin:day.origin,dimension:day.dimension,phase:day.phase,
    count,rows,blockedReason:day.blocked_reason,imported:day.imported,
  };
}

function daySummary(day:Day, offset = 0) {
  if (day.phase === 'done') return summary(day,day.imported ?? 0);
  if (day.phase !== 'ready') return summary(day,z.array(habenCostLine).parse(day.lines).length);
  const lines = z.array(habenCostPreviewRow).parse(day.lines);
  return summary(day,lines.length,lines.slice(offset,offset+habenCostPageSize));
}

export function readHabenCostDayStatus(session:AdminSession):Promise<HabenCostDayStatus> {
  return withDayAccess(session,async query=>{
    const operation = await first<NonNullable<HabenCostDayStatus['operation']>>(query,`
      SELECT id,to_char(day,'YYYY-MM-DD') AS day,phase,imported FROM haben_cost_day_previews
      WHERE session_id=$1 AND phase IN ('verify','done') AND expires_at>clock_timestamp()
    `,[session.sessionId]);
    return {operation:operation ?? null};
  });
}

async function startDay(session:AdminSession, day:string, expected:StartExpectation|undefined) {
  const {origin,dimension} = habenCostSource();
  const id = crypto.randomUUID();
  return withDayAccess(session,async query=>{
    await query.unsafe('DELETE FROM haben_cost_day_previews WHERE expires_at<=clock_timestamp()');
    const started = await first(query,`
      INSERT INTO haben_cost_day_previews(session_id,id,day,origin,dimension,phase,expires_at)
      VALUES($1,$2,$3,$4,$5,'prepare',clock_timestamp()+interval '15 minutes')
      ON CONFLICT(session_id) DO UPDATE SET id=excluded.id,day=excluded.day,origin=excluded.origin,
        dimension=excluded.dimension,phase=excluded.phase,expires_at=excluded.expires_at,
        cursor=NULL,lines='[]',revision=NULL,blocked_reason=NULL,imported=NULL
      WHERE NOT $6::boolean OR haben_cost_day_previews.phase NOT IN ('verify','done')
        OR haben_cost_day_previews.expires_at<=clock_timestamp()
        OR (haben_cost_day_previews.id=$7::uuid AND haben_cost_day_previews.phase=$8)
      RETURNING id
    `,[session.sessionId,id,day,origin,dimension,expected!==undefined,expected?.id ?? null,expected?.phase ?? null]);
    if (!started) throw new DeskError(409,'Der Tagesimport hat sich inzwischen geändert. Prüfe den aktuellen Stand.','haben_day_state_changed');
    return daySummary(await readDay(query,session.sessionId,id));
  });
}

async function confirmDay(session:AdminSession, id:string) {
  return withDayAccess(session,async query=>{
    const day = await readDay(query,session.sessionId,id,true);
    if (day.phase === 'verify' || day.phase === 'done') return daySummary(day);
    if (day.phase !== 'ready' || !day.revision) throw staleDay();
    await query.unsafe(`UPDATE haben_cost_day_previews SET phase='verify',cursor=NULL,lines='[]' WHERE id=$1`,[id]);
    return summary({...day,phase:'verify'},0);
  });
}

async function advanceDay(session:AdminSession, id:string, signal:AbortSignal) {
  const before = await withDayAccess(session,query=>readDay(query,session.sessionId,id));
  if (before.phase === 'ready' || before.phase === 'done') return daySummary(before);
  const source = habenCostSource();
  if (source.origin !== before.origin || source.dimension !== before.dimension) {
    throw new DeskError(409,'Die Haben-Verbindung wurde seit der Vorschau geändert.','haben_day_source_changed');
  }
  const page = await fetchHabenCostDayPage(source,before.day_text,before.cursor,signal);
  signal.throwIfAborted();
  return withDayAccess(session,async query=>{
    if (before.phase === 'verify' && page.nextCursor === null) await lockHabenCostImports(query);
    signal.throwIfAborted();
    const current = await readDay(query,session.sessionId,id,true);
    if (current.phase !== before.phase || current.cursor !== before.cursor) return daySummary(current);
    const costs = [...z.array(habenCostLine).parse(current.lines),...page.data];
    if (costs.length > habenCostDayLimit || (costs.length === habenCostDayLimit && page.nextCursor !== null)) {
      throw new DeskError(400,'Der Buchungstag überschreitet das Limit von 1.500 Ist-Kosten-Zeilen. Es wurden keine Kosten übernommen.');
    }
    if (page.nextCursor !== null) {
      await query.unsafe('UPDATE haben_cost_day_previews SET cursor=$2,lines=$3::text::jsonb WHERE id=$1',
        [id,page.nextCursor,JSON.stringify(costs)]);
      return summary(current,costs.length);
    }
    return finishDay(query,session,current,costs,signal);
  });
}

async function finishDay(query:Query, session:AdminSession, day:Day, costs:z.infer<typeof habenCostLine>[], signal:AbortSignal) {
  const range = {from:day.day_text,to:day.day_text};
  const feed = {origin:day.origin,dimension:day.dimension,costs};
  if (day.phase === 'prepare') {
    const preview = await previewHabenCostFeed(query,range,session.sessionId,feed);
    await query.unsafe(`
      UPDATE haben_cost_day_previews SET phase='ready',cursor=NULL,lines=$2::text::jsonb,
        revision=$3,blocked_reason=$4 WHERE id=$1
    `,[day.id,JSON.stringify(preview.rows),preview.revision,preview.blockedReason]);
    return summary({...day,phase:'ready',blocked_reason:preview.blockedReason},costs.length,preview.rows.slice(0,habenCostPageSize));
  }
  if (!day.revision) throw staleDay();
  const {imported} = await confirmLockedHabenCostFeed(query,{...range,revision:day.revision},session.accountId,session.sessionId,feed);
  signal.throwIfAborted();
  const completed = await first(query,`
    UPDATE haben_cost_day_previews SET phase='done',cursor=NULL,lines='[]',revision=NULL,imported=$2 WHERE id=$1
      AND expires_at>clock_timestamp() RETURNING id
  `,[day.id,imported]);
  if (!completed) throw staleDay();
  return summary({...day,phase:'done',imported},imported);
}

export async function handleHabenCostDay(input:HabenCostDayInput, session:AdminSession, signal:AbortSignal) {
  switch (input.action) {
    case 'start': return startDay(session,input.day,input.expected);
    case 'advance': return advanceDay(session,input.id,signal);
    case 'confirm': return confirmDay(session,input.id);
    case 'preview': return withDayAccess(session,async query=>{
      const day = await readDay(query,session.sessionId,input.id);
      return daySummary(day,input.offset);
    });
  }
}
