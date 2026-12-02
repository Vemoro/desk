import { z } from 'zod';
import { db, first } from './db';
import { integrationOrigin } from './remote';
import { projectTicketLink } from './zammad-ticket-link';

const selection=z.array(z.uuid()).min(1).max(500).refine(ids=>new Set(ids).size===ids.length);
const confirmation=z.strictObject({
  origin:z.string(),
  projects:z.array(z.strictObject({
    projectId:z.uuid(),
    name:z.string(),
    ticketId:z.int().positive(),
    previousRevision:z.uuid(),
    confirmedRevision:z.uuid(),
  })).min(1).max(500),
});

export async function previewZammadConfirmation(address:string,projectIds:string[]) {
  const origin=integrationOrigin(address,'ZAMMAD');
  const ids=selection.parse(projectIds);
  const projects=await Promise.all(ids.map(async projectId=>{
    const row=await first<{name:string;ticketId:number|null;origin:string|null;revision:string|null}>(db,`
      SELECT name,zammad_ticket_id AS "ticketId",zammad_ticket_origin AS origin,zammad_ticket_revision AS revision
      FROM projects WHERE id=$1
    `,[projectId]);
    if (!row?.ticketId || !row.revision || row.origin) throw new Error(`Projekt ${projectId} hat keine unbestätigte Ticketzuordnung.`);
    return {projectId,name:row.name,ticketId:row.ticketId,previousRevision:row.revision,confirmedRevision:crypto.randomUUID()};
  }));
  return {origin,projects};
}

export async function confirmZammadTickets(input:unknown) {
  const {origin,projects}=confirmation.parse(input);
  if (origin!==integrationOrigin(origin,'ZAMMAD')) throw new Error('Zammad-Adresse aus der Vorschau ist nicht normalisiert.');
  selection.parse(projects.map(entry=>entry.projectId));
  const sorted=projects.toSorted((a,b)=>a.projectId.localeCompare(b.projectId));
  return db.begin(async transaction=>{
    let updated=0;
    for (const entry of sorted) {
      const current=await projectTicketLink(entry.projectId,transaction);
      if (current.ticketId===entry.ticketId && current.origin===origin && current.revision===entry.confirmedRevision) continue;
      if (entry.previousRevision===entry.confirmedRevision || current.ticketId!==entry.ticketId ||
        current.origin!==null || current.revision!==entry.previousRevision) {
        throw new Error(`Ticketzuordnung für Projekt ${entry.projectId} hat sich seit der Vorschau geändert.`);
      }
      await transaction.unsafe(`UPDATE projects SET zammad_ticket_origin=$2,zammad_ticket_revision=$3 WHERE id=$1`,
        [entry.projectId,origin,entry.confirmedRevision]);
      updated++;
    }
    return {origin,updated};
  });
}
