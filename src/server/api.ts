import { z } from 'zod';
import { expectedAccountHeader, requestKeyHeader } from '../write-headers';
import { calculationLineListEntry, contactListEntry, habenContactResponse, projectActivityResponse, projectTimelineResponse, reservationListResponse, reservationMovementHistory, reservationPeriodInput, reservationPeriodResponse } from './contracts';
import { databaseReady, db, first, rows, type Query } from './db';
import { DeskError, required } from './errors';
import { accountInput, authenticate, changePassword, createAccount, createToken, login, loginInput, logout, passwordChangeInput, protectOrigin, requireAdmin, tokenInput, type Actor } from './auth';
import { accountAccessInput, changeAccountAccess, withAccountAccess } from './accounts';
import { schemas, id, planningRange, planningResponse, projectHistoryResponse, projectResponse, projectStage, projectStageConflictResponse, reservationInput, reservationStatus, costBatch, costAssignment, costAssignmentConflictResponse, projectCostInput, manualCostInput, habenOfferInput, habenContactInput, zammadCreateInput, zammadMessage } from './contracts';
import { zammadConversationResponse, zammadNoteInput, zammadRevision, zammadTicketCreationStatus, zammadTicketLinkInput, zammadTicketResponse, zammadUnlinkInput } from './contracts';
import { kanbanMove, kanbanMoveConflictResponse, kanbanMoveResponse, kanbanTaskResponse, taskFieldConflictResponse, taskPatch, taskResponse } from './contracts';
import { assignCost, changeStage, controlling, CostAssignmentConflict, ProjectStageConflict, createContact, createTask, getCore, getProject, importCosts, listCore, listCosts, saveCore, saveManualCost, type Collection } from './core';
import { lineProjectFilter,listCursor,listWithCursor,readListCursor } from './api-list';
import { createProjectWithPreparation } from './project-preparation';
import { projectCreationInput,projectPreparationConflict } from './project-preparation-contract';
import { projectPatch,projectFieldConflictResponse } from './project-field-contract';
import { editProject,ProjectFieldConflict } from './project-field-update';
import { listKanbanTasks, moveKanbanTask } from './kanban-order';
import { copyKanbanChecklist,kanbanChecklistInput,kanbanChecklistResponse,kanbanChecklistConflict } from './kanban-checklist';
import { copyCalculationLines } from './calculation-copy';
import { calculationCopyInput,calculationCopyResponse,calculationCopyConflict } from './calculation-copy-contract';
import { createReservation, listPlanningReservations, listReservations, readReservationPeriod, rescheduleReservation, setReservation } from './stock';
import { confirmReservationBatch,previewReservationBatch } from './reservation-batch';
import { StockMinimumConflict } from './stock-minimums';
import { StockCountConflict } from './stock-counts';
import { registerStockRoutes } from './api-stock-routes';
import { ReservationBatchConflict, reservationBatchConflictResponse, reservationBatchInput, reservationBatchPreviewResponse, reservationBatchResponse } from './reservation-batch-contract';
import { habenOfferSyncConflict, pullContacts, syncContact, syncOffer } from './haben';
import { confirmHabenOffer, habenOfferConfirmation, habenOfferTransferStatus, habenOfferTransferView, retryHabenOffer } from './haben-offer-drafts';
import { conversations, downloadAttachment, linkTicket, reviewOutgoing, send, unlinkTicket } from './zammad';
import { createTicket, ticketCreationStatus } from './zammad-ticket-creation';
import { registerIntegrationRoutes } from './api-integration-routes';
import { readJson } from './request-body';
import { activityCategory,activityCursor,listProjectActivity,listProjectHistory,timelineCursor } from './project-history';
import { CalculationFieldsConflict,deleteCalculationLine,saveCalculationLine } from './calculation-line-history';
import { calculationFieldsConflictResponse,calculationLinePatch } from './calculation-field-contract';
import { checkedManualCostInput, checkedManualCostResponse, controllingAmountFormat, controllingResponse } from './contracts';
import { saveCheckedManualCost } from './manual-cost';
import { checkedCostBatch, costImportConflictResponse, costImportPreviewInput, costImportResponse, costListHabenLinks, costListResponse } from './contracts';
import { CostImportConflict, costImportPreview, importCheckedCosts } from './core';
import { contactFieldConflictResponse, contactPatch, locationNameConflictResponse, locationPatch } from './contracts';
import { ContactFieldConflict, editContact, LocationNameConflict, renameLocation, TaskFieldConflict } from './core';
type Context = { actor: Actor; sessionId?:string; path: string[]; limit: number; offset: number; requestKey?:string; query: Query; searchParams:URLSearchParams; signal:AbortSignal };
type Operation = {
  method: string;
  path: string;
  summary: string;
  run: (context: Context, input: unknown) => Promise<unknown>;
  input?: z.ZodType;
  response?: z.ZodType;
  conflictResponse?: z.ZodType;
  successStatus?: 200;
  fileResponse?: boolean;
  notFound?: string;
  keyed?: boolean;
  expectAccount?: boolean;
  adminSession?: boolean;
  browserSession?: boolean;
  accountAccess?: 'shared' | 'exclusive';
  pageOrder?: string;
  queryParameters?: Record<string,z.ZodType>;
};
const operations: Operation[] = [];
const requestKeySchema=z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/).optional();
const movementCursor=listCursor.describe(
  'Optionale Fortsetzung nach Buchungszeitpunkt absteigend und ID aufsteigend. Mit start beginnen, dann die letzte Bewegungs-ID als cursor senden. offset muss 0 bleiben. Unbekannte Bewegungs-IDs ergeben HTTP 400.',
);

