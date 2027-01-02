import { z } from 'zod';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';
import { getProject, lockPlanning, type Project } from './core';
import { recordStage } from './project-history';
import { integration, integrationStatus, RemoteError } from './remote';
import { habenOfferStatus, schemas, type HabenContactRequest, type HabenContactResult } from './contracts';
import { requireHabenContactOrigin } from './haben-contact-origin';
import { lockOfferTransferUpdate, requireKnownOfferOrigin } from './haben-offer-transfers';

const offerSchema = z.object({
  id: z.uuid(), number: z.string().nullable().optional(), contactId: z.uuid().nullable().optional(),
  listStatus: habenOfferStatus,
  invoiceNumber: z.string().nullable().optional(), invoiceId: z.uuid().nullable().optional(),
});
const contactSchema = z.object({
  id:z.uuid(), name:z.string(), email:z.string(), telefon:z.string(), archived:z.boolean(),
});
const contactPage=z.object({data:z.array(contactSchema),total:z.number().int().nonnegative()});
type RemoteContact = z.infer<typeof contactSchema>;
type Fields = { name: string; email: string; phone: string };
type Local = Fields & {
  id:string; haben_id:string|null; haben_origin:string|null; haben_baseline:Fields|null; haben_export_pending:boolean;
};
const sharedFields = schemas.contacts.pick({name:true,email:true,phone:true});
const incompatibleContact = 'Name, E-Mail oder Telefon entsprechen nicht den Desk-Kontaktfeldern. Prüfe auch, ob mehrere E-Mail-Adressen eingetragen sind.';
const exportClaimed = Symbol('exportClaimed');
const rejectedCreateStatuses = new Set([400,401,403,413,415,422,429]);

const referenceConflictCode='haben_offer_reference_conflict';
export const habenOfferSyncConflict=z.strictObject({error:z.string(),code:z.literal(referenceConflictCode).optional()});

export async function syncOffer(projectId: string, offerId?: string, actorId?: string) {
  const existing = await getProject(projectId);
  const id = (offerId ?? existing.haben_offer_id)?.toLowerCase();
  if (!id) throw new DeskError(400, 'Zuerst eine Haben-Angebots-ID angeben.');
  const haben = integration('HABEN');
  await requireKnownOfferOrigin(db,projectId,id,haben.origin);
  const response = offerSchema.safeParse(await haben.request(`/angebote/${id}`));
  if (!response.success || response.data.id !== id) throw new RemoteError('Haben hat kein gültiges Angebot geliefert.');
  const offer = response.data;
  const offerReference = offer.number || id;
  const invoiceLink = offer.invoiceId ? `${haben.origin}/rechnungen/${offer.invoiceId}` : null;
  const invoiceNumber = offer.invoiceNumber?.trim() ? offer.invoiceNumber : null;
  return db.begin(async transaction=>{
    await lockOfferTransferUpdate(transaction,projectId);
    await requireKnownOfferOrigin(transaction,projectId,id,haben.origin);
    await lockPlanning(transaction);
    const current = required(await first<Project>(transaction,
      'SELECT * FROM projects WHERE id=$1 FOR UPDATE',[projectId]),'Projekt nicht gefunden.');
    // Compare the saved offer snapshots after the remote read, for refreshes and relinking alike.
    if (current.haben_offer_id !== existing.haben_offer_id ||
      JSON.stringify(current.haben_offer) !== JSON.stringify(existing.haben_offer)) {
      throw new DeskError(409,'Das Haben-Angebot wurde inzwischen abgeglichen. Bitte Projekt neu laden.');
    }
    const offerChanged = current.offer_ref!==existing.offer_ref && current.offer_ref!==offerReference;
    const invoiceChanged = invoiceNumber!==null && current.invoice_ref!==existing.invoice_ref && current.invoice_ref!==invoiceNumber;
    if (offerChanged || invoiceChanged) {
      throw new DeskError(409,'Eine Angebots- oder Rechnungsreferenz wurde während des Abgleichs geändert. Lade das Projekt neu und prüfe die Referenzen.',referenceConflictCode);
    }
    const updated = required(await first<Project>(transaction,`
      UPDATE projects SET haben_offer_id=$2,haben_offer=($3::text)::jsonb,offer_ref=$4,
        invoice_ref=COALESCE($5,invoice_ref), stage=CASE
        WHEN stage='offered' AND $6 IN ('angenommen','abgerechnet') THEN 'confirmed'
        WHEN stage='planning' AND $6<>'entwurf' THEN CASE WHEN $6 IN ('angenommen','abgerechnet') THEN 'confirmed' ELSE 'offered' END
        ELSE stage END WHERE id=$1 RETURNING *
    `,[projectId,id,JSON.stringify({
      status: offer.listStatus, url: `${haben.origin}/angebote/${id}`, invoiceLink, fetchedAt: new Date().toISOString(),
    }),offerReference,invoiceNumber,offer.listStatus]));
    if (updated.stage !== current.stage) await recordStage(transaction,projectId,actorId,current.stage,updated.stage,'haben');
    return updated;
  });
}

