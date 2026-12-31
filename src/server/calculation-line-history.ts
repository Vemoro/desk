import type { CalculationLine } from './calculation-copy-contract';
import { calculationFieldNames, type CalculationFieldValues } from './calculation-field-contract';
import { saveCoreRow } from './core';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';

type LineState=Pick<CalculationLine,'kind'|'name'|'quantity'|'unit_cents'>;
type Change={line_id:string;previous_state:LineState|null;current_state:LineState|null};

export function calculationLineState({kind,name,quantity,unit_cents}:LineState):LineState {
  return {kind,name,quantity,unit_cents};
}

export function recordCalculationChanges(query:Query,projectId:string,actorId:string,
  action:'created'|'updated'|'deleted'|'copied',changes:Change[]) {
  return query.unsafe(`
    INSERT INTO calculation_line_history(project_id,actor_id,action,line_id,previous_state,current_state)
    SELECT $1,$2,$3,entries.line_id,entries.previous_state,entries.current_state
    FROM jsonb_to_recordset($4::text::jsonb) AS entries(line_id uuid,previous_state jsonb,current_state jsonb)
  `,[projectId,actorId,action,JSON.stringify(changes)]);
}

export class CalculationFieldsConflict extends DeskError {
  constructor(public readonly currentFields:CalculationFieldValues,message='Kalkulationsfelder wurden inzwischen geändert.') {
    super(409,message,'calculation_fields_conflict');
  }
}

async function lockCalculationLine(query:Query,id:string) {
  return required(await first<CalculationLine>(query,'SELECT * FROM lines WHERE id=$1 FOR UPDATE',[id]));
}

function checkCalculationFields(prior:CalculationLine,fields:CalculationFieldValues,expected:CalculationFieldValues) {
  const conflicts:CalculationFieldValues={};
  for(const name of calculationFieldNames) {
    if(Object.hasOwn(fields,name) && fields[name]!==prior[name] && expected[name]!==prior[name]) {
      Object.assign(conflicts,{[name]:prior[name]});
    }
  }
  if(Object.keys(conflicts).length) throw new CalculationFieldsConflict(conflicts);
}

export function saveCalculationLine(actorId:string,fields:Partial<Omit<CalculationLine,'id'>>,id?:string,expected?:CalculationFieldValues) {
  if(id && 'project_id' in fields) {
    throw new DeskError(400,'Die Projektzuordnung ist nach der Anlage fest.');
  }
  return db.begin(async transaction=>{
    const prior=id ? await lockCalculationLine(transaction,id) : undefined;
    if(prior && expected) checkCalculationFields(prior,fields,expected);
    if(prior && Object.entries(fields).every(([key,value])=>prior[key as keyof CalculationLine]===value)) return prior;
    const saved=await saveCoreRow<CalculationLine>(transaction,'lines',fields,id);
    await recordCalculationChanges(transaction,saved.project_id,actorId,prior?'updated':'created',[{
      line_id:saved.id,previous_state:prior?calculationLineState(prior):null,current_state:calculationLineState(saved),
    }]);
    return saved;
  });
}

export function deleteCalculationLine(id:string,actorId:string,expected?:LineState) {
  return db.begin(async transaction=>{
    if(expected) {
      const current=await lockCalculationLine(transaction,id);
      if(calculationFieldNames.some(name=>expected[name]!==current[name])) {
        throw new CalculationFieldsConflict(calculationLineState(current),
          'Die Position wurde inzwischen geändert. Schließe diesen Dialog und prüfe die aktuellen Werte.');
      }
    }
    const removed=required(await first<CalculationLine>(transaction,'DELETE FROM lines WHERE id=$1 RETURNING *',[id]));
    await recordCalculationChanges(transaction,removed.project_id,actorId,'deleted',[{
      line_id:removed.id,previous_state:calculationLineState(removed),current_state:null,
    }]);
    return {id:removed.id};
  });
}
