import { z } from 'zod';
import { reservationBatchLimit } from '../reservation-batch';
import { id } from './contracts';
import { DeskError } from './errors';

export const reservationBatchInput=z.strictObject({
  reservations:z.array(z.strictObject({id,revision:id})).min(1).max(reservationBatchLimit).superRefine((entries,context)=>{
    if(new Set(entries.map(entry=>entry.id.toLowerCase())).size!==entries.length) {
      context.addIssue({code:'custom',message:'Eine Reservierung darf nur einmal ausgewählt werden.'});
    }
  }),
});

export const reservationBatchResponse=z.strictObject({
  confirmed:z.array(id).describe('In diesem Vorgang fest gebuchte Reservierungen.'),
  already_firm:z.array(id).describe('Bei der Prüfung bereits fest gebuchte Reservierungen mit gleicher Zeitraumrevision.'),
});
export const reservationBatchPreviewResponse=z.strictObject({
  available:z.array(id).describe('Nach aktuellem Stand gemeinsam fest buchbare Vormerkungen.'),
  already_firm:reservationBatchResponse.shape.already_firm,
});

const reasons=z.enum(['unavailable','changed_period','released','capacity']);
export const reservationBatchConflictResponse=z.union([
  z.strictObject({
    error:z.string(),
    code:z.literal('reservation_batch_conflict'),
    reservation_id:id.describe('Betroffene Reservierung aus der eingereichten Auswahl.'),
    reason:reasons.describe('Maschinenlesbarer Grund für den Zeilenkonflikt.'),
  }).describe('Konflikt an einer ausgewählten Reservierung.'),
  z.strictObject({error:z.string(),code:z.literal('reservation_batch_project_status')})
    .describe('Das Projekt ist für einen neuen Festbuchungsvorgang nicht im erforderlichen Status.'),
  z.strictObject({error:z.string()}).describe('Anderer Konflikt, etwa ein vorhandener Vorgangsschlüssel mit abweichenden Angaben.'),
]);

export class ReservationBatchConflict extends DeskError {
  constructor(public reservationId:string,public reason:z.infer<typeof reasons>,message:string) {
    super(409,message,'reservation_batch_conflict');
  }
}