function get(path: string, summary: string, run: (context: Context) => Promise<unknown>, options: Pick<Operation,'adminSession'|'pageOrder'|'response'|'fileResponse'|'queryParameters'|'notFound'> = {}) {
  operations.push({ method: 'GET', path, summary, run, ...options });
}

function action<T>(method: 'POST'|'PATCH', path: string, summary: string, input: z.ZodType<T>, run: (context: Context, input: T) => Promise<unknown>, options: Pick<Operation,'keyed'|'expectAccount'|'adminSession'|'browserSession'|'accountAccess'|'response'|'conflictResponse'|'successStatus'|'notFound'> = {}) {
  operations.push({ method,path,summary,input,...options,run:(context,value)=>run(context,input.parse(value)) });
}

for (const name of Object.keys(schemas) as Collection[]) {
  const schema = schemas[name];
  const path = `/${name}`;
  const response = name==='projects' ? projectResponse : name==='tasks' ? taskResponse : undefined;
  const listEntry = name==='contacts' ? contactListEntry : name==='lines' ? calculationLineListEntry : response;
  const supportsCursor=name==='contacts' || name==='projects' || name==='lines' || name==='items' || name==='locations';
  get(path,'Einträge auflisten',context=>supportsCursor ? listWithCursor(name,context) : listCore(name,context.limit,context.offset),{
    pageOrder:name==='lines' ? 'Art, Name, ID ohne cursor' : supportsCursor ? 'Name, ID ohne cursor' : 'Name, ID',
    response:listEntry ? z.array(listEntry) : undefined,
    queryParameters:name==='lines' ? {cursor:listCursor,project_id:lineProjectFilter} : supportsCursor ? {cursor:listCursor} : undefined,
    notFound:name==='lines' ? 'Projekt nicht gefunden.' : undefined,
  });
  get(`${path}/{id}`,'Eintrag lesen',({path})=>getCore(name,path[1]),{response});
  if(name!=='projects' && name!=='contacts' && name!=='tasks' && name!=='lines') action('POST',path,'Eintrag anlegen',schema,(context,input)=>saveCore(name,input));
  if(name==='items') action('PATCH',`${path}/{id}`,'Eintrag ändern',schema.partial(),({path},input)=>saveCore(name,input,path[1]));
}
action('POST','/tasks','Kanban-Karte anlegen',schemas.tasks,({actor,requestKey},input)=>
  createTask(input,requestKey ? {actorId:actor.id,key:requestKey} : undefined),{keyed:true,expectAccount:true,response:taskResponse});
