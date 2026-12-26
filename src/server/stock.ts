import type { z } from 'zod';
import { db, first, rows, type Query } from './db';
import { DeskError, required } from './errors';
import { requireAvailableAssignee } from './accounts';
import { getProject, lockPlanning } from './core';
import { recordReservation } from './project-history';
import { ReservationBatchConflict, type reservationBatchInput } from './reservation-batch-contract';
import type { movementInput, movementCorrection, reservationInput, reservationPeriodInput } from './contracts';

type Reservation = {
  id: string; project_id: string; user_id: string | null; item_id: string | null; location_id: string | null;
  quantity: number; starts_at: Date; ends_at: Date; status: 'tentative' | 'firm' | 'released';
};
type Item = { id: string; kind: 'equipment' | 'consumable'; inventory_number: string | null };
type Movement = {
  id: string; item_id: string; location_id: string; project_id: string | null; reservation_id: string | null;
  actor_id: string; action: string; quantity: number; created_at: Date | string; delivery_reference: string | null;
};
type Stock = { item_id: string; location_id: string; physical: number; reserved: number; free: number };
type WriteRequest = { actorId:string; key:string };
const item = async (query: Query, id: string) =>
  required(await first<Item>(query, 'SELECT id,kind,inventory_number FROM items WHERE id=$1', [id]), 'Artikel fehlt.');
const reservationColumns='id,project_id,user_id,item_id,location_id,quantity,starts_at,ends_at,status';
const reservation = async (query: Query, id: string) =>
  required(await first<Reservation>(query, `SELECT ${reservationColumns} FROM reservations WHERE id=$1`, [id]), 'Reservierung fehlt.');

const physicalDelta = "CASE WHEN action IN ('receive','return','correct_consume') THEN quantity ELSE -quantity END";
const physicalCount = `COALESCE(sum(${physicalDelta}),0)`;
const consumedDelta = "CASE WHEN action='consume' THEN quantity WHEN action='correct_consume' THEN -quantity ELSE 0 END";
const movementTotals = `COALESCE(sum(quantity) FILTER (WHERE action='issue'),0) AS issued,
                        COALESCE(sum(quantity) FILTER (WHERE action='return'),0) AS returned,
                        COALESCE(sum(${consumedDelta}),0) AS consumed`;
const activeHolds = `
  SELECT r.id,r.item_id,r.location_id,r.starts_at,r.ends_at,
    greatest(0, r.quantity - COALESCE((SELECT sum(CASE
        WHEN m.action='issue' THEN m.quantity ELSE ${consumedDelta} END)
      FROM movements m WHERE m.reservation_id=r.id),0))::integer AS hold
  FROM reservations r WHERE r.status='firm'
`;

async function physical(query: Query, itemId: string, locationId: string) {
  const stock = await first<{ count: number }>(query, `SELECT ${physicalCount}::integer AS count
    FROM movements WHERE item_id=$1 AND location_id=$2`, [itemId, locationId]);
  return stock?.count ?? 0;
}

async function reservedCapacity(query: Query, material: Item, locationId: string, reservationId: string | null = null) {
  // PostgreSQL timestamps preserve the full precision of the half-open time windows.
  const count = await first<{count:number}>(query,`
    WITH holds AS (${activeHolds}), reference AS (
      SELECT starts_at,ends_at FROM reservations WHERE id=$3
    ), relevant AS (
      SELECT greatest(h.starts_at,r.starts_at) AS starts_at,least(h.ends_at,r.ends_at) AS ends_at,h.hold
      FROM holds h LEFT JOIN reference r ON true
      WHERE h.item_id=$1 AND h.location_id=$2 AND h.id IS DISTINCT FROM $3
        AND ($4::boolean OR (h.ends_at>COALESCE(r.starts_at,statement_timestamp())
          AND (r.ends_at IS NULL OR h.starts_at<r.ends_at)))
    ), changes AS (
      SELECT starts_at AS instant,hold AS delta FROM relevant
      UNION ALL SELECT ends_at,-hold FROM relevant
    ), capacity AS (
      SELECT sum(sum(delta)) OVER (ORDER BY instant) AS used FROM changes GROUP BY instant
    )
    SELECT COALESCE(CASE WHEN $4 THEN (SELECT sum(hold) FROM relevant)
      ELSE (SELECT max(used) FROM capacity) END,0)::integer AS count`,
    [material.id,locationId,reservationId,material.kind==='consumable']);
  return count?.count ?? 0;
}

