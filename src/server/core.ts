import type { z } from 'zod';
import { missingStageReference } from '../project-references';
import { db, first, rows, type Query } from './db';
import { DeskError, required } from './errors';
import { requireAvailableAssignee } from './accounts';
import { schemas, type CheckedCostEntry, type CostAssignmentState, type CostEntry, type CostImportDocument, type CostImportKey, type projectCostInput, type stages, type TaskStatus } from './contracts';
import { appendKanbanPosition, lockKanban, setKanbanPosition } from './kanban-order';
import { recordStage, releaseProjectReservations } from './project-history';
import { writeCreationOnce,type CreateWriteRequest } from './create-write';
import { contactFieldNames, taskFieldNames, type ContactFieldValues, type TaskFieldValues } from './contracts';
import { protectGeneralCostImport, protectHabenCostAssignment } from './haben-cost-mode';

export type Collection = keyof typeof schemas;
export type CursorCollection = Extract<Collection,'contacts'|'projects'|'lines'|'items'|'locations'>;
type Stage = typeof stages[number];
export type Project = {
  id: string; name: string; stage: Stage; offer_ref: string; invoice_ref: string;
  haben_offer_id: string | null; haben_offer: unknown; cost_center: string; zammad_ticket_id: number | null;
};
const selected: Record<Collection|'costs', string> = {
  contacts: 'id,name,email,phone,notes,haben_id',
  projects: '*', tasks: '*', lines: '*', locations: '*', items: '*', costs: '*',
};

const costsWithHabenLinks = `costs.*, EXISTS (
    SELECT 1 FROM haben_cost_entries h WHERE h.cost_id=costs.id AND (
      h.reverses_entry_id IS NOT NULL OR EXISTS(
        SELECT 1 FROM haben_cost_entries r WHERE r.origin=h.origin AND r.reverses_entry_id=h.entry_id
      )
    )
  ) AS haben_linked`;

export async function getProject(id: string, query: Query = db) {
  return required(await first<Project>(query, 'SELECT * FROM projects WHERE id=$1', [id]), 'Projekt nicht gefunden.');
}

export async function listCore(table: Collection, limit: number, offset: number) {
  return rows(db, `SELECT ${selected[table]} FROM ${table} ORDER BY ${table === 'lines' ? 'kind,name' : 'name'},id LIMIT $1 OFFSET $2`, [limit, offset]);
}

export async function listCoreById(table:CursorCollection,limit:number,cursor:string) {
  const selection=`SELECT ${selected[table]} FROM ${table}`;
  if(cursor==='start') return rows(db,`${selection} ORDER BY id LIMIT $1`,[limit]);
  return rows(db,`${selection} WHERE id>$1 ORDER BY id LIMIT $2`,[cursor,limit]);
}

export async function listProjectLines(projectId:string,limit:number,offset:number,cursor?:string) {
  await getProject(projectId);
  const parameters:(string|number)[]=[projectId,limit,offset];
  const anchor=cursor===undefined || cursor==='start' ? '' : ` AND id>$${parameters.push(cursor)}`;
  const order=cursor===undefined ? 'kind,name,id' : 'id';
  return rows(db,`SELECT ${selected.lines} FROM lines WHERE project_id=$1${anchor}
    ORDER BY ${order} LIMIT $2 OFFSET $3`,parameters);
}

export async function getCore(table: Collection, id: string) {
  return required(await first<{id:string} & Record<string,unknown>>(db, `SELECT ${selected[table]} FROM ${table} WHERE id=$1`, [id]));
}

export async function saveCoreRow<T extends {id:string}={id:string}&Record<string,unknown>>(query:Query,table:Collection,fields:Record<string,unknown>,id?:string) {
  const keys=Object.keys(fields);
  const values=keys.map(key=>fields[key]);
  const placeholders=keys.map((_,index)=>`$${index+1}`);
  const statement=id
    ? `UPDATE ${table} SET ${keys.map((key,index)=>`${key}=${placeholders[index]}`).join(',')} WHERE id=$${keys.length+1}`
    : `INSERT INTO ${table}(${keys.join(',')}) VALUES (${placeholders.join(',')})`;
  return required(await first<T>(query,`${statement} RETURNING ${selected[table]}`,
    id ? [...values,id] : values));
}