action('PATCH','/tasks/{id}','Kanban-Karte ändern',taskPatch,({path},{expected_fields,...fields})=>
  saveCore('tasks',fields,path[1],expected_fields),{response:taskResponse,conflictResponse:taskFieldConflictResponse.or(z.strictObject({error:z.string()}))});
action('PATCH','/contacts/{id}','Kontakt ändern',contactPatch,({path},{expected_fields,...fields})=>
  editContact(path[1],fields,expected_fields),{response:contactListEntry,conflictResponse:contactFieldConflictResponse});
action('PATCH','/locations/{id}','Lagerort umbenennen',locationPatch,({path},input)=>
  renameLocation(path[1],input.name,input.expected_name),
{conflictResponse:locationNameConflictResponse.or(z.strictObject({error:z.string()}))});
action('POST','/projects','Projekt anlegen',projectCreationInput,({actor,requestKey},input)=>
  createProjectWithPreparation(input,actor.id,requestKey),{keyed:true,expectAccount:true,response:projectResponse,
  conflictResponse:projectPreparationConflict,notFound:'Das Quellprojekt wurde nicht gefunden.'});
action('PATCH','/projects/{id}','Projekt ändern',projectPatch,({path},{expected_fields,...fields})=>
  editProject(path[1],fields,expected_fields),{response:projectResponse,
  conflictResponse:projectFieldConflictResponse.or(z.strictObject({error:z.string()})),notFound:'Projekt nicht gefunden.'});
action('POST','/contacts','Kontakt anlegen',schemas.contacts,({actor,requestKey},input)=>
  createContact(input,requestKey ? {actorId:actor.id,key:requestKey} : undefined),{keyed:true,expectAccount:true});
action('POST','/lines','Eintrag anlegen',schemas.lines,({actor},input)=>saveCalculationLine(actor.id,input));
action('PATCH','/lines/{id}','Eintrag ändern',calculationLinePatch,({actor,path},{expected_fields,...fields})=>
  saveCalculationLine(actor.id,fields,path[1],expected_fields),{conflictResponse:calculationFieldsConflictResponse});
operations.push({method:'DELETE',path:'/lines/{id}',summary:'Kalkulationsposition entfernen',
  run:({actor,path})=>deleteCalculationLine(path[1],actor.id)});
get('/me','Aktuelles Konto',async ({actor})=>actor);
action('PATCH','/me/password','Eigenes Passwort ändern',passwordChangeInput,
  ({actor,sessionId,query},input)=>{
    if (!sessionId) throw new DeskError(403,'Eine Browsersitzung ist erforderlich.');
    return changePassword(query,actor.id,sessionId,input);
  },{browserSession:true,accountAccess:'exclusive'});
export type IntegrationRouteRegistration = { get: typeof get; action: typeof action };
registerIntegrationRoutes({ get, action });
get('/users','Team auflisten',()=>rows(db,'SELECT id,name,role,blocked FROM users ORDER BY name,id'));
action('POST','/users','Teamkonto anlegen',accountInput,({actor},input)=>{
  requireAdmin(actor);
  return createAccount(input);
},{adminSession:true});
action('PATCH','/users/{id}/access','Teamkonto sperren oder freigeben',accountAccessInput,({actor,path,query},input)=>{
  requireAdmin(actor);
  return changeAccountAccess(query,path[1],input.blocked);
},{adminSession:true,accountAccess:'exclusive'});
get('/tokens','API-Tokens auflisten',({actor})=>{
  requireAdmin(actor);
  return rows(db,'SELECT id,label,scope,created_at FROM api_tokens ORDER BY created_at DESC');
},{adminSession:true});
action('POST','/tokens','API-Token erzeugen',tokenInput,({actor,query},input)=>createToken(actor,input,query),
  {adminSession:true,accountAccess:'shared'});
