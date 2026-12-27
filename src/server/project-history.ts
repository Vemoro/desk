import { z } from 'zod';
import { activityCategories, type ActivityCategory } from '../project-activity-categories';
import { id } from './contracts';
import { db, first, rows, type Query } from './db';
import { DeskError } from './errors';

const timelineCursorDescription='Optionale Fortsetzung im Projektverlauf. Mit start beginnen, dann Ereignisart und UUID der letzten Zeile als kind:UUID senden. offset muss 0 bleiben. Unbekannte oder projektfremde Anker ergeben HTTP 400.';
export const timelineCursor=z.union([
  z.literal('start'),
  z.templateLiteral([z.enum(['stage','reservation','reservation_period','movement']),':',id]),
]).optional().describe(timelineCursorDescription);
export const activityCursor=z.union([timelineCursor.unwrap(),z.templateLiteral([z.literal('calculation'),':',id])])
  .optional().describe(timelineCursorDescription+' Der Anker muss zur gewählten Kategorie gehören.');
export const activityCategory=z.enum(activityCategories).optional().describe(
  'Optionale Kategorie vor der Seiteneinteilung. stage enthält Statuswechsel, planning Buchungen und Zeitraumänderungen, warehouse Lagerbewegungen und calculation Kalkulationsänderungen.',
);

export function recordStage(query:Query, projectId:string, actorId:string | undefined,
  previous:string, status:string, source:'desk' | 'haben') {
  return query.unsafe(`
    INSERT INTO project_history(project_id,actor_id,kind,source,previous_status,status)
    VALUES ($1,$2,'stage',$3,$4,$5)
  `,[projectId,actorId ?? null,source,previous,status]);
}

export function recordReservation(query:Query, projectId:string, reservationId:string,
  actorId:string | undefined, status:'firm' | 'released') {
  return query.unsafe(`
    INSERT INTO project_history(project_id,reservation_id,actor_id,kind,source,status)
    VALUES ($1,$2,$3,'reservation','desk',$4)
  `,[projectId,reservationId,actorId ?? null,status]);
}

export function releaseProjectReservations(query:Query, projectId:string, actorId:string | undefined) {
  return query.unsafe(`
    WITH released AS (
      UPDATE reservations SET status='released'
      WHERE project_id=$1 AND status<>'released'
      RETURNING id,project_id
    )
    INSERT INTO project_history(project_id,reservation_id,actor_id,kind,source,status)
    SELECT project_id,id,$2,'reservation','project','released' FROM released
  `,[projectId,actorId ?? null]);
}

const historicalEvents = `
      SELECT h.id,h.created_at,h.actor_id,h.kind,h.source,h.status,h.previous_status,h.reservation_id,
        COALESCE(person.name,item.name) AS resource_name,item.inventory_number,warehouse.name AS location_name,
        r.quantity,NULL::text AS correction_reason
      FROM project_history h
      LEFT JOIN reservations r ON r.id=h.reservation_id AND r.project_id=h.project_id
      LEFT JOIN users person ON person.id=r.user_id
      LEFT JOIN items item ON item.id=r.item_id
      LEFT JOIN locations warehouse ON warehouse.id=r.location_id
      WHERE h.project_id=$1
      UNION ALL
      SELECT m.id,m.created_at,m.actor_id,'movement','desk',m.action,NULL,m.reservation_id,
        item.name,item.inventory_number,warehouse.name,m.quantity,m.correction_reason
      FROM movements m
      JOIN items item ON item.id=m.item_id
      JOIN locations warehouse ON warehouse.id=m.location_id
      WHERE m.project_id=$1`;

