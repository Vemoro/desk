import { z } from 'zod';
import type { IntegrationRouteRegistration } from './api';
import { requireAdmin } from './auth';
import { id, zammadLinkInput } from './contracts';
import { first } from './db';
import { DeskError, required } from './errors';
import { handleHabenCostDay } from './haben-cost-day';
import { habenCostDayInput, habenCostDayResponse } from './haben-cost-day-contract';
import { confirmHabenCosts, previewHabenCosts } from './haben-cost-import';
import { habenCostConfirmInput, habenCostConfirmResponse, habenCostLine, habenCostPreviewInput, habenCostPreviewResponse } from './haben-cost-preview-contract';
import { assignHabenCostGroup, readHabenCostAssignmentGroup } from './haben-cost-group-assignment';
import { habenCostAssignmentGroup, habenCostGroupAssignment, habenCostGroupAssignmentConflict } from './haben-cost-group-contract';
import { integrationStatus } from './remote';
import { checkZammadConnection } from './zammad';

export function registerIntegrationRoutes({ get, action }: IntegrationRouteRegistration) {
  get('/costs/unassigned-count','Anzahl der Ist-Kosten ohne Projektzuordnung',
    ({query})=>first<{count:number}>(query,'SELECT COUNT(*)::float8 AS count FROM costs WHERE project_id IS NULL'),
    {response:z.object({count:z.number().int().nonnegative()})});
  get('/integrations','Konfigurierte Integrationen',async()=>integrationStatus());
  action('POST','/integrations/zammad/check','Zammad-Verbindung mit einem bestehenden Ticket prüfen (Administratorsitzung)',
    zammadLinkInput,({actor},input)=>{
      requireAdmin(actor);
      return checkZammadConnection(input.id);
    },{adminSession:true});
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
  action('POST','/integrations/haben/costs/day','Einen Haben-Buchungstag schrittweise prüfen und gemeinsam übernehmen',
    habenCostDayInput,({actor,sessionId,signal},input)=>{
      requireAdmin(actor);
      if (!sessionId) throw new DeskError(403,'Eine Administratorsitzung ist erforderlich.');
      return handleHabenCostDay(input,{accountId:actor.id,sessionId},signal);
    },{adminSession:true,response:habenCostDayResponse,successStatus:200});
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
