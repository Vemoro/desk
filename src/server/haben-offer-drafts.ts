import { z } from 'zod';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';
import { habenContactOriginProblem, requireHabenContactOrigin } from './haben-contact-origin';
import { matchingHabenOffer, requireHabenOfferContract, transferredOfferId } from './haben-offer-contract';
import { habenOfferPositionDetails, habenOfferTaxTreatment, prepareHabenOfferPositions } from './haben-offer-positions';
import {
  claimOfferRetry, linkTransferredOffer, readOfferTransfer, rejectOfferAttempt, rememberHabenOffer,
  saveOfferConfirmation, withOfferTransferLock,
} from './haben-offer-transfers';
import { integration, integrationStatus, RemoteError } from './remote';
import { schemas } from './contracts';

const position = schemas.lines.pick({name:true,quantity:true,unit_cents:true});
export const habenOfferConfirmation = z.strictObject({
  customerId:z.uuid(),
  origin:z.url().max(500),
  taxTreatment:habenOfferTaxTreatment,
  positions:z.array(position.extend(habenOfferPositionDetails.shape)).min(1).max(200),
});

export const habenOfferTransferView=z.strictObject({
  state:z.enum(['ready','disabled','rejected','pending','review','linked','missing']),
  customerId:z.uuid().nullable(),
  taxTreatment:habenOfferTaxTreatment.nullable(),
  origin:z.string().nullable(),
  url:z.string().nullable(),
  retryBlocker:z.enum(['notConfigured','differentOrigin']).nullable(),
  customerOriginProblem:z.string().nullable(),
  confirmedPositions:z.array(z.object({
    description:z.string(),quantity:z.number().int(),unit:z.string(),unitPrice:z.number().int(),taxRate:z.number().int(),
  })),
});

type Confirmation=z.infer<typeof habenOfferConfirmation>;
type View=z.infer<typeof habenOfferTransferView>;
type Transfer=NonNullable<Awaited<ReturnType<typeof readOfferTransfer>>>;
type Haben=ReturnType<typeof integration>;
type Position=z.infer<typeof position>;
const definiteEarlyRejection=new Set([400,401,403,413,415,422,429]);

function optionalHaben() {
  return integrationStatus().haben ? integration('HABEN') : undefined;
}

function offerConfiguration(haben:Haben|undefined) {
  if (!haben) return;
  const treatment=habenOfferTaxTreatment.safeParse(process.env.HABEN_OFFER_TAX_TREATMENT);
  const confirmedOrigin=URL.parse(process.env.HABEN_OFFER_TAX_ORIGIN ?? '');
  if (!treatment.success || confirmedOrigin?.origin!==haben.origin) return;
  return {haben,treatment:treatment.data};
}

async function offerProject(query:Query,projectId:string,includePositions=false) {
  return required(await first<{
    id:string;contact_id:string;customer_id:string|null;customer_origin:string|null;
    haben_offer_id:string|null;offer_ref:string;positions:Position[];
  }>(query,`
    SELECT p.id,p.contact_id,c.haben_id AS customer_id,c.haben_origin AS customer_origin,p.haben_offer_id,p.offer_ref,
      to_jsonb(ARRAY(
        SELECT jsonb_build_object('name',l.name,'quantity',l.quantity,'unit_cents',l.unit_cents)
        FROM lines l WHERE $2 AND l.project_id=p.id AND l.kind='sell' ORDER BY l.id LIMIT 201
      )) AS positions
    FROM projects p JOIN contacts c ON c.id=p.contact_id WHERE p.id=$1
  `,[projectId,includePositions]),'Projekt nicht gefunden.');
}

export async function habenOfferTransferStatus(projectId:string):Promise<View> {
  const [project,transfer]=await Promise.all([offerProject(db,projectId),readOfferTransfer(db,projectId)]);
  const haben=optionalHaben();
  const configuration=offerConfiguration(haben);
  const includesSavedOffer=transfer?.state==='known';
  const canStart=configuration && !project.haben_offer_id && !project.offer_ref;
  let state:View['state']=canStart ? 'ready' : 'disabled';
  if (transfer?.state==='rejected' && canStart) state='rejected';
  if (transfer?.state==='pending') state='pending';
  if (includesSavedOffer) state=project.haben_offer_id===transfer.offer_id ? 'linked' : 'review';
  const usesSnapshot=transfer && ['pending','known'].includes(transfer.state);
  let retryBlocker:View['retryBlocker']=null;
  if (usesSnapshot && !haben) retryBlocker='notConfigured';
  if (usesSnapshot && haben && transfer.origin!==haben.origin) retryBlocker='differentOrigin';
  const needsCustomer=canStart && !usesSnapshot || transfer?.state==='pending' && !retryBlocker;
  const customerOriginProblem=needsCustomer && project.customer_id && haben
    ? habenContactOriginProblem(project.customer_origin,haben.origin) : null;
  return {
    state,customerId:usesSnapshot ? transfer.snapshot.customerId : project.customer_id,
    origin:usesSnapshot ? transfer.origin : configuration?.haben.origin ?? null,
    taxTreatment:usesSnapshot ? transfer.snapshot.taxTreatment : configuration?.treatment ?? null,
    url:includesSavedOffer && transfer.origin===haben?.origin ? transfer.origin+'/angebote/'+transfer.offer_id : null,
    retryBlocker,
    confirmedPositions:usesSnapshot ? transfer.snapshot.lines : [],
    customerOriginProblem,
  };
}