async function reserveCapacity(query: Query, request: Reservation) {
  if (request.user_id) {
    await requireAvailableAssignee(query,request.user_id);
    const conflict = await first(query, `SELECT other.id FROM reservations other
      JOIN reservations requested ON requested.id=$2
      WHERE other.user_id=$1 AND other.status='firm' AND other.id<>requested.id
        AND other.starts_at<requested.ends_at AND other.ends_at>requested.starts_at LIMIT 1`,
    [request.user_id,request.id]);
    if (conflict) throw new DeskError(409, 'Die Person ist in diesem Zeitraum bereits fest eingeplant.');
    return;
  }
  const material = await item(query, request.item_id!);
  const count = await physical(query, material.id, request.location_id!);
  const reserved = await reservedCapacity(query,material,request.location_id!,request.id);
  if (count - reserved < request.quantity) {
    throw new DeskError(409, 'Für diese Reservierung reicht der freie Bestand nicht.');
  }
}

export async function createReservation(input: z.infer<typeof reservationInput>, request?:WriteRequest) {
  const normalized={...input,project_id:input.project_id.toLowerCase(),user_id:input.user_id?.toLowerCase(),
    item_id:input.item_id?.toLowerCase(),location_id:input.location_id?.toLowerCase()};
  return planningWrite('reservations',request,async transaction=>{
    const period=required(await first<{starts_at:string;ends_at:string}>(transaction,
      `SELECT extract(epoch FROM $1::timestamptz)::text AS starts_at,
              extract(epoch FROM $2::timestamptz)::text AS ends_at`,[input.starts_at,input.ends_at]));
    return {...normalized,...period};
  },async transaction=>{
    const project = await getProject(input.project_id, transaction);
    if (['complete','cancelled'].includes(project.stage)) throw new DeskError(409, 'Das Projekt ist abgeschlossen.');
    if (input.user_id) await requireAvailableAssignee(transaction,input.user_id);
    if (input.item_id) {
      const material = await item(transaction, input.item_id);
      if (material.inventory_number && input.quantity !== 1) throw new DeskError(400, 'Ein Einzelgerät hat die Menge 1.');
    }
    return first<Reservation>(transaction, `INSERT INTO reservations(project_id,user_id,item_id,location_id,quantity,starts_at,ends_at)
      VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING ${reservationColumns}`,
      [input.project_id,input.user_id ?? null,input.item_id ?? null,input.location_id ?? null,input.quantity,input.starts_at,input.ends_at]);
  });
}

export async function setReservation(id: string, status: 'firm' | 'released', actorId?: string) {
  return db.begin(async (transaction) => {
    await lockPlanning(transaction);
    const current = await reservation(transaction, id);
    if (current.status === status) return current;
    if (current.status === 'released') throw new DeskError(409, 'Eine freigegebene Reservierung neu anlegen.');
    if (status === 'firm') {
      const project = await getProject(current.project_id, transaction);
      if (!['confirmed','running'].includes(project.stage)) throw new DeskError(409, 'Zuerst den Auftrag bestätigen.');
      await reserveCapacity(transaction, current);
    }
    return updateReservationStatus(transaction,current,status,actorId);
  });
}

async function updateReservationStatus(query:Query,current:Reservation,status:'firm'|'released',actorId?:string) {
  const updated=await first(query,`UPDATE reservations SET status=$2 WHERE id=$1 RETURNING ${reservationColumns}`,[current.id,status]);
  await recordReservation(query,current.project_id,current.id,actorId,status);
  return updated;
}