operations.push({ method:'DELETE', path:'/tokens/{id}', summary:'API-Token widerrufen', adminSession:true, async run({ actor,path }) {
  requireAdmin(actor);
  return required(await first(db,'DELETE FROM api_tokens WHERE id=$1 RETURNING id',[path[1]]));
}});
action('PATCH','/projects/{id}/stage','Projektstatus ändern',projectStage,({actor,path},input)=>
  changeStage(path[1],input.stage,actor.id,input.expected_stage),
  {conflictResponse:projectStageConflictResponse.or(z.strictObject({error:z.string()}))});
get('/tasks/kanban','Aufgaben mit Kanban-Positionen aus einem Datenstand laden',()=>listKanbanTasks(),{response:z.array(kanbanTaskResponse)});
action('PATCH','/projects/{id}/kanban/{taskId}','Kanban-Karte vor eine Zielkarte oder ans Spaltenende verschieben',kanbanMove,
  ({path},input)=>moveKanbanTask(path[1],path[3],input.status,input.before_task_id,input.expected_status),
  {response:kanbanMoveResponse,conflictResponse:kanbanMoveConflictResponse});
action('POST','/projects/{id}/kanban/checklist','Aufgabentitel als Checkliste übernehmen',kanbanChecklistInput,
  ({actor,path,requestKey},input)=>copyKanbanChecklist(path[1],input,requestKey ? {actorId:actor.id,key:requestKey} : undefined),
  {keyed:true,expectAccount:true,response:kanbanChecklistResponse,conflictResponse:kanbanChecklistConflict});
get('/projects/{id}/history','Projektverlauf abrufen',async ({path,limit,offset})=>{
  await getProject(path[1]);
  return listProjectHistory(path[1],limit,offset);
},{pageOrder:'Zeitpunkt absteigend, Ereignisart, ID',response:projectHistoryResponse});
get('/projects/{id}/timeline','Projektverlauf einschließlich Terminänderungen abrufen',async context=>{
  const projectId=id.parse(context.path[1]);
  const cursor=readListCursor(context,timelineCursor);
  await getProject(projectId);
  return listProjectHistory(projectId,context.limit,context.offset,true,cursor);
},{pageOrder:'Zeitpunkt absteigend, Ereignisart, ID',queryParameters:{cursor:timelineCursor},response:projectTimelineResponse});
get('/projects/{id}/activity','Projektverlauf einschließlich Kalkulationsänderungen abrufen',async context=>{
  const projectId=id.parse(context.path[1]);
  const cursor=readListCursor(context,activityCursor);
  const category=activityCategory.parse(context.searchParams.get('category') ?? undefined);
  await getProject(projectId);
  return listProjectActivity(projectId,context.limit,context.offset,cursor,category);
},{pageOrder:'Zeitpunkt absteigend, Ereignisart, ID',queryParameters:{cursor:activityCursor,category:activityCategory},response:projectActivityResponse});
get('/projects/{id}/controlling','Plan- und Ist-Kosten',({path,searchParams})=>
  controlling(path[1],controllingAmountFormat.parse(searchParams.get('amount_format') ?? undefined)==='exact'),{
  queryParameters:{amount_format:controllingAmountFormat},response:controllingResponse,notFound:'Projekt nicht gefunden.',
});
action('POST','/projects/{id}/costs','Manuelle Ist-Kosten im Projekt speichern',projectCostInput,
  ({path},input)=>saveManualCost(id.parse(path[1]),input));
action('POST','/projects/{id}/calculation/copy','Ausgewählte Kalkulationspositionen übernehmen',calculationCopyInput,
  ({actor,path,requestKey},input)=>copyCalculationLines(id.parse(path[1]),input,actor.id,requestKey),
  {keyed:true,expectAccount:true,response:calculationCopyResponse,conflictResponse:calculationCopyConflict});
