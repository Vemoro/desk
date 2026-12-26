import { z } from 'zod';
import { id } from './contracts';

export const stockMinimumQuantity=z.number().int().min(1).max(1_000_000);
const minimum=stockMinimumQuantity.nullable();

export const stockMinimumState=z.strictObject({minimum,revision:id.nullable()});
export const stockMinimumInput=z.strictObject({
  minimum:minimum.describe('Physischer Mindestbestand. Null entfernt den Mindestbestand.'),
  expected_revision:id.nullable().describe('Revision aus dem Einzelabruf. Null entspricht einer bisher unbekannten Einstellung.'),
});
export const stockMinimumConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('stock_minimum_conflict'),current:stockMinimumState,
});
export const stockResponse=z.array(z.strictObject({
  item_id:id,location_id:id,physical:z.number().int(),reserved:z.number().int(),free:z.number().int(),
  minimum,below_minimum:z.boolean(),
}));
export type StockMinimumState=z.infer<typeof stockMinimumState>;
export type StockMinimumInput=z.infer<typeof stockMinimumInput>;
export type StockBalance=z.infer<typeof stockResponse>[number];
