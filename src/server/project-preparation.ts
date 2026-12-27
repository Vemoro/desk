import { normalizeCalculationSnapshots,saveCalculationCopy } from './calculation-copy';
import { createProject,saveCoreRow } from './core';
import { writeCreationOnce } from './create-write';
import { db,type Query } from './db';
import { DeskError } from './errors';
import { normalizeChecklistCards,saveChecklist } from './kanban-checklist';
import type { ProjectCreationInput } from './project-preparation-contract';

export function createProjectWithPreparation({preparation,...fields}:ProjectCreationInput,actorId:string,key?:string) {
  const request=key ? {actorId,key} : undefined;
  if(!preparation) return createProject(fields,request);

  const source=preparation.source_project_id.toLowerCase();
  const cards=normalizeChecklistCards(preparation.cards ?? []);
  const lines=normalizeCalculationSnapshots(preparation.lines ?? []);
  const write=async(query:Query)=>{
    const project=await saveCoreRow(query,'projects',fields);
    try {
      if(cards.length) await saveChecklist(query,project.id,source,cards);
      if(lines.length) await saveCalculationCopy(query,project.id,source,lines,actorId);
    } catch(error) {
      if(error instanceof DeskError && error.status===404) {
        throw new DeskError(404,'Das Quellprojekt wurde nicht gefunden.','project_preparation_source_missing');
      }
      throw error;
    }
    return project;
  };
  return request
    ? writeCreationOnce('project_create_requests',request,{...fields,preparation:{source_project_id:source,cards,lines}},write)
    : db.begin(write);
}