get('/projects/{id}/offer-positions','Verkaufspositionen für das Angebot',async ({path})=>{
  await getProject(path[1]);
  return rows(db,"SELECT name,quantity,unit_cents FROM lines WHERE project_id=$1 AND kind='sell' ORDER BY id",[path[1]]);
});
get('/reservations','Reservierungen auflisten',context=>listReservations(context.limit,context.offset,readListCursor(context),
  reservationMovementHistory.parse(context.searchParams.get('include') ?? undefined)==='movement-history'),{
  pageOrder:'Startzeit, bei gleichem Start Personal vor Geräten und Material, ID ohne cursor',
  queryParameters:{cursor:listCursor,include:reservationMovementHistory},
  response:reservationListResponse,
});
get('/planning/reservations','Offene Reservierungen im Zeitfenster lesen',context=>{
  const {searchParams,limit,offset}=context;
  const {from,to}=planningRange.parse(Object.fromEntries(searchParams));
  return listPlanningReservations(from,to,limit,offset,readListCursor(context));
},{pageOrder:'Startzeit, ID ohne cursor',queryParameters:{...planningRange.shape,cursor:listCursor},response:planningResponse});
action('POST','/reservations','Ressource vormerken',reservationInput,({actor,requestKey},input)=>
  createReservation(input,requestKey ? {actorId:actor.id,key:requestKey} : undefined),{keyed:true});
action('PATCH','/reservations/{id}','Reservierung festlegen oder freigeben',reservationStatus,({actor,path},input)=>setReservation(path[1],input.status,actor.id));
action('POST','/projects/{id}/reservations/confirm','Vormerkungen gemeinsam fest reservieren',reservationBatchInput,
  ({actor,path,requestKey,query},input)=>confirmReservationBatch(query,id.parse(path[1]),input,actor.id,requestKey),
  {keyed:true,expectAccount:true,accountAccess:'shared',successStatus:200,response:reservationBatchResponse,conflictResponse:reservationBatchConflictResponse});
action('POST','/projects/{id}/reservations/preview','Verfügbarkeit einer Sammelbuchung vorab prüfen',reservationBatchInput,
  ({path,query},input)=>previewReservationBatch(query,id.parse(path[1]),input),
  {expectAccount:true,accountAccess:'shared',successStatus:200,response:reservationBatchPreviewResponse,conflictResponse:reservationBatchConflictResponse});
get('/reservations/{id}/period','Reservierungszeitraum und Revision lesen',
  ({path})=>readReservationPeriod(id.parse(path[1])),{response:reservationPeriodResponse});
action('PATCH','/reservations/{id}/period','Zeitraum einer künftigen Reservierung ändern',reservationPeriodInput,
  ({actor,path},input)=>rescheduleReservation(id.parse(path[1]),input,actor.id),{response:reservationPeriodResponse});
export type StockRouteRegistration={
  get:typeof get;action:typeof action;readListCursor:typeof readListCursor;movementCursor:typeof movementCursor;
};
registerStockRoutes({get,action,readListCursor,movementCursor});
const costProjectFilter=id.optional().describe('Ist-Kosten auf ein vorhandenes Projekt begrenzen. Unbekannte Projekt-IDs ergeben HTTP 404.');
get('/costs','Ist-Kosten und offene Zuordnungen',context=>listCosts({
  limit:context.limit,offset:context.offset,cursor:readListCursor(context),
  projectId:costProjectFilter.parse(context.searchParams.get('project_id') ?? undefined),
  includeHabenLinks:costListHabenLinks.parse(context.searchParams.get('include') ?? undefined)==='haben-links',
}),{
  pageOrder:'Nicht zugeordnete Kosten zuerst, Name, ID ohne cursor',
  queryParameters:{cursor:listCursor,include:costListHabenLinks,project_id:costProjectFilter},
  response:costListResponse,notFound:'Projekt nicht gefunden.',
});
action('POST','/costs','Ist-Kosten übernehmen',costBatch,(context,input)=>importCosts(input.entries));
action('POST','/costs/import/preview','Belegstand für die Importvorschau lesen',costImportPreviewInput,
  ({query},input)=>costImportPreview(query,input.entries),{response:costImportResponse,successStatus:200});
action('POST','/costs/import/checked','Geprüfte Ist-Kosten übernehmen',checkedCostBatch,
  (context,input)=>importCheckedCosts(input.entries),
  {response:costImportResponse,conflictResponse:costImportConflictResponse.or(z.strictObject({error:z.string()}))});
