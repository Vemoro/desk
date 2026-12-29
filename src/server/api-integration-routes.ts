import type { IntegrationRouteRegistration } from './api';
import { requireAdmin } from './auth';
import { zammadLinkInput } from './contracts';
import { previewHabenCosts } from './haben-cost-preview';
import { habenCostPreviewInput, habenCostPreviewResponse } from './haben-cost-preview-contract';
import { integrationStatus } from './remote';
import { checkZammadConnection } from './zammad';

export function registerIntegrationRoutes({ get, action }: IntegrationRouteRegistration) {
  get('/integrations','Konfigurierte Integrationen',async()=>integrationStatus());
  action('POST','/integrations/zammad/check','Zammad-Verbindung mit einem bestehenden Ticket prüfen (Administratorsitzung)',
    zammadLinkInput,({actor},input)=>{
      requireAdmin(actor);
      return checkZammadConnection(input.id);
    },{adminSession:true});
  action('POST','/integrations/haben/costs/preview','Gebuchte Haben-Ist-Kosten als Vorschau lesen',
    habenCostPreviewInput,({actor,query,signal},input)=>{
      requireAdmin(actor);
      return previewHabenCosts(query,input,signal);
    },{adminSession:true,response:habenCostPreviewResponse,successStatus:200});
}
