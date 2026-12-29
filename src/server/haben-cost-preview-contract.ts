import { z } from 'zod';

export const bookingDate = z.iso.date().refine(value => !value.startsWith('0000'), 'Das Jahr muss mindestens 0001 sein.');

export const habenCostPreviewInput = z.strictObject({
  from: bookingDate,
  to: bookingDate,
}).refine(({ from, to }) => from <= to, { path: ['to'], message: 'Bis darf nicht vor Von liegen.' });

export const habenCostDimension = z.enum(['kost1', 'kost2']);
export const habenCostLine = z.object({
  id: z.uuid(),
  entryId: z.uuid(),
  bookingDate,
  costCenters: z.object({ kost1: z.string().nullable(), kost2: z.string().nullable() }),
  amount: z.number().int(),
  currency: z.literal('EUR'),
  documentId: z.uuid().nullable(),
  reversesEntryId: z.uuid().nullable(),
  replacesDocumentId: z.uuid().nullable(),
});

export const habenCostPageSize = 100;
export const habenCostPage = z.object({
  data: z.array(habenCostLine).max(habenCostPageSize),
  nextCursor: z.string().regex(/^\d{4}-\d{2}-\d{2}_[0-9a-f-]{36}$/i).nullable(),
});

export const habenCostPreviewRow = habenCostLine.extend({ suggestedProjectId: z.uuid().nullable() });

export const habenCostPreviewResponse = z.object({
  origin: z.url(),
  dimension: habenCostDimension,
  rows: z.array(habenCostPreviewRow),
  blockedReason: z.string().nullable(),
  revision: z.string().regex(/^[0-9a-f]{64}$/).nullable(),
});

export const habenCostConfirmInput = habenCostPreviewInput.safeExtend({
  revision: z.string().regex(/^[0-9a-f]{64}$/),
});
export const habenCostConfirmResponse = z.object({ imported: z.number().int().nonnegative() });

export type HabenCostLine = z.infer<typeof habenCostLine>;
export type HabenCostDimension = z.infer<typeof habenCostDimension>;
export type HabenCostPreviewInput = z.infer<typeof habenCostPreviewInput>;
export type HabenCostConfirmInput = z.infer<typeof habenCostConfirmInput>;
export type HabenCostPreview = z.infer<typeof habenCostPreviewResponse>;