action('POST','/costs/manual','Manuellen Ist-Kosten-Beleg speichern',manualCostInput,
  (_,input)=>saveManualCost(input.project_id,input,
    'Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ändere die Projektzuordnung in der Zeile des vorhandenen Belegs.'));
action('PATCH','/costs/manual/checked','Manuellen Beleg anlegen oder die geprüfte Korrektur anwenden',checkedManualCostInput,
  (_,input)=>saveCheckedManualCost(input),{response:checkedManualCostResponse});
action('PATCH','/costs/{id}','Ist-Kosten einem Projekt zuordnen',costAssignment,
  ({path},input)=>assignCost(path[1],input.project_id,input.expected_assignment),
  {conflictResponse:costAssignmentConflictResponse.or(z.strictObject({error:z.string()}))});
action('POST','/haben/contacts/import','Neue Haben-Kontakte importieren',z.strictObject({}),()=>pullContacts());
action('POST','/contacts/{id}/haben','Kontakt mit Haben abgleichen',habenContactInput,({path},input)=>syncContact(path[1],input),
  {response:habenContactResponse});
action('POST','/projects/{id}/haben-offer','Haben-Angebot verknüpfen oder aktualisieren',habenOfferInput.partial(),
  ({actor,path},input)=>syncOffer(path[1],input.id,actor.id),{conflictResponse:habenOfferSyncConflict});
get('/projects/{id}/haben-offer-draft','Übergabe eines Haben-Angebotsentwurfs lesen',
  ({path})=>habenOfferTransferStatus(id.parse(path[1])),{response:habenOfferTransferView});
action('POST','/projects/{id}/haben-offer-draft','Bestätigte Verkaufspositionen an Haben übergeben',habenOfferConfirmation,
  ({path},input)=>confirmHabenOffer(id.parse(path[1]),input),{response:habenOfferTransferView});
action('POST','/projects/{id}/haben-offer-draft/retry','Haben-Angebotsentwurf erneut abgleichen',z.strictObject({}),
  ({path})=>retryHabenOffer(id.parse(path[1])),{response:habenOfferTransferView});
get('/projects/{id}/zammad','Ticket, Verlauf und Desk-Sendeversuche',({path})=>conversations(path[1]),{response:zammadConversationResponse});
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

const limitBounds = {minimum:1,maximum:200,default:100};
const offsetBounds = {minimum:0,maximum:1_000_000,default:0};
const pageSchema = z.object({
  limit:z.coerce.number().int().min(limitBounds.minimum).max(limitBounds.maximum).default(limitBounds.default),
  offset:z.coerce.number().int().min(offsetBounds.minimum).max(offsetBounds.maximum).default(offsetBounds.default),
});
const headers = { 'Cache-Control':'no-store','X-Content-Type-Options':'nosniff' };
const json = (value: unknown, status = 200, extra: Record<string,string> = {}) =>
  Response.json(value,{ status,headers:{ ...headers,...extra } });

function match(template: string, path: string[]) {
  const parts = template.slice(1).split('/');
  return parts.length === path.length && parts.every((part,index)=>
    part.startsWith('{') ? id.safeParse(path[index]).success : part === path[index]);
}