export function confirmReservationBatch(transaction:Query,projectId:string,input:z.infer<typeof reservationBatchInput>,actorId:string,key?:string) {
  const project_id=projectId.toLowerCase();
  const reservations=input.reservations.map(entry=>({id:entry.id.toLowerCase(),revision:entry.revision.toLowerCase()}))
    .sort((left,right)=>left.id.localeCompare(right.id,'en'));
  return planningWrite('reservation-batch',key ? {actorId,key} : undefined,{project_id,reservations},async query=>{
    const project=await getProject(project_id,query);
    if(!['confirmed','running'].includes(project.stage)) throw new DeskError(409,'Für die Festbuchung muss der Auftrag bestätigt oder in Durchführung sein.','reservation_batch_project_status');
    const candidates=await rows<Reservation & {period_revision:string}>(query,
      `SELECT ${reservationColumns},period_revision FROM reservations WHERE project_id=$1 AND id=ANY($2::uuid[])`,
      [project_id,reservations.map(entry=>entry.id)]);
    const byId=new Map(candidates.map(entry=>[entry.id,entry]));
    const confirmed:string[]=[];
    const already_firm:string[]=[];
    for(const entry of reservations) {
      const current=byId.get(entry.id);
      if(!current) throw new ReservationBatchConflict(entry.id,'unavailable','Die ausgewählte Reservierung ist in diesem Projekt nicht verfügbar.');
      if(current.period_revision!==entry.revision) throw new ReservationBatchConflict(entry.id,'changed_period','Der Zeitraum der ausgewählten Reservierung wurde geändert.');
      if(current.status==='released') throw new ReservationBatchConflict(entry.id,'released','Die ausgewählte Reservierung wurde freigegeben.');
      if(current.status==='firm') {
        already_firm.push(entry.id);
        continue;
      }
      try { await reserveCapacity(query,current); }
      catch(error) {
        if(error instanceof DeskError && error.status===409) throw new ReservationBatchConflict(entry.id,'capacity',error.message);
        throw error;
      }
      await updateReservationStatus(query,current,'firm',actorId);
      confirmed.push(entry.id);
    }
    return {confirmed,already_firm};
  },transaction);
}

type Period = z.infer<typeof reservationPeriodInput>;
const periodColumns = `id,period_revision AS revision,
  to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS starts_at,
  to_char(ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ends_at`;

const periodBounds = `starts_at >= TIMESTAMPTZ '0001-01-01 00:00:00+00'
  AND ends_at < TIMESTAMPTZ '10000-01-01 00:00:00+00'`;
const periodRangeMessage = 'Der Zeitraum muss in UTC zwischen den Jahren 0001 und 9999 liegen.';

export async function readReservationPeriod(id: string, query: Query = db) {
  const {supported,...period} = required(await first<Period & {id:string;supported:boolean}>(query,
    `SELECT ${periodColumns},(${periodBounds}) AS supported FROM reservations WHERE id=$1`, [id]), 'Reservierung fehlt.');
  if (!supported) throw new DeskError(409,periodRangeMessage);
  return period;
}

async function checkReschedule(query: Query, current: Reservation, input: Period) {
  const project = await getProject(current.project_id,query);
  if (current.status === 'released' || ['complete','cancelled'].includes(project.stage)) {
    throw new DeskError(409,'Diese Reservierung kann nicht mehr verschoben werden.');
  }
  if (current.user_id) await requireAvailableAssignee(query,current.user_id);
  const check = required(await first<{future:boolean;ordered:boolean;bounded:boolean;unchanged:boolean;moved:boolean}>(query,`
    SELECT starts_at>statement_timestamp() AND $2::timestamptz>statement_timestamp() AS future,
      $3::timestamptz>$2::timestamptz AS ordered,
      ($2::timestamptz >= TIMESTAMPTZ '0001-01-01 00:00:00+00'
        AND $3::timestamptz < TIMESTAMPTZ '10000-01-01 00:00:00+00') AS bounded,
      starts_at=$2::timestamptz AND ends_at=$3::timestamptz AS unchanged,
      EXISTS(SELECT 1 FROM movements WHERE reservation_id=$1) AS moved
    FROM reservations WHERE id=$1`, [current.id,input.starts_at,input.ends_at]));
  if (!check.ordered) throw new DeskError(400,'Das Ende muss nach dem Beginn liegen.');
  if (!check.bounded) throw new DeskError(400,periodRangeMessage);
  if (!check.future) throw new DeskError(409,'Der bisherige und der neue Beginn müssen in der Zukunft liegen.');
  if (check.moved) throw new DeskError(409,'Für diese Reservierung gibt es bereits eine Lagerbewegung.');
  return check.unchanged;
}

