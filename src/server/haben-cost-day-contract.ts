import { z } from 'zod';
import { bookingDate, habenCostDimension, habenCostPageSize, habenCostPreviewRow } from './haben-cost-preview-contract';

export const habenCostDayLimit = 1500;
export const habenCostDayPhase = z.enum(['prepare','ready','verify','done']);

const protectedPhase = z.enum(['verify','done']);
const observedImport = z.strictObject({id:z.uuid(),phase:protectedPhase});

export const habenCostDayStatusResponse = z.strictObject({
  operation:z.discriminatedUnion('phase',[
    z.strictObject({id:z.uuid(),day:bookingDate,phase:z.literal('verify'),imported:z.null()}),
    z.strictObject({id:z.uuid(),day:bookingDate,phase:z.literal('done'),imported:z.number().int().nonnegative()}),
  ]).nullable(),
});

export type HabenCostDayStatus = z.infer<typeof habenCostDayStatusResponse>;
export type StartExpectation = z.infer<typeof observedImport> | null;

export const habenCostDayInput = z.discriminatedUnion('action',[
  z.strictObject({ action:z.literal('start'), day:bookingDate, expected:observedImport.nullable().optional() }),
  z.strictObject({ action:z.literal('advance'), id:z.uuid() }),
  z.strictObject({ action:z.literal('preview'), id:z.uuid(), offset:z.number().int().min(0).max(habenCostDayLimit-1) }),
  z.strictObject({ action:z.literal('confirm'), id:z.uuid() }),
]);

export const habenCostDayResponse = z.object({
  id:z.uuid(), day:bookingDate, origin:z.url(), dimension:habenCostDimension, phase:habenCostDayPhase,
  count:z.number().int().min(0).max(habenCostDayLimit),
  rows:z.array(habenCostPreviewRow).max(habenCostPageSize),
  blockedReason:z.string().nullable(), imported:z.number().int().nonnegative().nullable(),
});

export type HabenCostDayInput = z.infer<typeof habenCostDayInput>;
export type HabenCostDayResponse = z.infer<typeof habenCostDayResponse>;
