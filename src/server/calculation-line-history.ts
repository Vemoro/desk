import type { CalculationLine } from './calculation-copy-contract';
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

export function saveCalculationLine(actorId:string,fields:Partial<Omit<CalculationLine,'id'>>,id?:string) {
  if(id && 'project_id' in fields) {
    throw new DeskError(400,'Die Projektzuordnung ist nach der Anlage fest.');
  }
  return db.begin(async transaction=>{
    const prior=id ? required(await first<CalculationLine>(transaction,
      'SELECT * FROM lines WHERE id=$1 FOR UPDATE',[id])) : undefined;
    if(prior && Object.entries(fields).every(([key,value])=>prior[key as keyof CalculationLine]===value)) return prior;
    const saved=await saveCoreRow<CalculationLine>(transaction,'lines',fields,id);
    await recordCalculationChanges(transaction,saved.project_id,actorId,prior?'updated':'created',[{
      line_id:saved.id,previous_state:prior?calculationLineState(prior):null,current_state:calculationLineState(saved),
    }]);
    return saved;
  });
}

export function deleteCalculationLine(id:string,actorId:string) {
  return db.begin(async transaction=>{
    const removed=required(await first<CalculationLine>(transaction,'DELETE FROM lines WHERE id=$1 RETURNING *',[id]));
    await recordCalculationChanges(transaction,removed.project_id,actorId,'deleted',[{
      line_id:removed.id,previous_state:calculationLineState(removed),current_state:null,
    }]);
    return {id:removed.id};
  });
}