const fields = (value: RemoteContact): Fields => ({ name: value.name, email: value.email, phone: value.telefon });
const deskFields = ({name,email,phone}:Fields):Fields => ({name,email,phone});
const same = (left: Fields, right: Fields | null) => Boolean(right && left.name === right.name && left.email === right.email && left.phone === right.phone);
const readContact = (result: unknown, expectedId?: string) => {
  const parsed = contactSchema.safeParse(result);
  if (!parsed.success) throw new RemoteError('Ungültiger Kontakt von Haben.');
  if (expectedId && parsed.data.id.toLowerCase() !== expectedId) {
    throw new RemoteError('Die Kontakt-ID der Haben-Antwort stimmt nicht.');
  }
  if (parsed.data.archived) throw new DeskError(409, 'Dieser Haben-Kontakt ist archiviert.');
  if (!sharedFields.safeParse(fields(parsed.data)).success) throw new DeskError(409,incompatibleContact);
  return parsed.data;
};

async function lockContact(query:Query, id:string) {
  return required(await first<Local>(query, 'SELECT * FROM contacts WHERE id=$1 FOR UPDATE', [id]));
}

function lockHabenContact(query:Query, remoteId:string) {
  return query.unsafe('SELECT pg_advisory_xact_lock(hashtextextended($1::uuid::text,61277))',[remoteId]);
}

async function requireAvailableHabenContact(query:Query, remoteId:string, localId:string) {
  await lockHabenContact(query,remoteId);
  const duplicate = await first(query,'SELECT id FROM contacts WHERE haben_id=$1 AND id<>$2',[remoteId,localId]);
  if (duplicate) throw new DeskError(409, 'Dieser Haben-Kontakt gehört schon zu einem anderen Desk-Kontakt.');
}

async function storeContact(query:Query, id:string, remoteId:string, origin:string, value:Fields,
  action:'exported' | 'linked' | 'pulled' | 'pushed'):Promise<HabenContactResult> {
  await query.unsafe(`UPDATE contacts SET haben_id=$2,haben_baseline=($3::text)::jsonb,haben_export_pending=false,
    name=$4,email=$5,phone=$6,haben_origin=$7 WHERE id=$1`, [id,remoteId,JSON.stringify(value),value.name,value.email,value.phone,origin]);
  return { action };
}

async function finishContactExport(haben:ReturnType<typeof integration>, id:string):Promise<HabenContactResult> {
  return db.begin(async (transaction):Promise<HabenContactResult>=>{
    const local = await lockContact(transaction,id);
    requireHabenContactOrigin(local.haben_origin,haben.origin);
    // An explicit recovery may have linked the contact since the export was claimed.
    if (local.haben_id) return { action:'linked' };
    const clearPending = () => transaction.unsafe('UPDATE contacts SET haben_export_pending=false,haben_origin=NULL WHERE id=$1', [id]);
    const data = deskFields(local);
    if (!sharedFields.safeParse(data).success) {
      await clearPending();
      return { action:'error',message:incompatibleContact };
    }
    try {
      const remote = readContact(await haben.request('/kontakte','POST',{
        name:data.name,email:data.email,telefon:data.phone,
      }));
      await requireAvailableHabenContact(transaction,remote.id,id);
      return storeContact(transaction,id,remote.id,haben.origin,fields(remote),'exported');
    } catch (error) {
      if (error instanceof RemoteError && error.upstream && rejectedCreateStatuses.has(error.upstream)) {
        await clearPending();
        return { action:'error',message:error.message };
      }
      const reason = error instanceof DeskError ? `${error.message} ` : '';
      return { action:'error',message:`${reason}Prüfe den Export in Haben und verknüpfe die vorhandene Kontakt-ID.` };
    }
  });
}

