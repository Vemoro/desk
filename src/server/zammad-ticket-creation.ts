import { zammadTicketUrl } from '../zammad-ticket-url';
import { z } from 'zod';
import { ticketId, zammadRecordId, zammadTicketCreationLoginCode, type zammadCreateInput,type zammadTicketCreationStatus } from './contracts';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';
import { integration, RemoteError, type RejectionHandler } from './remote';
import { readRequestBody } from './request-body';
import { projectTicketLink, ticketSchema, writeTicketLink } from './zammad-ticket-link';

type Creation = { id:string; revision:string; origin:string };
type Remote = ReturnType<typeof integration>;
const creationMarker=(id:string)=>'Desk-Ticketanlage '+id;
const pendingCreation=(status:number)=>new DeskError(status,
  'Die Ticketanlage ist ungeklärt. Prüfe das Ticket in Zammad und verknüpfe es über seine Ticket-ID.',
  'zammad_ticket_create_pending');
const changedCreation=()=>new DeskError(409,'Die Ticketanlage hat sich geändert. Lade die Ansicht erneut.','zammad_ticket_create_changed');
const ticketCreationPreference=z.object({preferences:z.object({desk_ticket_creation_id:z.uuid()})});
const internalNote=z.object({ticket_id:ticketId,internal:z.literal(true),type:z.literal('note'),sender:z.literal('Agent'),body:z.string()});

export function readTicketCreation(projectId:string,query:Query) {
  return first<Creation>(query,'SELECT id,revision,origin FROM zammad_ticket_creations WHERE project_id=$1',[projectId]);
}

export async function ticketCreationStatus(projectId:string):Promise<z.infer<typeof zammadTicketCreationStatus>> {
  const result=required(await first<{origin:string;revision:string}|{origin:null;revision:null}>(db,`
    SELECT creation.origin,creation.revision FROM projects
    LEFT JOIN zammad_ticket_creations creation ON creation.project_id=projects.id
    WHERE projects.id=$1`,[projectId]),'Projekt nicht gefunden.');
  if(result.origin===null) return {state:'idle'};
  if(result.origin!==integration('ZAMMAD').origin) return {state:'different-origin'};
  return {state:'pending',revision:result.revision};
}

function requireCreationOrigin(creation:Creation,remote:Remote) {
  if(creation.origin!==remote.origin) {
    throw new DeskError(409,'Die offene Ticketanlage gehört zu einer anderen Zammad-Adresse.','zammad_ticket_create_origin_conflict');
  }
}

async function requireFreeTicketSlot(projectId:string,remote:Remote,transaction?:Query) {
  const current=await projectTicketLink(projectId,transaction);
  if(current.ticketId) throw new DeskError(409,'Das Projekt hat bereits ein Ticket.');
  const previous=await readTicketCreation(projectId,transaction ?? db);
  if(previous) {
    requireCreationOrigin(previous,remote);
    throw pendingCreation(409);
  }
}

async function checkTicketCreationLogin(remote:Remote) {
  const {data,status}=await remote.requestJson('/users/me').catch(error=>{
    if(!(error instanceof RemoteError)) throw error;
    const message=error.upstream===401 || error.upstream===403
      ? 'Zammad-Anmeldung für die Ticketanlage abgelehnt. Prüfe den API-Token und den vorgeschalteten Zugang.'
      : error.message;
    throw new DeskError(502,message,zammadTicketCreationLoginCode);
  });
  if(status!==200 || !z.object({id:zammadRecordId}).safeParse(data).success) {
    throw new DeskError(502,'Zammad hat die Anmeldung für die Ticketanlage nicht bestätigt.',zammadTicketCreationLoginCode);
  }
}

async function claimTicketCreation(projectId:string,remote:Remote) {
  return db.begin(async transaction=>{
    await requireFreeTicketSlot(projectId,remote,transaction);
    const id=crypto.randomUUID();
    await transaction.unsafe('INSERT INTO zammad_ticket_creations (project_id,id,revision,origin) VALUES ($1,$2,gen_random_uuid(),$3)',
      [projectId,id,remote.origin]);
    return id;
  });
}

export function clearTicketCreation(projectId:string,id:string,transaction:Query) {
  return transaction.unsafe('DELETE FROM zammad_ticket_creations WHERE project_id=$1 AND id=$2',[projectId,id]);
}

