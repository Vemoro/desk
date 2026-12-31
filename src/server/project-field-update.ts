import { lockPlanning, saveCore, saveCoreRow, type Project } from './core';
import { db, first } from './db';
import { DeskError, required } from './errors';
import { projectFieldNames, type ProjectFieldValues } from './project-field-contract';

export class ProjectFieldConflict extends DeskError {
  constructor(public readonly currentFields:ProjectFieldValues) {
    super(409,'Projektfelder wurden inzwischen geändert.','project_fields_conflict');
  }
}

type StoredProject=Project & Required<Omit<ProjectFieldValues,'due'>> & {due:Date|null};

function guardedChanges(fields:ProjectFieldValues,expected:ProjectFieldValues,prior:StoredProject) {
  const current={...prior,due:prior.due?.toISOString().slice(0,10)??null};
  const changes:ProjectFieldValues={};
  const conflicts:ProjectFieldValues={};
  for(const field of projectFieldNames) {
    const desired=fields[field];
    if(desired===undefined) continue;
    const next=field==='contact_id' ? desired?.toLowerCase() : desired;
    const original=field==='contact_id' ? expected.contact_id?.toLowerCase() : expected[field];
    if(next===current[field]) continue;
    if(original!==current[field]) Object.assign(conflicts,{[field]:current[field]});
    else Object.assign(changes,{[field]:next});
  }
  if(Object.keys(conflicts).length) throw new ProjectFieldConflict(conflicts);
  return changes;
}

export async function editProject(id:string,fields:ProjectFieldValues,expected:ProjectFieldValues|undefined) {
  if(expected===undefined || !Object.keys(fields).length) return saveCore('projects',fields,id);
  return db.begin(async transaction=>{
    const clearsInvoice=fields.invoice_ref==='';
    if(clearsInvoice) await lockPlanning(transaction);
    const prior=required(await first<StoredProject>(transaction,
      'SELECT * FROM projects WHERE id=$1 FOR UPDATE',[id]),'Projekt nicht gefunden.');
    const pending=guardedChanges(fields,expected,prior);
    if(clearsInvoice && prior.stage==='complete') {
      throw new DeskError(409,'Für abgerechnete Projekte ist eine Rechnungsreferenz erforderlich.');
    }
    if(!Object.keys(pending).length) return prior;
    return saveCoreRow(transaction,'projects',pending,id);
  });
}