export async function syncContact(id: string, input: HabenContactRequest):Promise<HabenContactResult> {
  const haben = integration('HABEN');
  if (input.prefer && input.expected_origin!==haben.origin) {
    throw new DeskError(409,'Vergleiche die Kontakte erneut. Die angezeigte Haben-Adresse muss bestätigt sein.');
  }
  const linkId = input.link_id?.toLowerCase();
  const prepared = await db.begin(async (transaction):Promise<HabenContactResult | typeof exportClaimed | { linkForWrite:string }> => {
    const local = await lockContact(transaction,id);
    if (local.haben_id || local.haben_export_pending) requireHabenContactOrigin(local.haben_origin,haben.origin);
    const data = deskFields(local);
    if (linkId && local.haben_id && linkId !== local.haben_id) throw new DeskError(409, 'Dieser Kontakt ist bereits verknüpft.');
    const linked = local.haben_id ?? linkId;
    if (!linked) {
      if (local.haben_export_pending) throw new DeskError(409, 'Vorherigen Export in Haben prüfen und vorhandene Kontakt-ID verknüpfen.');
      if (!sharedFields.safeParse(data).success) {
        throw new DeskError(409,incompatibleContact);
      }
      // Commit the intent before making a non-idempotent request.
      await transaction.unsafe('UPDATE contacts SET haben_export_pending=true,haben_origin=$2 WHERE id=$1', [id,haben.origin]);
      return exportClaimed;
    }
    await requireAvailableHabenContact(transaction,linked,id);
    const remote = readContact(await haben.request(`/kontakte/${linked}`),linked);
    const remoteFields = fields(remote);
    const comparison={action:'conflict' as const,haben_id:linked,origin:haben.origin,desk:data,haben:remoteFields};
    const expected=input.expected_comparison;
    if(expected && (!same(data,expected.desk) || !same(remoteFields,expected.haben))) {
      return {...comparison,comparison_changed:true};
    }
    if (same(local, remoteFields)) return storeContact(transaction,id,linked,haben.origin,remoteFields,'linked');
    if (input.prefer === 'haben' || (!input.prefer && same(local,local.haben_baseline))) {
      return storeContact(transaction,id,linked,haben.origin,remoteFields,'pulled');
    }
    if (input.prefer === 'desk' || (!input.prefer && same(remoteFields,local.haben_baseline))) {
      if (!sharedFields.safeParse(data).success) throw new DeskError(409,incompatibleContact);
      if (!local.haben_id) {
        // A failed initial PATCH must leave a known target for the next read.
        await transaction.unsafe('UPDATE contacts SET haben_id=$2,haben_export_pending=false,haben_origin=$3 WHERE id=$1',[id,linked,haben.origin]);
        return { linkForWrite:linked };
      }
      const saved = readContact(await haben.request(`/kontakte/${linked}`,'PATCH',{
        name:data.name,email:data.email,telefon:data.phone,
      }),linked);
      return storeContact(transaction,id,linked,haben.origin,fields(saved),'pushed');
    }
    return comparison;
  });
  if (prepared === exportClaimed) return finishContactExport(haben,id);
  if ('linkForWrite' in prepared) return syncContact(id,{...input,link_id:prepared.linkForWrite,prefer:'desk',expected_origin:haben.origin});
  return prepared;
}

export const habenContactImportConflict=z.strictObject({
  error:z.string(),code:z.literal('haben_contact_import_incomplete'),imported:z.number().int().nonnegative(),
});

