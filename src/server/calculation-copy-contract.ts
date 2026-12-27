import { z } from 'zod';
import { calculationLineListEntry,id } from './contracts';

export const lineSnapshot=calculationLineListEntry.omit({project_id:true});
export const calculationCopyInput=z.strictObject({
  source_project_id:id,
  lines:z.array(lineSnapshot).min(1)
    .describe('Ausgewählte Quellpositionen mit den bestätigten Kalkulationswerten.'),
});
export const calculationCopyResponse=z.strictObject({lines:z.array(calculationLineListEntry)});
export const calculationCopyConflict=z.strictObject({
  error:z.string(),code:z.literal('calculation_copy_source_changed'),
}).or(z.strictObject({error:z.string()}));

export type CalculationCopyInput=z.infer<typeof calculationCopyInput>;
export type Snapshot=z.infer<typeof lineSnapshot>;
export type CalculationLine=z.infer<typeof calculationLineListEntry>;
