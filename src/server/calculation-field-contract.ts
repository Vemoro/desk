import { z } from 'zod';
import { calculationLineListEntry, schemas } from './contracts';

const storedCalculationLine=calculationLineListEntry.omit({id:true,project_id:true});
const storedCalculationFields=storedCalculationLine.partial();
export const calculationFieldNames=storedCalculationFields.keyof().options;
export type CalculationFieldValues=z.infer<typeof storedCalculationFields>;

export const calculationLineRemoval=z.strictObject({
  expected_fields:storedCalculationLine.describe('Zuletzt bestätigte Originalwerte der vollständigen Kalkulationsposition.'),
});

export const calculationLinePatch=schemas.lines.partial().extend({
  expected_fields:storedCalculationFields.optional().describe('Zuletzt gelesene Originalwerte für genau die gesendeten Positionsfelder.'),
}).refine(({expected_fields,...fields})=>!expected_fields || calculationFieldNames.every(name=>
  Object.hasOwn(fields,name)===Object.hasOwn(expected_fields,name)),{
  path:['expected_fields'],message:'Gib für jedes gesendete Positionsfeld genau einen Ausgangswert an.',
}).meta({dependentSchemas:{expected_fields:{allOf:calculationFieldNames.map(name=>({
  if:{required:[name]},then:{properties:{expected_fields:{type:'object',required:[name]}}},
  else:{properties:{expected_fields:{type:'object',not:{required:[name]}}}},
}))}}});

export const calculationFieldsConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('calculation_fields_conflict'),
  current_fields:storedCalculationFields.refine(fields=>Object.keys(fields).length>0).meta({minProperties:1}),
});
export const calculationRemovalConflictResponse=calculationFieldsConflictResponse.extend({current_fields:storedCalculationLine});
