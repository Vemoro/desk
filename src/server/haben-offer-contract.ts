import { z } from 'zod';
import { habenOfferStatus } from './contracts';
import { DeskError, required } from './errors';
import type { OfferSnapshot } from './haben-offer-transfers';
import { RemoteError, type integration } from './remote';

type Haben = ReturnType<typeof integration>;
type Result = Awaited<ReturnType<Haben['requestJson']>>;
const stringSchema = z.object({type:z.literal('string')});
const jsonSchemaReference = (name:string) => z.object({
  content:z.object({'application/json':z.object({schema:z.object({$ref:z.literal('#/components/schemas/'+name)})})}),
});
const contract = z.object({
  paths:z.object({'/angebote':z.object({post:z.object({
    requestBody:jsonSchemaReference('QuoteDraftCreate'),
    responses:z.object({'200':jsonSchemaReference('Quote'),'201':jsonSchemaReference('Quote')}),
  })})}),
  components:z.object({schemas:z.object({QuoteDraftCreate:z.object({properties:z.object({
    externalSource:stringSchema,externalId:stringSchema,
  })})})}),
});

export async function requireHabenOfferContract(haben:Haben) {
  const document=await haben.request('/openapi.json');
  if (!contract.safeParse(document).success) {
    throw new DeskError(409,'Diese Haben-Version unterstützt die sichere Übergabe von Angebotsentwürfen nicht.');
  }
}

const offerIdentity=z.object({id:z.uuid(),externalSource:z.literal('desk'),externalId:z.string()});
const offerLine=z.object({
  description:z.string(),quantity:z.number().int(),unit:z.string(),unitPrice:z.number().int(),taxRate:z.number().int(),
  kind:z.null(),net:z.number().int(),heading:z.string(),detail:z.string(),itemNumber:z.string(),
  arbeitskosten:z.boolean(),subtotalAfter:z.boolean(),hidePrice:z.boolean(),
});
const offerDetails=z.object({
  status:z.enum(['draft','final']),listStatus:habenOfferStatus,number:z.string().nullable(),url:z.string(),
  contactId:z.uuid(),taxTreatment:z.string(),priceMode:z.literal('netto'),
  net:z.number().int(),gross:z.number().int(),lines:z.array(offerLine),
});

export function transferredOfferId(result:Result,projectId:string,expectedId?:string) {
  const parsed=offerIdentity.safeParse(result.data);
  const expectedStatus=result.status===200 || (expectedId===undefined && result.status===201);
  if (!expectedStatus || !parsed.success || parsed.data.externalId!==projectId ||
      (expectedId!==undefined && parsed.data.id!==expectedId)) {
    throw new RemoteError('Haben hat keine eindeutige Angebotsreferenz geliefert.');
  }
  return parsed.data.id;
}

export function matchingHabenOffer(result:Result,origin:string,offerId:string,snapshot:OfferSnapshot,creating:boolean) {
  const parsed=offerDetails.safeParse(result.data);
  if (!parsed.success) return;
  const offer=parsed.data;
  const url=origin+'/angebote/'+offerId;
  const location=creating && result.location ? URL.parse(result.location,origin) : undefined;
  if (offer.url!==url || (creating && location?.href!==origin+'/api/v1/angebote/'+offerId) ||
      (offer.status==='draft')!==(offer.listStatus==='entwurf') || (result.status===201 && offer.status!=='draft') ||
      offer.contactId!==snapshot.customerId || offer.taxTreatment!==snapshot.taxTreatment ||
      offer.net!==snapshot.net || offer.gross!==snapshot.gross || offer.lines.length!==snapshot.lines.length) return;
  if (!offer.lines.every((line,index)=>{
    const expected=required(snapshot.lines[index]);
    return line.description===expected.description && line.quantity===expected.quantity && line.unit===expected.unit &&
      line.unitPrice===expected.unitPrice && line.taxRate===expected.taxRate &&
      line.net===expected.quantity/1000*expected.unitPrice && !line.heading && !line.detail && !line.itemNumber &&
      !line.arbeitskosten && !line.subtotalAfter && !line.hidePrice;
  })) return;
  return {status:offer.listStatus,url,number:offer.number};
}
