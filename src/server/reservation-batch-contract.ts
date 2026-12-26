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

const reasons=z.enum(['unavailable','changed_period','released','capacity']);
export const reservationBatchConflictResponse=z.strictObject({
  error:z.string(),
  code:z.enum(['reservation_batch_conflict','reservation_batch_project_status']).optional(),
  reservation_id:id.optional(),
  reason:reasons.optional(),
});

export class ReservationBatchConflict extends DeskError {
  constructor(public reservationId:string,public reason:z.infer<typeof reasons>,message:string) {
    super(409,message,'reservation_batch_conflict');
  }
}
