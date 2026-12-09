import type { z } from 'zod';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';
import type { habenOfferTaxTreatment, prepareHabenOfferPositions } from './haben-offer-positions';

export type OfferSnapshot = ReturnType<typeof prepareHabenOfferPositions> & {
  externalId: string;
  contactId: string;
  customerId: string;
  taxTreatment: z.infer<typeof habenOfferTaxTreatment>;
};

type Transfer = {
  origin: string;
  snapshot: OfferSnapshot;
  attempt_id: string;
} & (
  {state:'pending'|'rejected';offer_id:null} |
  {state:'known';offer_id:string}
);

const transferLockKey='hashtextextended($1::uuid::text,61279)';

export async function lockOfferTransferUpdate(query:Query,projectId:string) {
  const lock=await first<{acquired:boolean}>(query,
    `SELECT pg_try_advisory_xact_lock(${transferLockKey}) AS acquired`,[projectId]);
  if (!lock?.acquired) throw new DeskError(409,'Die Haben-Übergabe läuft bereits.');
}

export async function withOfferTransferLock<T>(projectId: string, run: (query: Query) => Promise<T>) {
  const connection = await db.reserve({signal:AbortSignal.timeout(2_000)});
  const args = [projectId];
  try {
    const lock = await first<{acquired:boolean}>(connection,
      `SELECT pg_try_advisory_lock(${transferLockKey}) AS acquired`, args);
    if (!lock?.acquired) throw new DeskError(409, 'Die Haben-Übergabe läuft bereits.');
    try {
      return await run(connection);
    } finally {
      try {
        await connection.unsafe(`SELECT pg_advisory_unlock(${transferLockKey})`, args);
      } catch {
        // A pooled connection must never be returned with an outstanding session lock.
        await connection.close();
      }
    }
  } finally {
    await connection.release();
  }
}

export function readOfferTransfer(query: Query, projectId: string) {
  return first<Transfer>(query, 'SELECT * FROM haben_offer_transfers WHERE project_id=$1', [projectId]);
}

export async function requireKnownOfferOrigin(query:Query,projectId:string,offerId:string,origin:string) {
  const saved=await first<{transfer_origin:string|null;matches_offer:boolean|null;offer_url:string|null}>(query,`
    SELECT t.origin AS transfer_origin,p.haben_offer_id=$2 AS matches_offer,p.haben_offer->>'url' AS offer_url
    FROM projects p LEFT JOIN haben_offer_transfers t ON t.project_id=p.id AND t.offer_id=$2
    WHERE p.id=$1
  `,[projectId,offerId]);
  if (saved && saved.transfer_origin!==null) {
    if (saved.transfer_origin!==origin) {
      throw new DeskError(409,'Die Haben-Adresse hat sich seit der Bestätigung geändert.');
    }
    return;
  }
  if (saved?.matches_offer) {
    // Desk generates this URL when linking a manually selected offer.
    const url=saved.offer_url ? URL.parse(saved.offer_url) : null;
    if (!url || url.href!==url.origin+'/angebote/'+offerId) {
      throw new DeskError(409,'Die ursprüngliche Haben-Adresse ist nicht eindeutig. Kläre zuerst die Angebotszuordnung.');
    }
    if (url.origin!==origin) {
      throw new DeskError(409,'Dieses Angebot gehört zu einer anderen Haben-Adresse. Stelle die ursprüngliche Haben-Verbindung wieder her.');
    }
  }
}

export async function saveOfferConfirmation(query: Query, projectId: string, origin: string, snapshot: OfferSnapshot) {
  const confirmation = await first<Transfer>(query,`
    INSERT INTO haben_offer_transfers(project_id,origin,snapshot,attempt_id,state)
    VALUES ($1,$2,$3::text::jsonb,gen_random_uuid(),'pending')
    ON CONFLICT (project_id) DO UPDATE SET origin=EXCLUDED.origin,snapshot=EXCLUDED.snapshot,attempt_id=EXCLUDED.attempt_id,state='pending'
    WHERE haben_offer_transfers.state='rejected'
    RETURNING *
  `, [projectId,origin,JSON.stringify(snapshot)]);
  if (!confirmation) throw new DeskError(409, 'Für dieses Projekt ist bereits eine Haben-Übergabe gespeichert.');
  return confirmation;
}

export async function claimOfferRetry(query: Query, projectId: string, origin: string) {
  const transfer = required(await readOfferTransfer(query,projectId),'Keine Haben-Übergabe gefunden.');
  if (transfer.origin !== origin) throw new DeskError(409, 'Die Haben-Adresse hat sich seit der Bestätigung geändert.');
  if (transfer.state === 'known') return transfer;
  if (transfer.state !== 'pending') throw new DeskError(409, 'Bestätige die korrigierten Positionen erneut.');
  return required(await first<Transfer>(query,`
    UPDATE haben_offer_transfers SET attempt_id=gen_random_uuid()
    WHERE project_id=$1 AND attempt_id=$2 AND state='pending' RETURNING *
  `, [projectId,transfer.attempt_id]), 'Die Haben-Übergabe wurde inzwischen geändert.');
}

export async function rejectOfferAttempt(query: Query, projectId: string, attemptId: string) {
  await query.unsafe(`
    UPDATE haben_offer_transfers SET state='rejected' WHERE project_id=$1 AND attempt_id=$2 AND state='pending'
  `, [projectId,attemptId]);
}

export async function rememberHabenOffer(query: Query, projectId: string, attemptId: string, offerId: string) {
  const row = await first<Transfer>(query,`
    UPDATE haben_offer_transfers SET state='known',offer_id=$3
    WHERE project_id=$1 AND attempt_id=$2 AND state='pending' RETURNING *
  `, [projectId,attemptId,offerId]);
  if (!row) throw new DeskError(409, 'Die Haben-Übergabe wurde inzwischen geändert.');
  return row;
}

export async function linkTransferredOffer(
  query: Query, projectId: string, transfer: Transfer, offer: {status:string;url:string;number:string|null},
) {
  if (transfer.state !== 'known') return false;
  // Lock the expected customer mapping while applying the compare-and-set on the project.
  const linked = await first(query,`
    WITH customer AS MATERIALIZED (
      SELECT id FROM contacts WHERE id=$2 AND haben_id=$3 AND haben_origin=$7 FOR SHARE
    )
    UPDATE projects SET haben_offer_id=$4,haben_offer=$5::text::jsonb,offer_ref=$6
    WHERE id=$1 AND contact_id IN (SELECT id FROM customer) AND haben_offer_id IS NULL AND offer_ref=''
    RETURNING id
  `, [projectId,transfer.snapshot.contactId,transfer.snapshot.customerId,transfer.offer_id,
    JSON.stringify({status:offer.status,url:offer.url,invoiceLink:null,fetchedAt:new Date().toISOString()}),
    offer.number || transfer.offer_id,transfer.origin]);
  return Boolean(linked);
}
