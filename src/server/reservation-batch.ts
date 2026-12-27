import type { z } from 'zod';
import { getProject,lockPlanning } from './core';
import { rows,type Query } from './db';
import { DeskError } from './errors';
import { ReservationBatchConflict,type reservationBatchInput } from './reservation-batch-contract';
import { planningWrite,reservationColumns,reserveCapacity,updateReservationStatus,type Reservation } from './stock';

type BatchInput=z.infer<typeof reservationBatchInput>;

function normalizedBatch(projectId:string,input:BatchInput) {
  const reservations=input.reservations.map(({id,revision})=>({id:id.toLowerCase(),revision:revision.toLowerCase()}))
    .sort((left,right)=>left.id.localeCompare(right.id,'en'));
  return {project_id:projectId.toLowerCase(),reservations};
}

async function reviewBatch(query:Query,{project_id,reservations}:ReturnType<typeof normalizedBatch>) {
  const project=await getProject(project_id,query);
  if(!['confirmed','running'].includes(project.stage)) throw new DeskError(409,'Für die Festbuchung muss der Auftrag bestätigt oder in Durchführung sein.','reservation_batch_project_status');
  const candidates=await rows<Reservation & {period_revision:string}>(query,
    `SELECT ${reservationColumns},period_revision FROM reservations WHERE project_id=$1 AND id=ANY($2::uuid[])`,
    [project_id,reservations.map(entry=>entry.id)]);
  const byId=new Map(candidates.map(entry=>[entry.id,entry]));
  const planned:Reservation[]=[];
  const proposedIds:string[]=[];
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
    try { await reserveCapacity(query,current,proposedIds); }
    catch(error) {
      if(error instanceof DeskError && error.status===409) throw new ReservationBatchConflict(entry.id,'capacity',error.message);
      throw error;
    }
    planned.push(current);
    proposedIds.push(entry.id);
  }
  return {planned,proposedIds,already_firm};
}

export async function previewReservationBatch(transaction:Query,projectId:string,input:BatchInput) {
  await lockPlanning(transaction,'shared');
  const {proposedIds,already_firm}=await reviewBatch(transaction,normalizedBatch(projectId,input));
  return {available:proposedIds,already_firm};
}

export function confirmReservationBatch(transaction:Query,projectId:string,input:BatchInput,actorId:string,key?:string) {
  const batch=normalizedBatch(projectId,input);
  return planningWrite('reservation-batch',key ? {actorId,key} : undefined,batch,async query=>{
    const {planned,proposedIds,already_firm}=await reviewBatch(query,batch);
    for(const current of planned) await updateReservationStatus(query,current,'firm',actorId);
    return {confirmed:proposedIds,already_firm};
  },transaction);
}