export async function handle(request: Request) {
  try {
    const url = new URL(request.url);
    const path = url.pathname.slice('/api/v1/'.length).split('/');
    if (request.method === 'GET' && url.pathname === '/api/v1/openapi.json') return json(openApi());
    if (request.method === 'GET' && url.pathname === '/api/v1/ready') {
      const ready = await databaseReady();
      return json({ready},ready?200:503);
    }
    protectOrigin(request);
    if (request.method === 'POST' && ['/api/v1/login','/api/v1/logout'].includes(url.pathname)) {
      const cookies = url.pathname === '/api/v1/login'
        ? await login(loginInput.parse(await readJson(request)),request)
        : await logout(request);
      const response = json({ok:true});
      for (const cookie of cookies.getSetCookie()) response.headers.append('Set-Cookie',cookie);
      return response;
    }
    const route = operations.find((operation)=>operation.method === request.method && match(operation.path,path));
    async function dispatch(query: Query, body?: () => unknown) {
      const {actor,sessionId} = await authenticate(request,query);
      if (!route) throw new DeskError(404,'API-Endpunkt nicht gefunden.');
      const expectedAccount=route.expectAccount ? request.headers.get(expectedAccountHeader) : null;
      if(expectedAccount!==null && id.parse(expectedAccount).toLowerCase()!==actor.id) {
        throw new DeskError(403,'Das angemeldete Konto hat gewechselt. Melde dich mit dem ursprünglichen Konto an.');
      }
      const pagination = pageSchema.parse(Object.fromEntries(url.searchParams));
      const requestKey=route.keyed ? requestKeySchema.parse(request.headers.get(requestKeyHeader) ?? undefined) : undefined;
      const input=route.input ? (body ? body() : await readJson(request)) : undefined;
      const result = await route.run({actor,sessionId,path,...pagination,requestKey,query,searchParams:url.searchParams,signal:request.signal},input);
      return result instanceof Response ? result : json(result,route.successStatus ?? (route.method === 'POST' ? 201 : 200));
    }
    if (!route?.accountAccess) return await dispatch(db);
    // Read the body before taking the lock, but report authentication errors first.
    const body = await readJson(request).then(value=>()=>value, error=>()=>{throw error;});
    return await withAccountAccess(route.accountAccess, query=>dispatch(query,body));
  } catch (error) {
    if(error instanceof CostImportConflict) return json({
      error:error.message,code:error.code,source:error.source,reference:error.reference,current_document:error.current,
    },error.status);
    if(error instanceof CostAssignmentConflict) return json({
      error:error.message,code:error.code,current_assignment:error.current,
    },error.status);
    if(error instanceof StockMinimumConflict || error instanceof StockCountConflict) return json({
      error:error.message,code:error.code,current:error.current,
    },error.status);
    if(error instanceof LocationNameConflict) return json({
      error:error.message,code:error.code,current_name:error.currentName,
    },error.status);
    if(error instanceof ContactFieldConflict || error instanceof TaskFieldConflict || error instanceof ProjectFieldConflict || error instanceof CalculationFieldsConflict) return json({
      error:error.message,code:error.code,current_fields:error.currentFields,
    },error.status);
    if(error instanceof ProjectStageConflict) return json({
      error:error.message,code:error.code,current_stage:error.currentStage,
    },error.status);
    if(error instanceof ReservationBatchConflict) return json({
      error:error.message,code:error.code,reservation_id:error.reservationId,reason:error.reason,
    },error.status);
    if (error instanceof DeskError) return json({ error:error.message, ...(error.code ? {code:error.code} : {}) },error.status);
    if (error instanceof z.ZodError) return json({ error:error.issues.map((issue)=>`${issue.path.join('.') || 'Eingabe'}: ${issue.message}`).join('; '),code:'invalid_input' },400);
    const databaseError = error as { errno?:string; code?:string; constraint?:string };
    const sqlState = databaseError.errno ?? databaseError.code;
    if (sqlState === '23505' && databaseError.constraint === 'project_cost_center_idx') {
      return json({error:'Diese Kostenstelle ist bereits einem Projekt zugeordnet.'},409);
    }
    if (sqlState === '23505') return json({error:'Dieser Wert oder diese Zuordnung ist bereits vorhanden.'},409);
    if (sqlState === '23503' || sqlState === '23514') return json({error:'Unzulässige Zuordnung oder ungültiger Wert.'},409);
    console.error('Desk API:', error instanceof Error ? error.name : 'Unbekannter Fehler', databaseError.code ?? '');
    return json({error:'Interner Fehler.'},500);
  }
}