class RejectedCustomer extends Error {}

// This specific 422 is returned before ticket.save in the Zammad 7.3.0 controller.
function rejectInvalidCustomer(customer:string):RejectionHandler {
  return async response=>{
    if(response.status!==422 || response.headers.get('content-type')?.split(';')[0]!=='application/json') return;
    const body=await readRequestBody(response,4096).then(value=>JSON.parse(value.toString('utf8'))).catch(()=>null);
    if(body?.error==="Invalid email '"+customer+"' of customer") throw new RejectedCustomer();
  };
}

async function postTicket(remote:Remote,input:z.infer<typeof zammadCreateInput>,id:string) {
  const result=await remote.requestJson('/tickets','POST',{
    title:input.title,group:process.env.ZAMMAD_GROUP || 'Users',customer_id:'guess:'+input.customer,
    preferences:{desk_ticket_creation_id:id},
    article:{subject:input.title,body:input.note+'\n\n'+creationMarker(id),type:'note',internal:true,sender:'Agent',content_type:'text/plain'},
  },rejectInvalidCustomer(input.customer));
  if(result.status!==201) throw pendingCreation(502);
  return ticketSchema.parse(result.data);
}

export async function createTicket(projectId:string,input:z.infer<typeof zammadCreateInput>) {
  const remote=integration('ZAMMAD');
  await requireFreeTicketSlot(projectId,remote);
  await checkTicketCreationLogin(remote);
  // The intent must survive a lost response and any rollback of the local ticket link.
  const id=await claimTicketCreation(projectId,remote);
  let ticket:z.infer<typeof ticketSchema>;
  try {
    ticket=await postTicket(remote,input,id);
  } catch(error) {
    if(!(error instanceof RejectedCustomer)) throw pendingCreation(502);
    await clearTicketCreation(projectId,id,db);
    throw new DeskError(422,'Zammad hat die Kunden-E-Mail abgelehnt. Korrigiere sie und lege das Ticket erneut an.');
  }
  try {
    return await finishTicketCreation(projectId,id,remote,ticket);
  } catch(error) {
    if(error instanceof DeskError) throw error;
    throw pendingCreation(502);
  }
}

function finishTicketCreation(projectId:string,id:string,remote:Remote,ticket:z.infer<typeof ticketSchema>) {
  return db.begin(async transaction=>{
    const current=await projectTicketLink(projectId,transaction);
    const creation=await readTicketCreation(projectId,transaction);
    if(current.ticketId===ticket.id && current.origin===remote.origin) {
      return {...ticket,revision:current.revision,url:zammadTicketUrl(remote.origin,ticket.id)};
    }
    if(current.ticketId || creation?.id!==id) throw changedCreation();
    const {revision}=await writeTicketLink(transaction,projectId,{ticketId:ticket.id,origin:remote.origin});
    await clearTicketCreation(projectId,id,transaction);
    return {...ticket,revision,url:zammadTicketUrl(remote.origin,ticket.id)};
  });
}

export function assertTicketCreationRevision(creation:Creation|undefined,revision:string|undefined,remote:Remote) {
  if(!creation && !revision) return;
  if(!creation || creation.revision!==revision) throw changedCreation();
  requireCreationOrigin(creation,remote);
}

const unrelatedTicket=()=>new DeskError(409,'Das Ticket lässt sich der offenen Anlage nicht zuordnen. Prüfe die Ticket-ID in Zammad.');

export async function verifyTicketCreation(creation:Creation,remote:Remote,id:number,ticket:unknown) {
  // Zammad moves articles during merges, while the ticket preferences stay on their original ticket.
  const preferences=ticketCreationPreference.safeParse(ticket);
  if(!preferences.success || preferences.data.preferences.desk_ticket_creation_id!==creation.id) throw unrelatedTicket();
  const articles=z.array(z.unknown()).safeParse(await remote.request('/ticket_articles/by_ticket/'+id));
  const matched=articles.success && articles.data.some(article=>{
    const note=internalNote.safeParse(article);
    return note.success && note.data.ticket_id===id && note.data.body.trimEnd().split(/\r?\n/).at(-1)===creationMarker(creation.id);
  });
  if(!matched) throw unrelatedTicket();
}
