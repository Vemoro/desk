import { downloadBlob,taskStages,type Row } from './client';
import { csvFile,csvText } from './csv';

export function downloadKanbanTasks(columns:Record<string,Row[]>,users:Row[]) {
  const assignees=new Map(users.map(user=>[user.id,user.name]));
  const lines=Object.entries(columns).flatMap(([status,tasks])=>tasks.map(task=>[
    task.name,taskStages[status],assignees.get(task.assignee_id) ?? '',task.due?.slice(0,10) ?? '',
  ].map(csvText).join(';')));
  downloadBlob('kanban-aufgaben.csv',csvFile(['Aufgabe;Status;Zuständig;Termin',...lines]));
}