function openApi() {
  const paths: Record<string,Record<string,unknown>> = {
    '/ready':{get:{summary:'Bereitschaft des Dienstes',security:[],
      description:'Prüft PostgreSQL und den exakten Migrationsstand des Builds.',
      responses:{200:{description:'Bereit'},503:{description:'Nicht bereit'}}}},
  };
  const sessions=[{secureSession:[]},{session:[]}];
  for (const op of operations) {
    const pathParameters = [...op.path.matchAll(/\{(\w+)\}/g)]
      .map(([,name])=>({name,in:'path',required:true,schema:{type:'string',format:'uuid'}}));
    const pageParameters = op.pageOrder ? [
      {name:'limit',in:'query',description:'Höchstzahl der Einträge pro Seite.',schema:{type:'integer',...limitBounds}},
      {name:'offset',in:'query',description:'Anzahl der zu überspringenden Einträge.',schema:{type:'integer',...offsetBounds}},
    ] : [];
    (paths[op.path] ??= {})[op.method.toLowerCase()] = {
      summary:op.summary,
      security:op.adminSession || op.browserSession ? sessions : [...sessions,{token:[]}],
      ...(op.adminSession ? {description:'Diese Aktion erfordert eine Sitzung mit der Rolle Administration.'} : {}),
      ...(op.browserSession ? {description:'Diese Aktion erfordert eine Browsersitzung und betrifft nur das eigene Konto.'} : {}),
      ...(op.pageOrder ? {description:`Reihenfolge (${op.pageOrder}). Eine Seite mit weniger Einträgen als limit oder eine leere Seite beendet die Abfrage. Liegt der nächste offset über der Obergrenze, endet der Offset-Abruf möglicherweise vor dem Listenende. Änderungen zwischen Seiten können beim Offset-Abruf Einträge verschieben.`} : {}),
      parameters:[
        ...pathParameters,
        ...Object.entries(op.queryParameters ?? {}).map(([name,schema])=>({
          name,in:'query',required:!schema.safeParse(undefined).success,schema:z.toJSONSchema(schema,{target:'draft-2020-12'}),
        })),
        ...pageParameters,
        ...(op.keyed ? [{name:requestKeyHeader,in:'header',required:false,schema:z.toJSONSchema(requestKeySchema.unwrap()),
          description:'Für Wiederholungen derselben Eingabe beibehalten. Ein Schlüssel gilt pro Konto und Endpunkt. Desk liefert die ursprüngliche Antwort. Andere gültige Angaben ergeben HTTP 409, wenn sie sich nach der Normalisierung unterscheiden. Ein ungültiger Request-Body ergibt HTTP 400.'}] : []),
        ...(op.expectAccount ? [{name:expectedAccountHeader,in:'header',required:false,schema:z.toJSONSchema(id),
          description:'Erwartete Konto-ID. Bei einem anderen angemeldeten Konto wird die Aktion mit HTTP 403 abgewiesen.'}] : []),
      ],
      ...(op.input ? { requestBody:{ required:true,content:{'application/json':{schema:z.toJSONSchema(op.input,{target:'draft-2020-12',io:'input'})}} } } : {}),
      responses:{ [op.successStatus ?? (op.method === 'POST' ? 201 : 200)]:{
        description:'Erfolg',
        ...(op.response ? {content:{'application/json':{schema:z.toJSONSchema(op.response,{target:'draft-2020-12',io:'output'})}}} : {}),
        ...(op.fileResponse ? {content:{'application/octet-stream':{schema:{type:'string',format:'binary'}}}} : {}),
      }, 400:{description:'Ungültige Eingabe'},
        401:{description:'Anmeldung erforderlich'},403:{description:'Zugriff verweigert'},
        ...(op.fileResponse || op.notFound ? {404:{description:op.notFound ?? 'Anhang im verknüpften Ticket nicht verfügbar'}} : {}),
        409:{description:'Konflikt',
          ...(op.conflictResponse ? {content:{'application/json':{schema:z.toJSONSchema(op.conflictResponse,{target:'draft-2020-12'})}}} : {})} },
    };
  }
  return { openapi:'3.1.0',info:{title:'Desk API',version:'1.0.0'},servers:[{url:'/api/v1'}],paths,
    components:{securitySchemes:{token:{type:'http',scheme:'bearer',
      description:'Ein Lese-Token erlaubt Lesezugriffe. Schreibzugriffe erfordern ein Schreib-Token.'},
      session:{type:'apiKey',in:'cookie',name:'desk-auth.session_token'},
      secureSession:{type:'apiKey',in:'cookie',name:'__Secure-desk-auth.session_token'},
    }} };
}
