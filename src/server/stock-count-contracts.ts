import { z } from 'zod';
import { isNoteText,normalizeNotes,notesLimit } from '../text-notes';
import { physicalStockLimit } from '../physical-stock';
import { id } from './contracts';

export const stockCountAmount=z.number().int().min(0).max(physicalStockLimit);
export const stockCountReason=z.string().transform(normalizeNotes)
  .pipe(z.string().trim().min(1).max(notesLimit).refine(isNoteText,'Die Begründung enthält ein ungültiges Zeichen.'));
const revision=z.string().regex(/^[0-9a-f-]{36}:[0-9a-f-]{36}:[0-9]{1,19}:[0-9]{1,19}$/);

export const stockCountState=z.strictObject({physical:stockCountAmount,revision});
export const stockCountInput=z.strictObject({expected_revision:revision,counted:stockCountAmount,reason:stockCountReason});
export const stockCountResult=z.strictObject({id,movement_id:id.nullable()});
export const stockCountEntry=stockCountResult.extend({
  item_id:id,location_id:id,actor_id:id,physical:stockCountAmount,counted:stockCountAmount,reason:z.string(),created_at:z.iso.datetime(),
});
export const stockCountHistory=z.array(stockCountEntry);
export const stockCountConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('stock_count_conflict'),current:stockCountState,
});

export type StockCountState=z.infer<typeof stockCountState>;
export type StockCountInput=z.infer<typeof stockCountInput>;
export type StockCountResult=z.infer<typeof stockCountResult>;
export type StockCountEntry=z.infer<typeof stockCountEntry>;
