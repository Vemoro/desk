import { z } from 'zod';
import type { IntegrationRouteRegistration } from './api';
import { requireAdmin } from './auth';
import {
  id, zammadConversationResponse, zammadCreateInput, zammadHistoryUnavailableResponse, zammadLinkInput,
  zammadMessage, zammadNoteInput, zammadRevision, zammadTicketCreationStatus, zammadTicketLinkInput,
  zammadTicketResponse, zammadUnlinkInput,
} from './contracts';
import { first } from './db';
import { DeskError, required } from './errors';
import { checkHabenContactConnection } from './haben';
import { handleHabenCostDay, readHabenCostDayStatus } from './haben-cost-day';
import { habenCostDayInput, habenCostDayResponse, habenCostDayStatusResponse } from './haben-cost-day-contract';
import { checkHabenCostConnection } from './haben-cost-preview';
import { confirmHabenCosts, previewHabenCosts } from './haben-cost-import';
import { habenCostConfirmInput, habenCostConfirmResponse, habenCostDimension, habenCostLine, habenCostPreviewInput, habenCostPreviewResponse } from './haben-cost-preview-contract';
import { assignHabenCostGroup, readHabenCostAssignmentGroup } from './haben-cost-group-assignment';
import { habenCostAssignmentGroup, habenCostGroupAssignment, habenCostGroupAssignmentConflict } from './haben-cost-group-contract';
import { integrationStatus } from './remote';
import { checkZammadConnection, conversations, downloadAttachment, linkTicket, reviewOutgoing, send, unlinkTicket } from './zammad';
import { createTicket, ticketCreationStatus } from './zammad-ticket-creation';