const periodChanges = `
    SELECT h.id,h.created_at,h.actor_id,'reservation_period','desk','rescheduled',NULL,h.reservation_id,
      COALESCE(person.name,item.name),item.inventory_number,warehouse.name,r.quantity,NULL,
      jsonb_build_object(
        'previous_starts_at',to_char(h.previous_starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'previous_ends_at',to_char(h.previous_ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'starts_at',to_char(h.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
        'ends_at',to_char(h.ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"'))
    FROM reservation_period_history h
    LEFT JOIN reservations r ON r.id=h.reservation_id AND r.project_id=h.project_id
    LEFT JOIN users person ON person.id=r.user_id
    LEFT JOIN items item ON item.id=r.item_id
    LEFT JOIN locations warehouse ON warehouse.id=r.location_id
    WHERE h.project_id=$1`;

const timelineEvents=`SELECT historical.*,NULL::jsonb AS period_change FROM (${historicalEvents}) historical UNION ALL ${periodChanges}`;
const activityEvents=`
    SELECT timeline.*,NULL::jsonb AS calculation_change FROM (${timelineEvents}) timeline
    UNION ALL
    SELECT h.id,h.created_at,h.actor_id,'calculation','desk',h.action,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,
      jsonb_build_object('line_id',h.line_id,'before',h.previous_state,'after',h.current_state)
    FROM calculation_line_history h
    WHERE h.project_id=$1`;

const eventTables:Record<string,string>={
  movement:'movements',reservation_period:'reservation_period_history',calculation:'calculation_line_history',
};
const categoryKinds:Record<ActivityCategory,readonly string[]>={
  stage:['stage'],planning:['reservation','reservation_period'],warehouse:['movement'],calculation:['calculation'],
};

async function timelineAnchor(projectId:string,cursor:string) {
  const [kind,eventId]=cursor.split(':');
  const table=eventTables[kind] ?? 'project_history';
  const inHistory=table==='project_history';
  // PostgreSQL muss den Anker mit Mikrosekunden vergleichen. JavaScript-Date rundet auf Millisekunden.
  const anchor=await first<{created_at:string}>(db,`
    SELECT created_at::text FROM ${table}
    WHERE project_id=$1 AND id=$2 ${inHistory ? 'AND kind=$3' : ''}
  `,inHistory ? [projectId,eventId,kind] : [projectId,eventId]);
  if(!anchor) throw new DeskError(400,'Das Ereignis für die Fortsetzung wurde in diesem Projekt nicht gefunden.');
  return [anchor.created_at,kind,eventId];
}

export function listProjectHistory(projectId:string,limit:number,offset:number,includePeriods=false,cursor?:string) {
  return listEvents(projectId,limit,offset,includePeriods?timelineEvents:historicalEvents,cursor);
}

export function listProjectActivity(projectId:string,limit:number,offset:number,cursor?:string,category?:ActivityCategory) {
  const kinds=category && categoryKinds[category];
  if(kinds && cursor && cursor!=='start' && !kinds.includes(cursor.split(':')[0])) {
    throw new DeskError(400,'Das Ereignis für die Fortsetzung gehört nicht zur ausgewählten Kategorie.');
  }
  return listEvents(projectId,limit,offset,activityEvents,cursor,kinds);
}

async function listEvents(projectId:string,limit:number,offset:number,events:string,cursor?:string,kinds?:readonly string[]) {
  const anchor=cursor===undefined || cursor==='start' ? undefined : await timelineAnchor(projectId,cursor);
  return rows(db,`
    SELECT e.*, u.name AS actor_name
    FROM (${events}) e
    LEFT JOIN users u ON u.id=e.actor_id
    WHERE ($3::text[] IS NULL OR e.kind=ANY($3::text[]))
    ${anchor ? 'AND (e.created_at<$4::timestamptz OR (e.created_at=$4::timestamptz AND (e.kind,e.id)>($5::text,$6::uuid)))' : ''}
    ORDER BY e.created_at DESC,e.kind,e.id LIMIT $2 ${anchor ? '' : 'OFFSET $4'}
  `,[projectId,limit,kinds ?? null,...(anchor ?? [offset])]);
}
