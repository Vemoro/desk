import { z } from 'zod';
import { lineSnapshot } from './calculation-copy-contract';
import { checklistCard,id,schemas } from './contracts';

const cards=z.array(checklistCard).describe('Bestätigte Aufgabentitel in der Reihenfolge der Übernahme.');
const lines=z.array(lineSnapshot).describe('Bestätigte Kalkulationspositionen mit Art, Menge und Netto-Einzelpreis in Cent.');
const selection=z.strictObject({
  source_project_id:id.describe('Projekt, aus dem die ausgewählten Angaben stammen.'),
  cards:cards.optional(),
  lines:lines.optional(),
});

export const preparationInput=z.union([
  selection.extend({cards:cards.min(1)}),
  selection.extend({lines:lines.min(1)}),
],{error:'Wähle mindestens einen gültigen Aufgabentitel oder eine gültige Kalkulationsposition.'}).describe(
  'Optionale Vorbereitung aus einem früheren Projekt. Erfordert mindestens einen bestätigten Titel oder eine Position.',
);
export const projectCreationInput=schemas.projects.extend({preparation:preparationInput.optional()});
export const projectPreparationConflict=z.strictObject({
  error:z.string(),code:z.enum(['kanban_checklist_source_changed','calculation_copy_source_changed']),
}).or(z.strictObject({error:z.string()}));
export type ProjectCreationInput=z.infer<typeof projectCreationInput>;
export type ProjectPreparation=z.infer<typeof preparationInput>;