export function registerIntegrationRoutes({ get, action }: IntegrationRouteRegistration) {
  get('/costs/unassigned-count','Anzahl der Ist-Kosten ohne Projektzuordnung',
    ({query})=>first<{count:number}>(query,'SELECT COUNT(*)::float8 AS count FROM costs WHERE project_id IS NULL'),
    {response:z.object({count:z.number().int().nonnegative()})});
  get('/integrations','Konfigurierte Integrationen',async()=>integrationStatus(),{expectAccount:true});
  action('POST','/integrations/zammad/check','Zammad-Verbindung mit einem bestehenden Ticket prüfen (Administratorsitzung)',
    zammadLinkInput,({actor},input)=>{
      requireAdmin(actor);
      return checkZammadConnection(input.id);
    },{adminSession:true});
  action('POST','/integrations/haben/check','Haben-Kontaktzugriff prüfen (Administratorsitzung)',z.strictObject({}),({actor})=>{
    requireAdmin(actor);
    return checkHabenContactConnection();
  },{adminSession:true,successStatus:200,response:z.strictObject({origin:z.url()}),
    upstreamFailureResponse:z.strictObject({error:z.string()})});
  get('/projects/{id}/zammad','Ticket, Verlauf und Desk-Sendeversuche',({path})=>conversations(path[1]),{response:zammadConversationResponse,upstreamFailureResponse:zammadHistoryUnavailableResponse});
  const attachmentId=z.coerce.number().int().positive();
  const attachmentQuery=z.strictObject({ticket:attachmentId,article:attachmentId,attachment:attachmentId,revision:zammadRevision});
  get('/projects/{id}/zammad/attachment','Anhang am verknüpften Zammad-Ticket herunterladen',({path,searchParams,signal})=>{
    const {ticket,article,attachment,revision}=attachmentQuery.parse(Object.fromEntries(searchParams));
    return downloadAttachment(path[1],ticket,article,attachment,revision,signal);
  },{queryParameters:attachmentQuery.shape,fileResponse:true});
  action('POST','/projects/{id}/zammad/link','Zammad-Ticket verknüpfen',zammadTicketLinkInput,({path},input)=>linkTicket(path[1],input.id,{
    creationRevision:input.creation_revision,expectedUnlinked:input.expected_unlinked,
  }),{response:zammadTicketResponse});
  action('POST','/projects/{id}/zammad/unlink','Zammad-Ticketverknüpfung lösen',zammadUnlinkInput,({path},input)=>unlinkTicket(path[1],input.id,input.revision));
  action('POST','/projects/{id}/zammad/tickets','Zammad-Ticket anlegen',zammadCreateInput,({path},input)=>createTicket(path[1],input),{response:zammadTicketResponse});
  get('/projects/{id}/zammad/ticket-creation','Stand einer Zammad-Ticketanlage lesen',({path})=>ticketCreationStatus(path[1]),
    {response:zammadTicketCreationStatus});
  action('POST','/projects/{id}/zammad/messages','Zammad-Antwort senden',zammadMessage,({path},input)=>send(path[1],input));
  action('POST','/projects/{id}/zammad/notes','Interne Zammad-Notiz anlegen',zammadNoteInput,({path},input)=>send(path[1],input));
  action('POST','/projects/{id}/zammad/outgoing/{messageId}','Sendeversuch prüfen oder ausdrücklich erneut senden',
    z.strictObject({ retry:z.boolean(),revision:zammadRevision }),({path},input)=>reviewOutgoing(path[1],path[4],input.retry,input.revision));
  action('POST','/integrations/haben/costs/check','Haben-Ist-Kosten-Zugriff prüfen (Administratorsitzung)',
    z.strictObject({}),({actor,signal})=>{
      requireAdmin(actor);
      return checkHabenCostConnection(signal);
    },{adminSession:true,successStatus:200,response:z.strictObject({origin:z.url(),dimension:habenCostDimension}),
      upstreamFailureResponse:z.strictObject({error:z.string()})});
  action('POST','/integrations/haben/costs/preview','Gebuchte Haben-Ist-Kosten als Vorschau lesen',
    habenCostPreviewInput,({actor,sessionId,signal},input)=>{
      requireAdmin(actor);
      if (!sessionId) throw new DeskError(403,'Eine Administratorsitzung ist erforderlich.');
      return previewHabenCosts(input,actor.id,sessionId,signal);
    },{adminSession:true,response:habenCostPreviewResponse,successStatus:200});
  action('POST','/integrations/haben/costs/confirm','Geprüfte Haben-Ist-Kosten übernehmen',
    habenCostConfirmInput,({actor,sessionId,signal},input)=>{
      requireAdmin(actor);
      if (!sessionId) throw new DeskError(403,'Eine Administratorsitzung ist erforderlich.');
      return confirmHabenCosts(input,actor.id,sessionId,signal);
    },{adminSession:true,response:habenCostConfirmResponse,successStatus:200});
  get('/integrations/haben/costs/day/status','Bestätigungs- oder Abschlussstand des Haben-Tagesimports lesen',
    async ({actor,sessionId})=>{
      requireAdmin(actor);
      if (!sessionId) throw new DeskError(403,'Eine Administratorsitzung ist erforderlich.');
      return readHabenCostDayStatus({accountId:actor.id,sessionId});
    },{adminSession:true,expectAccount:true,response:habenCostDayStatusResponse});
  action('POST','/integrations/haben/costs/day','Einen Haben-Buchungstag schrittweise prüfen und gemeinsam übernehmen',
    habenCostDayInput,({actor,sessionId,signal},input)=>{
      requireAdmin(actor);
      if (!sessionId) throw new DeskError(403,'Eine Administratorsitzung ist erforderlich.');
      return handleHabenCostDay(input,{accountId:actor.id,sessionId},signal);
    },{adminSession:true,expectAccount:true,response:habenCostDayResponse,successStatus:200});
  const groupPath = '/integrations/haben/costs/{id}/assignment';
  const unavailableGroup = 'Zu dieser Zeile ist keine gemeinsame Haben-Zuordnung verfügbar.';
  get(groupPath,'Gespeicherte Haben-Aufwands- und Gegenzeilen für die Zuordnung lesen',
    async ({query,path})=>readHabenCostAssignmentGroup(query,path[3]),{response:habenCostAssignmentGroup,notFound:unavailableGroup});
  action('PATCH',groupPath,'Geprüfte Haben-Aufwands- und Gegenzeilen gemeinsam zuordnen',habenCostGroupAssignment,
    ({query,path},input)=>assignHabenCostGroup(query,path[3],input),
    {accountAccess:'shared',expectAccount:true,response:habenCostAssignmentGroup,conflictResponse:habenCostGroupAssignmentConflict,
      notFound:unavailableGroup});
  const missingCost = 'Für diese Ist-Kosten-Zeile sind keine Haben-Buchungsdaten gespeichert.';
  get('/integrations/haben/costs/{id}','Gespeicherte Haben-Buchungsdaten lesen',async ({query,path})=>{
    const cost=required(await first<{booked_line:unknown}>(query,
      'SELECT booked_line FROM haben_cost_entries WHERE cost_id=$1',[id.parse(path[3])]),missingCost);
    return habenCostLine.parse(cost.booked_line);
  },{response:habenCostLine,notFound:missingCost});
}