export function createProject(data:z.infer<typeof schemas.projects>,request?:CreateWriteRequest) {
  const write=(query:Query)=>saveCoreRow(query,'projects',data);
  return request ? writeCreationOnce('project_create_requests',request,data,write) : write(db);
}

export function createContact(data:z.infer<typeof schemas.contacts>,request?:CreateWriteRequest) {
  const write=(query:Query)=>saveCoreRow(query,'contacts',data);
  return request ? writeCreationOnce('contact_create_requests',request,data,write) : write(db);
}

export function createTask(data:z.infer<typeof schemas.tasks>,request?:CreateWriteRequest) {
  if(!request) return db.begin(transaction=>saveTask(transaction,data));
  const input={
    ...data,project_id:data.project_id.toLowerCase(),status:data.status??'todo',
    assignee_id:data.assignee_id?.toLowerCase()??null,due:data.due??null,description:data.description??'',
  };
  return writeCreationOnce('task_create_requests',request,input,transaction=>saveTask(transaction,input));
}

export class ContactFieldConflict extends DeskError {
  constructor(public currentFields:ContactFieldValues) {
    super(409,'Kontaktfelder wurden inzwischen geändert.','contact_fields_conflict');
  }
}

export async function editContact(id:string,fields:ContactFieldValues,expected:ContactFieldValues|undefined) {
  if(expected===undefined || !Object.keys(fields).length) return saveCore('contacts',fields,id);
  return db.begin(async transaction=>{
    const contact=required(await first<{id:string;haben_id:string|null}&Required<ContactFieldValues>>(transaction,
      `SELECT ${selected.contacts} FROM contacts WHERE id=$1 FOR UPDATE`,[id]));
    const pending:ContactFieldValues={};
    const conflicts:ContactFieldValues={};
    for(const field of contactFieldNames) {
      const desired=fields[field];
      if(desired===undefined || desired===contact[field]) continue;
      if(contact[field]!==expected[field]) conflicts[field]=contact[field];
      else pending[field]=desired;
    }
    if(Object.keys(conflicts).length) throw new ContactFieldConflict(conflicts);
    if(!Object.keys(pending).length) return contact;
    return saveCoreRow(transaction,'contacts',pending,id);
  });
}

export class LocationNameConflict extends DeskError {
  constructor(public currentName:string) {
    super(409,'Der Lagerortname wurde inzwischen geändert.','location_name_conflict');
  }
}

export async function renameLocation(id:string,name:string|undefined,expectedName:string|undefined) {
  if(expectedName===undefined || name===undefined) return saveCore('locations',name===undefined?{}:{name},id);
  return db.begin(async transaction=>{
    const location=required(await first<{id:string;name:string}>(transaction,
      'SELECT id,name FROM locations WHERE id=$1 FOR UPDATE',[id]));
    if(location.name===name) return location;
    if(location.name!==expectedName) throw new LocationNameConflict(location.name);
    return saveCoreRow(transaction,'locations',{name},id);
  });
}

export class TaskFieldConflict extends DeskError {
  constructor(public currentFields:TaskFieldValues) {
    super(409,'Kartenfelder wurden inzwischen geändert.','task_fields_conflict');
  }
}

type StoredTask=Record<string,unknown> & Required<Omit<TaskFieldValues,'due'>> & {id:string;due:Date|null};

function guardedTaskChanges(data:Record<string,unknown>,prior:StoredTask,expected:TaskFieldValues) {
  const values={...prior,due:prior.due?.toISOString().slice(0,10)??null};
  const pending:Record<string,unknown>={};
  const conflicts:TaskFieldValues={};
  for(const field of taskFieldNames) {
    const desired=data[field];
    if(desired===undefined) continue;
    const original=expected[field];
    const current=values[field];
    if(field==='assignee_id' && typeof desired==='string' ? desired.toLowerCase()===current : desired===current) continue;
    if((field==='assignee_id' && typeof original==='string' ? original.toLowerCase() : original)!==current) {
      Object.assign(conflicts,{[field]:current});
    } else {
      pending[field]=desired;
    }
  }
  if(Object.keys(conflicts).length) throw new TaskFieldConflict(conflicts);
  return pending;
}

