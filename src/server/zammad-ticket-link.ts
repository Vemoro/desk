import { z } from 'zod';
import { ticketId } from './contracts';
import { db, first, type Query } from './db';
import { DeskError, required } from './errors';

export const ticketSchema = z.object({ id:ticketId, number:z.string(), title:z.string() });

type TicketLink =
  | {ticketId:null; origin:null; revision:null}
  | {ticketId:number; origin:string|null; revision:string};

export async function projectTicketLink(projectId:string,transaction?:Query) {
  return required(await first<TicketLink>(transaction ?? db,`
    SELECT zammad_ticket_id AS "ticketId",zammad_ticket_origin AS origin,zammad_ticket_revision AS revision
    FROM projects WHERE id=$1 ${transaction ? 'FOR UPDATE' : ''}
  `,[projectId]),'Projekt nicht gefunden.');
}

export function ticketOriginProblem(link:TicketLink,configuredOrigin:string) {
  if (!link.origin) return 'Lass die ursprüngliche Zammad-Adresse für dieses Ticket bestätigen.';
  if (link.origin!==configuredOrigin) return 'Dieses Ticket gehört zu einer anderen Zammad-Adresse.';
  return null;
}

export function assertTicketOrigin(link:TicketLink,configuredOrigin:string) {
  const problem=ticketOriginProblem(link,configuredOrigin);
  if (problem) throw new DeskError(409,problem,'zammad_ticket_origin_conflict');
}

export function assertTicketRevision(link:TicketLink,expectedRevision:string) {
  if (link.revision!==expectedRevision) {
    throw new DeskError(409,'Die Ticketverknüpfung hat sich geändert. Lade den Verlauf erneut.','zammad_ticket_link_changed');
  }
}

export async function writeTicketLink(transaction:Query,projectId:string,link:{ticketId:number;origin:string}|null) {
  return required(await first<{revision:string|null}>(transaction,`
    UPDATE projects SET zammad_ticket_id=$2,zammad_ticket_origin=$3,
      zammad_ticket_revision=CASE WHEN $2::integer IS NULL THEN NULL ELSE gen_random_uuid() END
    WHERE id=$1 RETURNING zammad_ticket_revision AS revision
  `,[projectId,link?.ticketId ?? null,link?.origin ?? null]),'Projekt nicht gefunden.');
}
