import { z } from 'zod';
import { checklistCard,id } from './contracts';
import { writeCreationOnce,type CreateWriteRequest } from './create-write';
import { db,rows,type Query } from './db';
import { DeskError } from './errors';
import { appendKanbanPosition } from './kanban-order';

export const kanbanChecklistInput=z.strictObject({
  source_project_id:id,
  cards:z.array(checklistCard).min(1)
    .describe('Ausgewählte Quellkarten mit den bestätigten Titeln in der Reihenfolge der Vorschau.'),
});
export const kanbanChecklistResponse=z.strictObject({
  tasks:z.array(z.strictObject({id,name:z.string(),kanban_position:z.number().int().positive()})),
});
export const kanbanChecklistConflict=z.strictObject({
  error:z.string(),code:z.literal('kanban_checklist_source_changed'),
}).or(z.strictObject({error:z.string()}));

type ChecklistInput=z.infer<typeof kanbanChecklistInput>;
type CreatedTask=z.infer<typeof kanbanChecklistResponse>['tasks'][number];

export function copyKanbanChecklist(targetProjectId:string,input:ChecklistInput,request?:CreateWriteRequest) {
  const projectId=targetProjectId.toLowerCase();
  const source=input.source_project_id.toLowerCase();
  if(source===projectId) throw new DeskError(400,'Wähle ein anderes Quellprojekt.');
  const cards=normalizeChecklistCards(input.cards);
  const write=(query:Query)=>saveChecklist(query,projectId,source,cards);
  return request ? writeCreationOnce('kanban_checklist_requests',request,{projectId,source,cards},write) : db.begin(write);
}

export function normalizeChecklistCards(cards:ChecklistInput['cards']) {
  const normalized=cards.map(card=>({...card,id:card.id.toLowerCase()}));
  if(new Set(normalized.map(card=>card.id)).size!==normalized.length) throw new DeskError(400,'Eine Quellkarte wurde mehrfach ausgewählt.');
  return normalized;
}

export async function saveChecklist(query:Query,projectId:string,source:string,cards:ChecklistInput['cards']) {
  // Serialisiert Kartenänderungen, ohne die Fremdschlüsselprüfung beim Schreiben des Kalkulationsverlaufs zu blockieren.
  const projects=await rows<{id:string}>(query,'SELECT id FROM projects WHERE id IN ($1,$2) ORDER BY id FOR NO KEY UPDATE',
    [projectId,source]);
  if(projects.length!==2) throw new DeskError(404,'Quell- oder Zielprojekt nicht gefunden.');
  const sourceTasks=await rows<{id:string;name:string}>(query,`
    SELECT id,name FROM tasks WHERE project_id=$1 AND id IN (
      SELECT value::uuid FROM jsonb_array_elements_text($2::text::jsonb)
    )`,[source,JSON.stringify(cards.map(card=>card.id))]);
  const names=new Map(sourceTasks.map(card=>[card.id,card.name]));
  if(cards.some(card=>names.get(card.id)!==card.name)) {
    throw new DeskError(409,'Die ausgewählten Quellkarten haben sich geändert. Prüfe die Vorschau erneut.',
      'kanban_checklist_source_changed');
  }
  const next=await appendKanbanPosition(query,projectId,'todo');
  const tasks=await rows<CreatedTask>(query,`
    WITH selected AS (
      SELECT gen_random_uuid() AS id, value AS name, ($3::integer + ordinality - 1)::integer AS position
      FROM jsonb_array_elements_text($2::text::jsonb) WITH ORDINALITY
    ), created AS (
      INSERT INTO tasks(id,project_id,name) SELECT id,$1,name FROM selected RETURNING id,name
    ), positioned AS (
      INSERT INTO kanban_positions(task_id,position)
      SELECT created.id,selected.position FROM created JOIN selected USING(id)
      RETURNING task_id,position
    )
    SELECT created.id,created.name,positioned.position AS kanban_position
    FROM created JOIN positioned ON positioned.task_id=created.id ORDER BY positioned.position
  `,[projectId,JSON.stringify(cards.map(card=>card.name)),next]);
  return {tasks};
}