export const habenContactImportUpstreamFailure=habenContactImportConflict.extend({
  imported:z.number().int().positive(),
}).or(z.strictObject({error:z.string()}));

export class HabenContactImportIncomplete extends DeskError {
  constructor(public readonly imported:number,upstream?:RemoteError) {
    const progress=imported===1 ? '1 Kontakt wurde übernommen.' : `${imported} Kontakte wurden übernommen.`;
    const reason=upstream ? ` ${upstream.message}` : '';
    super(upstream ? 502 : 409,`Haben-Kontaktimport unvollständig. ${progress}${reason} Starte den Import erneut.`,'haben_contact_import_incomplete');
  }
}

const contactCheckHints:Record<number,string>={
  401:'Prüfe den API-Zugang und das Haben-Token.',
  403:'Prüfe das Tokenrecht kontakte:lesen.',
};

export async function checkHabenContactConnection() {
  if(!integrationStatus().haben) throw new DeskError(503,'Haben ist nicht konfiguriert. Prüfe HABEN_URL und HABEN_TOKEN.');
  const haben=integration('HABEN');
  let payload:unknown;
  try {
    payload=await haben.request('/kontakte?limit=1&offset=0');
  } catch(error) {
    if(!(error instanceof RemoteError)) throw error;
    const hint=contactCheckHints[error.upstream ?? 0] ?? 'Prüfe die Erreichbarkeit und die Kontakt-API von Haben.';
    throw new DeskError(502,`Kontaktzugriff auf ${haben.origin} fehlgeschlagen. ${hint}`);
  }
  const page=contactPage.safeParse(payload);
  if(!page.success || page.data.data.length!==Math.min(1,page.data.total)) {
    throw new DeskError(502,`Ungültige Kontaktantwort von ${haben.origin}. Prüfe die Kontakt-API von Haben.`);
  }
  return {origin:haben.origin};
}

async function readContactPage(haben:ReturnType<typeof integration>,offset:number,pageSize:number,imported:number) {
  try {
    const result=contactPage.safeParse(await haben.request(`/kontakte?limit=${pageSize}&offset=${offset}`));
    if(!result.success) throw new RemoteError('Ungültige Kontaktliste von Haben.');
    return result.data;
  } catch(error) {
    if(imported>0 && error instanceof RemoteError) throw new HabenContactImportIncomplete(imported,error);
    throw error;
  }
}

export async function pullContacts() {
  const haben = integration('HABEN');
  const pageSize=100;
  const seen=new Set<string>();
  let total:number|undefined;
  let imported = 0;
  for (let offset = 0; offset < 100_000; offset += pageSize) {
    const {data,total:reportedTotal}=await readContactPage(haben,offset,pageSize,imported);
    total??=reportedTotal;
    if(reportedTotal!==total || data.length!==Math.min(pageSize,total-offset)) throw new HabenContactImportIncomplete(imported);
    for(const remote of data) {
      const id=remote.id.toLowerCase();
      if(seen.has(id)) throw new HabenContactImportIncomplete(imported);
      seen.add(id);
    }
    for (const remote of data) {
      if (remote.archived) continue;
      const value = fields(remote);
      if (!sharedFields.safeParse(value).success) continue;
      const saved = await db.begin(async transaction=>{
        await lockHabenContact(transaction,remote.id);
        return first(transaction, `INSERT INTO contacts(name,email,phone,haben_id,haben_baseline,haben_origin)
          SELECT $1::text,$2::text,$3::text,$4::uuid,($5::text)::jsonb,$6::text
          WHERE NOT EXISTS (SELECT 1 FROM contacts WHERE haben_id IS NULL
            AND (lower(name)=lower($1) OR ($2<>'' AND lower(email)=lower($2))))
          ON CONFLICT (haben_id) DO NOTHING RETURNING id`, [value.name,value.email,value.phone,remote.id,JSON.stringify(value),haben.origin]);
      });
      if (saved) imported++;
    }
    if (offset+data.length>=total) return { imported };
  }
  throw new RemoteError('Die Kontaktliste überschreitet den unterstützten Umfang.');
}