export async function saveCore(table: Collection, data: Record<string, unknown>, id?: string, expectedTaskFields?:TaskFieldValues) {
  if (table === 'items' && data.kind === 'consumable' && data.inventory_number) {
    throw new DeskError(400, 'Eine Inventarnummer ist für einzeln verfolgte Geräte vorgesehen.');
  }
  // Inventarart und Inventarnummer bleiben nach Anlage stabil, damit Bewegungen und Reservierungen eindeutig bleiben.
  if (table === 'items' && id && ('kind' in data || 'inventory_number' in data)) {
    throw new DeskError(409, 'Artikelart und Inventarnummer sind nach der Anlage fest.');
  }
  if (id && ['tasks', 'lines'].includes(table) && 'project_id' in data) {
    throw new DeskError(400, 'Die Projektzuordnung ist nach der Anlage fest.');
  }
  if (!Object.keys(data).length && id) return getCore(table, id);
  if (table === 'projects' && id && typeof data.invoice_ref === 'string' && !data.invoice_ref.trim()) {
    return db.begin(async transaction=>{
      await lockPlanning(transaction);
      const project=await getProject(id,transaction);
      if (project.stage === 'complete') throw new DeskError(409,'Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.');
      return saveCoreRow(transaction,table,data,id);
    });
  }
  if (table !== 'tasks') return saveCoreRow(db,table,data,id);
  return db.begin(transaction=>saveTask(transaction,data,id,expectedTaskFields));
}

async function saveTask(transaction:Query,data:Record<string,unknown>,id?:string,expectedTaskFields?:TaskFieldValues) {
  // The project never changes after task creation. Lock it before reading or writing card state.
  const projectId=id ? required(await first<{project_id:string}>(transaction,
    'SELECT project_id FROM tasks WHERE id=$1',[id])).project_id : data.project_id as string;
  if(!(await lockKanban(transaction,projectId))) throw new DeskError(409,'Unzulässige Zuordnung oder ungültiger Wert.');
  const prior=id ? required(await first<StoredTask>(transaction,
    'SELECT * FROM tasks WHERE id=$1 FOR UPDATE',[id])) : undefined;
  const changes=prior && expectedTaskFields ? guardedTaskChanges(data,prior,expectedTaskFields) : data;
  if(prior && !Object.keys(changes).length) return prior;
  const assignee=changes.assignee_id;
  if(typeof assignee==='string' && prior?.assignee_id!==assignee.toLowerCase()) {
    await requireAvailableAssignee(transaction,assignee);
  }
  const status=(changes.status ?? prior?.status ?? 'todo') as TaskStatus;
  if(!prior || status!==prior.status) {
    const position=await appendKanbanPosition(transaction,projectId,status);
    const task=await saveCoreRow(transaction,'tasks',changes,id);
    await setKanbanPosition(transaction,task.id,position);
    return task;
  }
  return saveCoreRow(transaction,'tasks',changes,id);
}

const transitions: Record<Stage, Stage[]> = {
  inquiry: ['planning','cancelled'],
  planning: ['offered','cancelled'],
  offered: ['planning','confirmed','cancelled'],
  confirmed: ['running','cancelled'],
  running: ['complete','cancelled'],
  complete: [],
  cancelled: [],
};

export async function lockPlanning(query: Query,mode:'exclusive'|'shared'='exclusive') {
  await query.unsafe(mode==='shared'?'SELECT pg_advisory_xact_lock_shared(61274)':'SELECT pg_advisory_xact_lock(61274)');
}

export class ProjectStageConflict extends DeskError {
  constructor(public readonly currentStage:Stage) {
    super(409,'Der Projektstatus hat sich inzwischen geändert.','project_stage_conflict');
  }
}