async function requireCurrentProject(query:Query,projectId:string,snapshot:Transfer['snapshot'],origin:string) {
  const project=await offerProject(query,projectId);
  if (project.contact_id!==snapshot.contactId || project.customer_id!==snapshot.customerId ||
      project.haben_offer_id || project.offer_ref) {
    throw new DeskError(409,'Kontakt oder Angebotsverknüpfung wurde geändert. Prüfe den Vorgang im Projekt.');
  }
  requireHabenContactOrigin(project.customer_origin,origin);
}

async function sendOffer(query:Query,projectId:string,haben:Haben,transfer:Transfer,firstAttempt:boolean) {
  const {attempt_id:attemptId,snapshot}=transfer;
  let result:Awaited<ReturnType<Haben['requestJson']>>;
  try {
    await requireCurrentProject(query,projectId,snapshot,haben.origin);
    result=await haben.requestJson('/angebote','POST',{
      externalSource:'desk',externalId:snapshot.externalId,contactId:snapshot.customerId,priceMode:'netto',lines:snapshot.lines,
    });
  } catch (error) {
    if (firstAttempt && (error instanceof RemoteError && definiteEarlyRejection.has(error.upstream ?? 0) ||
        error instanceof DeskError && error.status===409)) {
      await rejectOfferAttempt(query,projectId,attemptId);
    }
    if (error instanceof RemoteError && error.upstream===422) {
      throw new DeskError(422,'Haben hat den Entwurf abgelehnt. Prüfe die Kundenrolle und die Angebotspositionen.');
    }
    throw error;
  }
  const id=transferredOfferId(result,snapshot.externalId);
  const known=await rememberHabenOffer(query,projectId,attemptId,id);
  const matching=matchingHabenOffer(result,haben.origin,id,snapshot,true);
  if (matching) await linkTransferredOffer(query,projectId,known,matching);
}

export async function confirmHabenOffer(projectId:string,input:Confirmation) {
  const configuration=offerConfiguration(optionalHaben());
  if (!configuration) throw new DeskError(409,'Die Haben-Adresse und ihre Steuerbehandlung müssen für Angebotsentwürfe bestätigt sein.');
  const {haben,treatment}=configuration;
  if (input.origin!==haben.origin || input.taxTreatment!==treatment) {
    throw new DeskError(409,'Die Haben-Adresse oder Steuerbehandlung wurde geändert. Lade die Vorschau neu.');
  }
  await withOfferTransferLock(projectId,async query=>{
    const project=await offerProject(query,projectId,true);
    const unchanged=project.positions.length===input.positions.length && project.positions.every((saved,index)=>{
      const confirmed=required(input.positions[index]);
      return saved.name===confirmed.name && saved.quantity===confirmed.quantity && saved.unit_cents===confirmed.unit_cents;
    });
    if (!unchanged || project.customer_id!==input.customerId.toLowerCase() || project.haben_offer_id || project.offer_ref) {
      throw new DeskError(409,'Kunde, Positionen oder Angebotsverknüpfung wurden geändert. Lade die Vorschau neu.');
    }
    requireHabenContactOrigin(project.customer_origin,haben.origin);
    await requireHabenOfferContract(haben);
    const details=input.positions.map(({unit,taxRate})=>({unit,taxRate}));
    const positions=prepareHabenOfferPositions(project.positions,details,treatment);
    const confirmation=await saveOfferConfirmation(query,projectId,haben.origin,{
      ...positions,externalId:project.id,contactId:project.contact_id,customerId:project.customer_id,taxTreatment:treatment,
    });
    await sendOffer(query,projectId,haben,confirmation,true);
  });
  return habenOfferTransferStatus(projectId);
}

export async function retryHabenOffer(projectId:string):Promise<View> {
  const haben=integration('HABEN');
  const missing=await withOfferTransferLock(projectId,async query=>{
    const transfer=await claimOfferRetry(query,projectId,haben.origin);
    if (transfer.state==='known') {
      try {
        const result=await haben.requestJson('/angebote/'+transfer.offer_id);
        transferredOfferId(result,transfer.snapshot.externalId,transfer.offer_id);
      } catch (error) {
        if (error instanceof RemoteError) {
          if (error.upstream===404) return true;
          if (error.upstream===401) throw new RemoteError('Der Haben-Token ist ungültig oder abgelaufen.',401);
          if (error.upstream===403) throw new RemoteError('Der Haben-Token hat kein Leserecht für dieses Angebot.',403);
        }
        throw error;
      }
    } else {
      if (offerConfiguration(haben)?.treatment!==transfer.snapshot.taxTreatment) {
        throw new DeskError(409,'Die bestätigte Steuerbehandlung hat sich geändert. Prüfe den Vorgang in Haben.');
      }
      await requireCurrentProject(query,projectId,transfer.snapshot,haben.origin);
      await requireHabenOfferContract(haben);
      await sendOffer(query,projectId,haben,transfer,false);
    }
    return false;
  });
  const status=await habenOfferTransferStatus(projectId);
  return missing ? {...status,state:'missing',url:null} : status;
}
