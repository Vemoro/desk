import { z } from 'zod';
import { costAssignmentState, id } from './contracts';
import { habenCostLine } from './haben-cost-preview-contract';

const groupAssignmentSnapshot = costAssignmentState.extend({ id });
const groupAssignmentLine = groupAssignmentSnapshot.extend({ booking:habenCostLine });

export const habenCostAssignmentGroup = z.strictObject({ lines:z.array(groupAssignmentLine).min(2) });
export const habenCostGroupAssignment = z.strictObject({
  project_id:id.nullable(),
  expected:z.array(groupAssignmentSnapshot).min(2),
});
export const habenCostGroupAssignmentConflict = z.strictObject({
  error:z.string(),
  code:z.literal('haben_cost_group_assignment_conflict'),
});

export type HabenCostAssignmentGroup = z.infer<typeof habenCostAssignmentGroup>;
export type HabenCostGroupAssignment = z.infer<typeof habenCostGroupAssignment>;