export async function rescheduleReservation(id: string, input: Period, actorId: string) {
  return db.begin(async transaction => {
    await lockPlanning(transaction);
    const before = await readReservationPeriod(id,transaction);
    if (before.revision !== input.revision.toLowerCase()) {
      throw new DeskError(409,'Der Zeitraum wurde inzwischen geändert. Öffne die Reservierung erneut.');
    }
    const current = await reservation(transaction,id);
    if (await checkReschedule(transaction,current,input)) return before;
    await transaction.unsafe(`UPDATE reservations SET starts_at=$2,ends_at=$3,period_revision=gen_random_uuid()
      WHERE id=$1`, [id,input.starts_at,input.ends_at]);
    if (current.status === 'firm') await reserveCapacity(transaction,current);
    const after = await readReservationPeriod(id,transaction);
    await transaction.unsafe(`INSERT INTO reservation_period_history
      (project_id,reservation_id,actor_id,previous_starts_at,previous_ends_at,starts_at,ends_at)
      VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [current.project_id,id,actorId,before.starts_at,before.ends_at,after.starts_at,after.ends_at]);
    return after;
  });
}

async function planningWrite<T extends object>(operation:string, request:WriteRequest | undefined, input:object | ((query:Query)=>Promise<object>),
  write:(transaction:Query)=>Promise<T | undefined>,existingTransaction?:Query) {
  async function apply(transaction:Query) {
    await lockPlanning(transaction);
    if (!request) return write(transaction);
    const identity = [request.actorId,operation,request.key];
    const payload = typeof input==='function' ? await input(transaction) : input;
    const saved = await first<{ matches:boolean; response_data:T }>(transaction,
      `SELECT request_data=$4::jsonb AS matches,response_data FROM stock_write_requests
       WHERE actor_id=$1 AND operation=$2 AND request_key=$3`,[...identity,payload]);
    if (saved) {
      if (!saved.matches) throw new DeskError(409, 'Der Vorgangsschlüssel wurde bereits mit anderen Angaben verwendet.');
      return saved.response_data;
    }
    const response = required(await write(transaction));
    await transaction.unsafe(
      `INSERT INTO stock_write_requests(actor_id,operation,request_key,request_data,response_data)
       VALUES($1,$2,$3,$4::jsonb,$5::jsonb)`,[...identity,payload,response]);
    return response;
  }
  return existingTransaction ? apply(existingTransaction) : db.begin(apply);
}

export async function createMovement(input: z.infer<typeof movementInput>, actor: string, requestKey?:string) {
  const normalized = input.action==='receive' ? {...input,item_id:input.item_id.toLowerCase(),
    location_id:input.location_id.toLowerCase(),project_id:input.project_id?.toLowerCase(),
    delivery_reference:input.delivery_reference || undefined} :
    {...input,reservation_id:input.reservation_id.toLowerCase()};
  return planningWrite('movements',requestKey ? {actorId:actor,key:requestKey} : undefined,normalized,async transaction=>{
    if (input.action === 'receive') {
      const material = await item(transaction, input.item_id);
      if (material.inventory_number) {
        const received = await first<{ count:number }>(transaction,`SELECT COALESCE(sum(CASE
          WHEN action='receive' THEN quantity ELSE -quantity END),0)::integer AS count
          FROM movements WHERE item_id=$1 AND action IN ('receive','correct_receive')`,[input.item_id]);
        if (input.quantity !== 1 || received?.count) throw new DeskError(409, 'Für dieses Einzelgerät besteht bereits ein wirksamer Wareneingang.');
      }
      return insertMovement(transaction, input.item_id, input.location_id, input.project_id ?? null, null, actor,
        input.action, input.quantity, input.delivery_reference || null);
    }
    const current = await reservation(transaction, input.reservation_id);
    if (!current.item_id || !current.location_id) throw new DeskError(400, 'Diese Reservierung betrifft kein Material.');
    const material = await item(transaction, current.item_id);
    const counts = await first<{ issued: number; returned: number; consumed: number }>(transaction, `
      SELECT issued::integer,returned::integer,consumed::integer
      FROM (SELECT ${movementTotals} FROM movements WHERE reservation_id=$1) totals`, [current.id]);
    const issued = (counts?.issued ?? 0) - (counts?.returned ?? 0);
    if (input.action === 'return') {
      if (input.quantity > issued) throw new DeskError(409, 'Die Rückgabe übersteigt die offene Ausgabe.');
    } else {
      if (current.status !== 'firm') throw new DeskError(409, 'Eine feste Reservierung ist erforderlich.');
      if ((input.action === 'consume') !== (material.kind === 'consumable')) throw new DeskError(400, 'Die Bewegung passt nicht zur Artikelart.');
      if ((counts?.issued ?? 0) + (counts?.consumed ?? 0) + input.quantity > current.quantity) throw new DeskError(409, 'Die Bewegung übersteigt die reservierte Menge.');
      if (await physical(transaction, current.item_id, current.location_id) < input.quantity) throw new DeskError(409, 'Der physische Bestand reicht nicht.');
      if (input.action === 'issue') {
        const now = Date.now();
        if (now < +current.starts_at || now >= +current.ends_at) throw new DeskError(409, 'Ausgabe nur im reservierten Zeitfenster. Das Projekt bei Bedarf neu einplanen.');
      }
    }
    return insertMovement(transaction,current.item_id,current.location_id,current.project_id,current.id,actor,input.action,input.quantity);
  });
}

export async function correctMovement(id: string, input: z.infer<typeof movementCorrection>, actor: string, requestKey?: string) {
  const normalized = { originalId:id.toLowerCase(), ...input };
  return planningWrite('movement-corrections',requestKey ? {actorId:actor,key:requestKey} : undefined,normalized,async transaction=>{
    const original = required(await first<Movement>(transaction,'SELECT * FROM movements WHERE id=$1',[id]),
      'Ursprüngliche Lagerbewegung fehlt.');
    if (original.action !== 'receive' && original.action !== 'consume') {
      throw new DeskError(409, 'Nur Wareneingang und Verbrauch können korrigiert werden.');
    }
    const prior = await first<{count:number}>(transaction,`SELECT COALESCE(sum(quantity),0)::integer AS count
      FROM movements WHERE corrects_movement_id=$1`,[original.id]);
    if (input.quantity > original.quantity - (prior?.count ?? 0)) {
      throw new DeskError(409, 'Die Menge übersteigt den noch korrigierbaren Teil der Buchung.');
    }
    if (original.action === 'receive') {
      const material = await item(transaction,original.item_id);
      const remaining = await physical(transaction,original.item_id,original.location_id) - input.quantity;
      if (remaining < 0) throw new DeskError(409, 'Der physische Bestand reicht für diese Korrektur nicht.');
      if (remaining < await reservedCapacity(transaction,material,original.location_id)) {
        throw new DeskError(409, 'Die Korrektur würde eine feste Reservierung ungedeckt lassen.');
      }
    }
    const action = original.action === 'receive' ? 'correct_receive' : 'correct_consume';
    return first<Movement>(transaction,`INSERT INTO movements
      (item_id,location_id,project_id,reservation_id,actor_id,action,quantity,corrects_movement_id,correction_reason)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [original.item_id,original.location_id,original.project_id,original.reservation_id,actor,action,input.quantity,original.id,input.reason]);
  });
}