export async function changeStage(id:string,stage:Stage,actorId?:string,expectedStage?:Stage) {
  return db.begin(async (transaction) => {
    await lockPlanning(transaction);
    const existing = await getProject(id, transaction);
    if (stage === existing.stage) return existing;
    if (expectedStage!==undefined && existing.stage!==expectedStage) throw new ProjectStageConflict(existing.stage);
    if (!transitions[existing.stage].includes(stage)) throw new DeskError(409, 'Dieser Projektstatus folgt auf eine andere Phase.');
    const reference=missingStageReference(stage,existing);
    if(reference) throw new DeskError(409, `Zuerst eine ${reference} erfassen.`);
    const project = await first(transaction, 'UPDATE projects SET stage=$1 WHERE id=$2 RETURNING *', [stage, id]);
    await recordStage(transaction,id,actorId,existing.stage,stage,'desk');
    if (stage === 'cancelled' || stage === 'complete') await releaseProjectReservations(transaction,id,actorId);
    return project;
  });
}

async function writeCostImportEntry(query:Query,entry:CostEntry,insertOnly=false) {
  const project = entry.project_id === undefined && entry.cost_center
    ? await first<{id:string}>(query,'SELECT id FROM projects WHERE cost_center=$1',[entry.cost_center]) : undefined;
  const onConflict=insertOnly ? 'DO NOTHING' : `DO UPDATE SET cost_center=excluded.cost_center,name=excluded.name,cents=excluded.cents,
    project_id=CASE
      WHEN $7::boolean THEN excluded.project_id
      WHEN costs.auto_assignment_blocked THEN NULL
      ELSE coalesce(costs.project_id,excluded.project_id)
    END,
    auto_assignment_blocked=CASE WHEN $7::boolean THEN excluded.auto_assignment_blocked ELSE costs.auto_assignment_blocked END`;
  return first<{id:string} & Record<string,unknown>>(query,`INSERT INTO costs(project_id,source,reference,cost_center,name,cents,auto_assignment_blocked)
    VALUES($1,$2,$3,$4,$5,$6,$7::boolean AND $1::uuid IS NULL)
    ON CONFLICT(source,reference) ${onConflict}
    RETURNING *`,[entry.project_id ?? project?.id ?? null,entry.source,entry.reference,entry.cost_center ?? '',entry.name,entry.cents,entry.project_id !== undefined]);
}

export async function importCosts(entries:CostEntry[]) {
  return db.begin(async transaction=>{
    await protectGeneralCostImport(transaction,entries);
    const result=[];
    for(const entry of entries) result.push(await writeCostImportEntry(transaction,entry));
    return result;
  });
}

export class CostImportConflict extends DeskError {
  constructor(
    public readonly source:string,public readonly reference:string,
    public readonly current:CostImportDocument|null,
  ) {
    super(409,'Der Beleg wurde inzwischen geändert. Prüfe den Import erneut.','cost_import_conflict');
  }
}

async function readCostImportDocument(query:Query,{source,reference}:CostEntry) {
  return first<CostImportDocument>(query,`
    SELECT name,cents,cost_center FROM costs WHERE source=$1 AND reference=$2 FOR UPDATE
  `,[source,reference]);
}

async function writeCheckedCostImportEntry(query:Query,entry:CheckedCostEntry) {
  const expected=entry.expected_document;
  if(expected===null) {
    const inserted=await writeCostImportEntry(query,entry,true);
    if(inserted) return inserted;
    // Nach einem konkurrierenden INSERT ist dessen Beleg im nächsten Statement sichtbar.
  }
  const current=await readCostImportDocument(query,entry);
  if(expected===null || !current || current.name!==expected.name
    || current.cents!==expected.cents || current.cost_center!==expected.cost_center) {
    throw new CostImportConflict(entry.source.toWellFormed(),entry.reference.toWellFormed(),current ?? null);
  }
  return writeCostImportEntry(query,entry);
}

export async function importCheckedCosts(entries:CheckedCostEntry[]) {
  const write=()=>db.begin(async transaction=>{
    await protectGeneralCostImport(transaction,entries);
    const result=[];
    for(const entry of entries) result.push(await writeCheckedCostImportEntry(transaction,entry));
    return result;
  });
  try {
    return await write();
  } catch(error) {
    const databaseError=error as {errno?:string;code?:string};
    if((databaseError.errno ?? databaseError.code)!=='40P01') throw error;
    // Überlappende Batches können dieselben Belege in verschiedener Reihenfolge sperren.
    // PostgreSQL hat den Vorgang zurückgerollt. Prüfe die Vorschau erneut in einer frischen Transaktion.
    return write();
  }
}

