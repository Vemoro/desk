import { z } from 'zod';
import { id, schemas } from './contracts';

const projectFieldValues=z.strictObject({
  name:z.string(),contact_id:id,due:z.iso.date().nullable(),notes:z.string(),cost_center:z.string(),
  offer_ref:z.string(),invoice_ref:z.string(),external_link:z.string(),communication_note:z.string(),
}).partial();

export const projectFieldNames=projectFieldValues.keyof().options;
export type ProjectFieldValues=z.infer<typeof projectFieldValues>;

export const projectPatch=schemas.projects.partial().extend({
  expected_fields:projectFieldValues.optional().describe(
    'Zuletzt gelesene Originalwerte für genau die gesendeten Projektfelder. Termin als YYYY-MM-DD oder null.',
  ),
}).refine(({expected_fields,...fields})=>!expected_fields || projectFieldNames.every(name=>
  Object.hasOwn(fields,name)===Object.hasOwn(expected_fields,name)),{
  path:['expected_fields'],message:'Gib für jedes gesendete Projektfeld genau einen Ausgangswert an.',
}).meta({dependentSchemas:{expected_fields:{allOf:projectFieldNames.map(name=>({
  if:{required:[name]},then:{properties:{expected_fields:{type:'object',required:[name]}}},
  else:{properties:{expected_fields:{type:'object',not:{required:[name]}}}},
}))}}});

export const projectFieldConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('project_fields_conflict'),
  current_fields:projectFieldValues.refine(fields=>Object.keys(fields).length>0).meta({minProperties:1}),
});