function insertMovement(query: Query, material: string, location: string, project: string | null, booking: string | null,
  actor: string, action: string, quantity: number, deliveryReference: string | null = null) {
  return first<Movement>(query, `INSERT INTO movements(item_id,location_id,project_id,reservation_id,actor_id,action,quantity,delivery_reference)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [material,location,project,booking,actor,action,quantity,deliveryReference]);
}

export async function listStock() {
  return rows<Stock>(db, `WITH physical AS (
    SELECT item_id,location_id,sum(${physicalDelta})::integer AS physical
    FROM movements GROUP BY item_id,location_id
  ), holds AS (${activeHolds}), reserved AS (
    SELECT h.item_id,h.location_id,sum(h.hold)::integer AS reserved FROM holds h JOIN items i ON i.id=h.item_id
    WHERE i.kind='consumable' OR (h.starts_at<=now() AND h.ends_at>now()) GROUP BY h.item_id,h.location_id
  )
  SELECT p.item_id,p.location_id,p.physical,COALESCE(r.reserved,0) AS reserved,
         p.physical-COALESCE(r.reserved,0) AS free
    FROM physical p LEFT JOIN reserved r USING(item_id,location_id) JOIN items i ON i.id=p.item_id JOIN locations l ON l.id=p.location_id ORDER BY i.name,l.name,p.item_id,p.location_id`);
}

export function listReservations(limit:number,offset:number,cursor?:string) {
  const continuation=cursor!==undefined && cursor!=='start';
  const order=cursor===undefined?'r.starts_at,(r.user_id IS NULL),r.id':'r.id';
  const values=cursor===undefined?[limit,offset]:continuation?[limit,cursor]:[limit];
  return rows(db, `WITH page AS (
    SELECT ${reservationColumns},period_revision FROM reservations r
    ${continuation ? 'WHERE r.id>$2' : ''}
    ORDER BY ${order} LIMIT $1 ${cursor===undefined ? 'OFFSET $2' : ''}
  ), stock_keys AS (
    SELECT DISTINCT item_id,location_id FROM page WHERE status='firm' AND item_id IS NOT NULL
  ), stock AS (
    SELECT k.*,p.physical FROM stock_keys k CROSS JOIN LATERAL (
      SELECT ${physicalCount} AS physical FROM movements WHERE item_id=k.item_id AND location_id=k.location_id
    ) p
  )
  SELECT r.*, (m.issued-m.returned)::integer AS checked_out,
    CASE WHEN r.status='firm' AND r.item_id IS NOT NULL THEN
      greatest(0,least(COALESCE(p.physical,0),r.quantity-m.issued-m.consumed))::integer ELSE 0 END AS bookable_quantity,
    EXTRACT(MICROSECONDS FROM r.starts_at)::integer % 1000 AS starts_at_submillisecond,
    EXTRACT(MICROSECONDS FROM r.ends_at)::integer % 1000 AS ends_at_submillisecond,
    div(EXTRACT(EPOCH FROM (r.ends_at - r.starts_at)),60)::double precision AS duration_minutes
    FROM page r LEFT JOIN stock p USING(item_id,location_id) CROSS JOIN LATERAL (
      SELECT ${movementTotals} FROM movements WHERE reservation_id=r.id
    ) m ORDER BY ${order}`,values);
}

export function listPlanningReservations(from:string,to:string,limit:number,offset:number,cursor?:string) {
  const continuation=cursor!==undefined && cursor!=='start';
  const page=cursor===undefined
    ? {clause:'ORDER BY r.starts_at,r.id LIMIT $3 OFFSET $4',values:[from,to,limit,offset]}
    : {clause:'ORDER BY r.id LIMIT $3',values:continuation?[from,to,limit,cursor]:[from,to,limit]};
  return rows(db,`
    SELECT r.id,r.project_id,p.name AS project_name,
      COALESCE(r.user_id,r.item_id) AS resource_id, COALESCE(u.name,i.name) AS resource_name,
      CASE WHEN r.user_id IS NOT NULL THEN 'person' ELSE 'item' END AS resource_kind,
      i.inventory_number,r.location_id,l.name AS location_name,
      r.quantity,
      to_char(r.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS starts_at,
      to_char(r.ends_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS ends_at,r.status
    FROM reservations r
    JOIN projects p ON p.id=r.project_id
    LEFT JOIN users u ON u.id=r.user_id
    LEFT JOIN items i ON i.id=r.item_id
    LEFT JOIN locations l ON l.id=r.location_id
    WHERE r.status IN ('tentative','firm') AND r.starts_at<$2::timestamptz AND r.ends_at>$1::timestamptz
      ${continuation ? 'AND r.id>$4' : ''}
    ${page.clause}
  `,page.values);
}

export async function listMovements(limit: number, offset: number, cursor?:string) {
  const order='ORDER BY created_at DESC,id';
  if(cursor===undefined || cursor==='start') {
    return rows(db, `SELECT * FROM movements ${order} LIMIT $1 OFFSET $2`, [limit,offset]);
  }
  // Ein JavaScript-Date würde Mikrosekunden am Seitenende abschneiden.
  const anchor=await first<{created_at:string}>(db,'SELECT created_at::text FROM movements WHERE id=$1',[cursor]);
  if(!anchor) throw new DeskError(400,'Die Lagerbewegung für die Fortsetzung wurde nicht gefunden.');
  return rows(db, `SELECT * FROM movements
    WHERE created_at<$2::timestamptz OR (created_at=$2::timestamptz AND id>$3)
    ${order} LIMIT $1`, [limit,anchor.created_at,cursor]);
}