export async function saveManualCost(
  projectId: string | null,
  input: z.infer<typeof projectCostInput>,
  conflictMessage = 'Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ordne den Beleg unter Ist-Kosten zu.',
) {
  if (projectId !== null) await getProject(projectId);
  const cost = await first(db, `INSERT INTO costs(project_id,source,reference,name,cents)
    VALUES($1,'manual',$2,$3,$4)
    ON CONFLICT(source,reference) DO UPDATE SET name=excluded.name,cents=excluded.cents
    WHERE costs.project_id IS NOT DISTINCT FROM excluded.project_id RETURNING *`, [projectId,input.reference,input.name,input.cents]);
  if (!cost) throw new DeskError(409,conflictMessage);
  return cost;
}

export class CostAssignmentConflict extends DeskError {
  constructor(public readonly current:CostAssignmentState) {
    super(409,'Die Zuordnung wurde inzwischen geändert.','cost_assignment_conflict');
  }
}

export async function assignCost(id:string,project:string|null,expected?:CostAssignmentState) {
  const write=async(query:Query)=>required(await first<{id:string} & CostAssignmentState & Record<string,unknown>>(query,`
    UPDATE costs SET project_id=$2,auto_assignment_blocked=($2::uuid IS NULL) WHERE id=$1 RETURNING *
  `, [id, project]));
  return db.begin(async transaction=>{
    await protectHabenCostAssignment(transaction,id,project);
    if(!expected) return write(transaction);
    const current=required(await first<CostAssignmentState>(transaction,`
      SELECT project_id,auto_assignment_blocked FROM costs WHERE id=$1 FOR UPDATE
    `,[id]));
    const expectedProject=expected.project_id?.toLowerCase()??null;
    if(current.project_id!==expectedProject || current.auto_assignment_blocked!==expected.auto_assignment_blocked) {
      throw new CostAssignmentConflict(current);
    }
    return write(transaction);
  });
}

export async function listCosts({limit,offset,cursor,includeHabenLinks,projectId}:{
  limit:number;offset:number;cursor?:string;includeHabenLinks:boolean;projectId?:string;
}) {
  const parameters:(string|number)[]=[limit,offset];
  const filters:string[]=[];
  if(projectId!==undefined) {
    await getProject(projectId);
    filters.push(`project_id=$${parameters.push(projectId)}`);
  }
  if(cursor!==undefined && cursor!=='start') filters.push(`id>$${parameters.push(cursor)}`);
  const where=filters.length ? 'WHERE '+filters.join(' AND ') : '';
  const order=cursor===undefined ? '(project_id IS NULL) DESC,name,id' : 'id';
  return rows(db,`SELECT ${includeHabenLinks ? costsWithHabenLinks : selected.costs}
    FROM costs ${where} ORDER BY ${order} LIMIT $1 OFFSET $2`,parameters);
}

export async function costImportPreview(query:Query,entries:CostImportKey[]) {
  const keys=entries.map(({source,reference})=>({source:source.toWellFormed(),reference:reference.toWellFormed()}));
  return rows(query, `SELECT costs.*
    FROM jsonb_to_recordset($1::text::jsonb) AS wanted(source text,reference text)
    JOIN costs USING (source,reference)`,[JSON.stringify(keys)]);
}

export async function controlling(projectId: string, exact = false) {
  await getProject(projectId);
  const amounts = required(await first<{ planned_buy: string; planned_sell: string; actual: string }>(db, `
    SELECT COALESCE((SELECT sum(quantity::bigint*unit_cents) FROM lines WHERE project_id=$1 AND kind='buy'),0)::text AS planned_buy,
           COALESCE((SELECT sum(quantity::bigint*unit_cents) FROM lines WHERE project_id=$1 AND kind='sell'),0)::text AS planned_sell,
           COALESCE((SELECT sum(cents::bigint) FROM costs WHERE project_id=$1),0)::text AS actual`, [projectId]));
  if (exact) {
    return { ...amounts, difference: (BigInt(amounts.actual) - BigInt(amounts.planned_buy)).toString() };
  }
  const planned_buy = Number(amounts.planned_buy);
  const actual = Number(amounts.actual);
  return { planned_buy, planned_sell: Number(amounts.planned_sell), actual, difference: actual - planned_buy };
}
