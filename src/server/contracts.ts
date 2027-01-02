import { deliveryReferenceInvalid, deliveryReferenceLimit, deliveryReferenceTooLong, isDeliveryReferenceText } from '../delivery-reference';
import { z } from 'zod';
import { microsecondsWithinMillisecond } from '../time';
import { isNoteText, normalizeNotes, notesLimit } from '../text-notes';

export const id = z.uuid();
const title = z.string().trim().min(1).max(160);
const memo = z.string().trim().max(notesLimit);
const taskDescriptionInput = z.string().transform(normalizeNotes)
  .pipe(memo.refine(isNoteText,'Die Beschreibung enthält ein ungültiges Zeichen.'))
  .describe('Klartext mit höchstens 5.000 Zeichen nach Entfernen des äußeren Leerraums und Vereinheitlichen der Zeilenumbrüche.');
const short = z.string().trim().max(250);
export const quantity = z.number().int().min(1).max(1_000_000);
const cents = z.number().int().min(-100_000_000).max(100_000_000);
const optionalDate = z.iso.date().nullable();
const email = z.union([z.email().max(254), z.literal('')]);
const link = z.union([z.url({ protocol: /^https?$/ }).max(500), z.literal('')]);
export const taskStatus = z.enum(['todo','doing','review','done']);
export type TaskStatus = z.infer<typeof taskStatus>;
export const kanbanMove = z.strictObject({
  status:taskStatus,before_task_id:id.nullable(),
  expected_status:taskStatus.optional().describe('Status der Karte beim Öffnen des Verschiebedialogs oder beim Start des Ziehens.'),
});
export const kanbanMoveConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('kanban_source_changed'),
}).or(z.strictObject({error:z.string()}));
const kanbanPosition=z.number().int().positive();
export const kanbanMoveResponse=z.strictObject({id,status:taskStatus,kanban_position:kanbanPosition});
export const taskResponse=z.strictObject({
  id,name:z.string(),project_id:id,status:taskStatus,assignee_id:id.nullable(),due:z.iso.datetime().nullable(),description:z.string(),
});
export const kanbanTaskResponse=taskResponse.extend({
  kanban_position:kanbanPosition.nullable(),
});
export const contactListEntry=z.strictObject({
  id,name:z.string(),email:z.string(),phone:z.string(),notes:z.string(),haben_id:id.nullable(),
});
const calculationKind=z.enum(['buy','sell']);
export const calculationLineListEntry=z.strictObject({
  id,project_id:id,kind:calculationKind,name:z.string(),quantity:z.number().int().positive(),unit_cents:z.number().int().nonnegative(),
});

export const schemas = {
  contacts: z.strictObject({ name: title, email: email.optional(), phone: short.optional(), notes: memo.optional() }),
  projects: z.strictObject({
    name: title, contact_id: id, due: optionalDate.optional(), notes: memo.optional(), cost_center: short.optional(),
    offer_ref: short.optional(), invoice_ref: short.optional(), external_link: link.optional(), communication_note: memo.optional(),
  }),
  tasks: z.strictObject({
    project_id: id, name: title, status: taskStatus.optional(),
    assignee_id: id.nullable().optional(), due: optionalDate.optional(), description:taskDescriptionInput.optional(),
  }),
  lines: z.strictObject({ project_id: id, kind: calculationKind, name: title, quantity, unit_cents: cents.nonnegative() }),
  locations: z.strictObject({ name: title }),
  items: z.strictObject({
    name: title, code: title, kind: z.enum(['equipment','consumable']),
    inventory_number: title.nullable().optional(),
  }),
};
export const checklistCard=z.strictObject({id,name:schemas.tasks.shape.name});
const taskFieldValues=z.strictObject({
  name:z.string(),assignee_id:id.nullable(),due:optionalDate,status:taskStatus,description:z.string(),
}).partial();
export const taskFieldNames=taskFieldValues.keyof().options;
export type TaskFieldValues=z.infer<typeof taskFieldValues>;
export const taskPatch=schemas.tasks.partial().extend({
  expected_fields:taskFieldValues.optional().describe('Zuletzt gelesene Werte für genau die gesendeten Kartenfelder. Fälligkeit als YYYY-MM-DD oder null.'),
}).refine(({expected_fields,...fields})=>!expected_fields || taskFieldNames.every(name=>
  Object.hasOwn(fields,name)===Object.hasOwn(expected_fields,name)),{
  path:['expected_fields'],message:'Gib für jedes gesendete Kartenfeld genau einen Ausgangswert an.',
}).meta({dependentSchemas:{expected_fields:{allOf:taskFieldNames.map(name=>({
  if:{required:[name]},then:{properties:{expected_fields:{type:'object',required:[name]}}},
  else:{properties:{expected_fields:{type:'object',not:{required:[name]}}}},
}))}}});
export const taskFieldConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('task_fields_conflict'),
  current_fields:taskFieldValues.refine(fields=>Object.keys(fields).length>0).meta({minProperties:1}),
});
const contactFieldValues=z.strictObject({name:z.string(),email:z.string(),phone:z.string(),notes:z.string()}).partial();
export const contactFieldNames=contactFieldValues.keyof().options;
export type ContactFieldValues=z.infer<typeof contactFieldValues>;
export const contactPatch=schemas.contacts.partial().extend({
  expected_fields:contactFieldValues.optional().describe('Unveränderte Originalwerte für genau die gesendeten Zielfelder.'),
}).refine(({expected_fields,...fields})=>!expected_fields || contactFieldNames.every(name=>
  Object.hasOwn(fields,name)===Object.hasOwn(expected_fields,name)),{
  path:['expected_fields'],message:'Gib für jedes gesendete Kontaktfeld genau einen Ausgangswert an.',
}).meta({dependentSchemas:{expected_fields:{allOf:contactFieldNames.map(name=>({
  if:{required:[name]},then:{properties:{expected_fields:{type:'object',required:[name]}}},
  else:{properties:{expected_fields:{type:'object',not:{required:[name]}}}},
}))}}});
export const contactFieldConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('contact_fields_conflict'),
  current_fields:contactFieldValues.refine(fields=>Object.keys(fields).length>0).meta({minProperties:1}),
});
export const locationPatch=schemas.locations.partial().extend({
  expected_name:z.string().min(1).max(160).optional().describe(
    'Zuletzt gelesener Name im Original. Mit name senden. Ist name bereits aktuell, liefert Desk den Lagerort zurück, ohne ihn erneut zu ändern.',
  ),
}).refine(value=>value.expected_name===undefined || value.name!==undefined,{
  path:['name'],message:'Mit dem erwarteten Namen muss der neue Name angegeben werden.',
}).meta({dependentRequired:{expected_name:['name']}});
export const locationNameConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('location_name_conflict'),current_name:z.string(),
});
export const stages = ['inquiry','planning','offered','confirmed','running','complete','cancelled'] as const;
export const projectStage = z.strictObject({
  stage:z.enum(stages),
  expected_stage:z.enum(stages).optional().describe('Projektstatus beim Auslösen des Übergangs.'),
});
export const projectStageConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('project_stage_conflict'),current_stage:projectStage.shape.stage,
});
export const habenOfferStatus = z.enum(['entwurf','offen','abgelaufen','angenommen','abgelehnt','abgerechnet']);
export const projectResponse = z.strictObject({
  id, name:z.string(), contact_id:id, stage:projectStage.shape.stage, notes:z.string(),
  due:z.iso.datetime().nullable(), offer_ref:z.string(), invoice_ref:z.string(),
  external_link:z.string(), communication_note:z.string(), haben_offer_id:id.nullable(),
  haben_offer:z.strictObject({
    status:habenOfferStatus,
    url:z.url(), invoiceLink:z.url().nullable(), fetchedAt:z.iso.datetime(),
  }).nullable(),
  cost_center:z.string(), zammad_ticket_id:z.number().int().positive().nullable(),
  zammad_ticket_origin:z.string().nullable(), zammad_ticket_revision:id.nullable(),
});
export const reservationInput = z.strictObject({
  project_id: id, user_id: id.optional(), item_id: id.optional(), location_id: id.optional(),
  quantity, starts_at: z.iso.datetime({ offset: true }), ends_at: z.iso.datetime({ offset: true }),
}).superRefine((value, ctx) => {
  if (Date.parse(value.starts_at) >= Date.parse(value.ends_at)) ctx.addIssue({ code: 'custom', message: 'Das Ende muss nach dem Beginn liegen.' });
  if (value.user_id ? value.item_id || value.location_id || value.quantity !== 1 : !value.item_id || !value.location_id) {
    ctx.addIssue({ code: 'custom', message: 'Eine Person oder einen Artikel mit Lagerort angeben.' });
  }
});
const reservationState=z.enum(['tentative','firm','released']);
export const reservationStatus = z.strictObject({
  status:z.enum(['firm','released']),
  expected:z.strictObject({status:reservationState,period_revision:id}).optional()
    .describe('Status und Zeitraumrevision derselben angezeigten Reservierungszeile.'),
});
export const reservationStatusConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('reservation_status_conflict').optional(),
});
export type ReservationStatusExpectation=NonNullable<z.infer<typeof reservationStatus>['expected']>;
const reservationListTimestamp = z.union([
  z.iso.datetime(),
  z.string().regex(/^[+-]\d{6}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/),
]).describe('UTC-Zeitstempel in ISO 8601, bei Bedarf mit erweiterter Jahresangabe.');
export const reservationMovementHistory=z.literal('movement-history').optional().describe(
  'Mit movement-history zusätzlich je Reservierung angeben, ob eine Lagerbewegung zugeordnet ist.',
);
export const reservationListResponse = z.array(z.strictObject({
  id, project_id:id, user_id:id.nullable(), item_id:id.nullable(), location_id:id.nullable(),
  quantity:z.number().int().positive(), starts_at:reservationListTimestamp, ends_at:reservationListTimestamp,
  status:reservationState,
  checked_out:z.number().int().describe('Offene Ausgabemenge nach Abzug der Rückgaben, auch nach Freigabe.'),
  bookable_quantity:z.number().int().nonnegative().describe('Mengenobergrenze beim Abruf für weitere Ausgaben oder Verbrauch. '
    + 'Sie ergibt sich aus dem kleineren Wert von Restbudget und physischem Bestand am reservierten Lagerort. '
    + 'Kumulierte Ausgaben und Verbrauch nach Abzug von Korrekturen mindern das Restbudget. '
    + 'Bei Personal und bei vorläufigen oder freigegebenen Reservierungen gilt 0. Das Ausgabezeitfenster gilt separat.'),
  starts_at_submillisecond:z.number().int().min(0).max(999), ends_at_submillisecond:z.number().int().min(0).max(999),
  duration_minutes:z.number().int().nonnegative(),
  has_movements:z.boolean().optional().describe('Bei include=movement-history: Eine Lagerbewegung ist zugeordnet, auch nach vollständiger Rückgabe.'),
  period_revision:id.describe('Zeitraumrevision aus derselben Momentaufnahme wie Beginn und Ende.'),
}));
const planningTimestamp = z.iso.datetime({offset:true})
  .regex(/^(?!0000-)(?!.*\.\d{7})/,'Ein Zeitstempel im Jahr 0001 bis 9999 mit bis zu sechs Nachkommastellen ist erforderlich.')
  .regex(/^(?!.*[+-](?:1[6-9]|2[0-3]):\d{2}$)/,'Der Zeitzonenoffset darf höchstens 15 Stunden und 59 Minuten betragen.')
  .meta({format:'date-time'});
const reservationPeriod = z.strictObject({
  starts_at: planningTimestamp, ends_at: planningTimestamp, revision: id,
});
export const reservationPeriodInput = reservationPeriod.extend({
  expected_status: reservationState.optional().describe('Status aus derselben Momentaufnahme wie die Zeitrevision.'),
});
export const reservationPeriodResponse = reservationPeriod.extend({ id });
export const reservationPeriodSnapshotResponse = reservationPeriodResponse.extend({status:reservationState});
export type ReservationPeriodSnapshot = z.infer<typeof reservationPeriodSnapshotResponse>;
export const planningRange = z.object({
  from:planningTimestamp.describe('Beginn des Zeitfensters inklusive. Jahre 0001 bis 9999, bis zu sechs Nachkommastellen, UTC-Offset bis ±15:59.'),
  to:planningTimestamp.describe('Ende des Zeitfensters exklusive und nach from. Jahre 0001 bis 9999, bis zu sechs Nachkommastellen, UTC-Offset bis ±15:59.'),
}).refine(({from,to})=>{
  const difference=Date.parse(to)-Date.parse(from);
  return difference>0 || (difference===0 && microsecondsWithinMillisecond(to)>microsecondsWithinMillisecond(from));
},{
  path:['to'],message:'Das Ende muss nach dem Beginn liegen.',
});
export const planningResponse = z.array(z.strictObject({
  id, project_id:id, project_name:z.string(), resource_id:id, resource_name:z.string(),
  resource_kind:z.enum(['person','item']), inventory_number:z.string().nullable(),
  location_id:id.nullable(), location_name:z.string().nullable(),
  quantity:z.number().int().positive(), starts_at:z.iso.datetime(), ends_at:z.iso.datetime(),
  status:z.enum(['tentative','firm']),
}));
export type PlanningBooking = z.infer<typeof planningResponse>[number];
export const movementInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('receive'), item_id: id, location_id: id, project_id: id.optional(), quantity,
    delivery_reference: z.string().trim().pipe(
      z.string().max(deliveryReferenceLimit,deliveryReferenceTooLong)
        .refine(isDeliveryReferenceText,deliveryReferenceInvalid),
    ).describe('Optionaler Freitext. Desk entfernt äußere Leerzeichen und akzeptiert danach bis zu 160 Zeichen.').optional() }),
  z.strictObject({ action: z.enum(['issue','return','consume']), reservation_id: id, quantity }),
]);
export const stockTransferInput = z.strictObject({ item_id:id, source_location_id:id, destination_location_id:id, quantity });
export const stockTransferResponse = z.strictObject({ transfer_id:id, outgoing_id:id, incoming_id:id });
export const movementCorrection = z.strictObject({ quantity, reason: memo.min(1) });
const projectHistoryEvent = z.strictObject({
  id, created_at:z.iso.datetime(), actor_id:id.nullable(), actor_name:z.string().nullable(),
  kind:z.enum(['stage','reservation','movement']), source:z.enum(['desk','haben','project']),
  status:z.enum([...stages,'firm','released','receive','issue','return','consume','correct_receive','correct_consume']),
  previous_status:projectStage.shape.stage.nullable(), reservation_id:id.nullable(),
  resource_name:z.string().nullable(), inventory_number:z.string().nullable(), location_name:z.string().nullable(),
  quantity:z.number().int().positive().nullable(), correction_reason:z.string().nullable(),
});
export const projectHistoryResponse = z.array(projectHistoryEvent);
const periodChange = z.strictObject({
  previous_starts_at:z.iso.datetime(), previous_ends_at:z.iso.datetime(),
  starts_at:z.iso.datetime(), ends_at:z.iso.datetime(),
});
export const projectTimelineResponse = z.array(z.union([
  projectHistoryEvent.extend({period_change:z.null()}),
  projectHistoryEvent.extend({
    kind:z.literal('reservation_period'), source:z.literal('desk'), status:z.literal('rescheduled'),
    previous_status:z.null(), period_change:periodChange,
  }),
]));
const calculationState=calculationLineListEntry.omit({id:true,project_id:true});
export const projectActivityResponse=z.array(z.union([
  projectTimelineResponse.element.options[0].extend({calculation_change:z.null()}),
  projectTimelineResponse.element.options[1].extend({calculation_change:z.null()}),
  projectHistoryEvent.extend({
    kind:z.literal('calculation'),source:z.literal('desk'),status:z.enum(['created','updated','deleted','copied']),
    period_change:z.null(),calculation_change:z.strictObject({
      line_id:id,before:calculationState.nullable(),after:calculationState.nullable(),
    }),
  }),
]));
export type ProjectActivityEntry=z.infer<typeof projectActivityResponse>[number];
export type ProjectTimelineEntry = z.infer<typeof projectTimelineResponse>[number];
export type ProjectHistoryEntry = z.infer<typeof projectHistoryResponse>[number];
export const costInput = z.strictObject({
  project_id: id.nullable().optional(), source: title, reference: title,
  cost_center: short.optional(), name: title, cents,
});
export const projectCostInput = costInput.pick({ reference: true, name: true, cents: true });
export const manualCostInput = projectCostInput.extend({ project_id: id.nullable() });
const manualCostRevision = z.string().regex(/^[a-f0-9]{64}$/);
export const checkedManualCostInput = manualCostInput.extend({ revision: manualCostRevision.optional() });
export const checkedManualCostResponse = z.discriminatedUnion('status',[
  z.strictObject({ status: z.literal('saved') }),
  z.strictObject({ status: z.literal('confirm'), current: z.strictObject({name:z.string(),cents:z.number().int(),revision:manualCostRevision}) }),
]);
export type CheckedManualCost = z.infer<typeof checkedManualCostInput>;
export type CheckedManualCostResult = z.infer<typeof checkedManualCostResponse>;
export type CostEntry = z.infer<typeof costInput>;
export type CostImportKey = Pick<CostEntry,'source'|'reference'>;
export const costImportDocument = z.strictObject({name:z.string(),cents:z.int32(),cost_center:z.string()});
export type CostImportDocument = z.infer<typeof costImportDocument>;
const expectedCostImportDocument = costImportDocument.nullable()
  .describe('Geprüfter Belegstand vor der Übernahme. Null bedeutet, dass es den Beleg noch nicht gab.');
const checkedCostInput = costInput.extend({expected_document:expectedCostImportDocument});
export type CheckedCostEntry = z.infer<typeof checkedCostInput>;
export const costImportConflictResponse = z.strictObject({
  error:z.string(),code:z.literal('cost_import_conflict'),source:z.string(),reference:z.string(),
  current_document:costImportDocument.nullable(),
});
export const costImportResponse = z.array(costImportDocument.extend({
  id,source:z.string(),reference:z.string(),project_id:id.nullable(),auto_assignment_blocked:z.boolean(),
}));
export const costListHabenLinks = z.literal('haben-links').optional().describe(
  'Mit haben-links zusätzlich den Gruppenbezug gespeicherter Haben-Kosten lesen.',
);
export const costListResponse = z.array(costImportResponse.element.extend({haben_linked:z.boolean().optional()}));
export const costBatchLimit = 500;
function costEntries<T extends z.ZodType<CostImportKey>>(entry:T) {
  return z.array(entry).min(1).max(costBatchLimit).superRefine((entries,ctx)=>{
    const rowsByKey=new Map<string,number[]>();
    for (const [index,entry] of entries.entries()) {
      // Bun kodiert einzelne UTF-16-Surrogate als Ersatzzeichen, bevor PostgreSQL den Schlüssel vergleicht.
      const key=JSON.stringify([entry.source.toWellFormed(),entry.reference.toWellFormed()]);
      const rows=rowsByKey.get(key) ?? [];
      rows.push(index+1);
      rowsByKey.set(key,rows);
    }
    for (const rows of rowsByKey.values()) {
      if (rows.length>1) ctx.addIssue({
        code:'custom',message:`Zeilen ${rows.join(', ')} haben dieselbe Quelle und Belegreferenz.`,
      });
    }
  }).describe('Jede Kombination aus Quelle und Belegreferenz darf innerhalb einer Anfrage nach Entfernen äußeren Leerraums höchstens einmal vorkommen. '
    +'Bei der UTF-8-Kodierung werden einzelne UTF-16-Surrogate durch U+FFFD ersetzt. Die Zeilennummern beginnen bei 1.');
}
export const costBatch = z.strictObject({entries:costEntries(costInput)});

export const controllingAmountFormat = z.literal('exact').optional().describe(
  'Ohne Parameter liefert Desk JSON-Zahlen. Mit exact liefert Desk alle Beträge als exakte Cent-Zeichenketten.',
);

function controllingAmounts(amount: z.ZodType) {
  return z.strictObject({
    planned_buy: amount.describe('Geplanter Einkauf in Cent.'),
    planned_sell: amount.describe('Geplanter Verkauf in Cent.'),
    actual: amount.describe('Ist-Kosten in Cent, einschließlich Gutschriften.'),
    difference: amount.describe('Ist-Kosten minus geplanter Einkauf in Cent.'),
  });
}

export const controllingResponse = z.union([
  controllingAmounts(z.number()).describe('Standardabruf als JSON-Zahlen. Bei sehr großen Summen können Cent gerundet werden.'),
  controllingAmounts(z.string().regex(/^(?:0|-?[1-9][0-9]*)$/)).describe('Exakter Abruf mit amount_format=exact als ganze Cent mit optionalem Minuszeichen.'),
]);
export const checkedCostBatch = z.strictObject({entries:costEntries(checkedCostInput)});
const costImportKey=costInput.pick({source:true,reference:true}).refine(
  ({source,reference})=>!source.includes('\0') && !reference.includes('\0'),
  'Quelle und Belegreferenz enthalten ein ungültiges Zeichen.',
);
export const costImportPreviewInput=z.strictObject({entries:costEntries(costImportKey)});
export const costAssignmentState=z.strictObject({project_id:id.nullable(),auto_assignment_blocked:z.boolean()});
export type CostAssignmentState=z.infer<typeof costAssignmentState>;
export const costAssignmentConflictResponse=z.strictObject({
  error:z.string(),code:z.literal('cost_assignment_conflict'),current_assignment:costAssignmentState,
});
export const costAssignment = z.strictObject({
  project_id:id.nullable(),expected_assignment:costAssignmentState.optional(),
});
export const habenOfferInput = z.strictObject({ id });
const habenOrigin=z.url().max(500);
const habenContactFields=z.strictObject({name:z.string(), email:z.string(), phone:z.string()});
const habenComparison=z.strictObject({desk:habenContactFields,haben:habenContactFields});
const habenContactPreference={prefer:z.enum(['desk','haben']),expected_origin:habenOrigin};
export const habenContactInput = z.union([
  z.strictObject({link_id:id.optional(),prefer:z.never().optional(),expected_origin:z.never().optional(),expected_comparison:z.never().optional()}),
  z.strictObject({link_id:id.optional(),...habenContactPreference,expected_comparison:z.never().optional()}),
  z.strictObject({link_id:id,...habenContactPreference,expected_comparison:habenComparison
    .describe('Beide vollständigen Feldstände aus dem zuletzt angezeigten Kontaktvergleich.')}),
]);
export const habenContactResponse = z.union([
  z.strictObject({action:z.enum(['exported','linked','pulled','pushed'])}),
  z.strictObject({action:z.literal('error'),message:z.string()}),
  habenComparison.extend({action:z.literal('conflict'),haben_id:id,origin:habenOrigin,
    comparison_changed:z.literal(true).optional().describe('Der bestätigte Vergleich war veraltet. Desk hat keine Kontaktfelder übernommen.')}),
]);
export type HabenContactRequest=z.infer<typeof habenContactInput>;
export type HabenContactResult=z.infer<typeof habenContactResponse>;
export const zammadRecordId = z.number().int().positive();
export const ticketId = zammadRecordId.max(2_147_483_647);
export const zammadRevision = z.uuid();
export const zammadLinkInput = z.strictObject({ id:ticketId });
export const zammadTicketLinkInput = zammadLinkInput.extend({
  creation_revision:zammadRevision.optional(),expected_unlinked:z.literal(true).optional(),
});
export const zammadTicketResponse = z.strictObject({
  id:ticketId,number:z.string(),title:z.string(),revision:zammadRevision,url:z.url(),
});
export const zammadTicketCreationStatus = z.discriminatedUnion('state',[
  z.strictObject({state:z.enum(['idle','different-origin'])}),
  z.strictObject({state:z.literal('pending'),revision:zammadRevision}),
]);
export const zammadConversationResponse = z.strictObject({
  ticket:zammadTicketResponse.optional(),
  problem:z.string().optional(),
  articles:z.array(z.object({
    id:zammadRecordId,body:z.string(),subject:z.string().nullable().optional(),from:z.string().nullable().optional(),
    content_type:z.string().optional(),created_at:z.string().optional(),
    kind:z.enum(['unknown','internal-note','internal','other','incoming-email','outgoing-email']),
    reply:z.object({recipient:z.email(),subject:z.string()}).optional(),
    attachments:z.array(z.object({id:zammadRecordId.optional(),filename:z.string()})).optional(),
  })),
  outgoing:z.array(z.object({
    id,status:z.enum(['pending','unknown','sent','failed']),recipient:z.string().nullable(),subject:z.string(),attempted_at:z.iso.datetime(),
  })),
});
export const zammadTicketCreationLoginCode='zammad_ticket_create_login_unavailable';
export const zammadHistoryUnavailableCode='zammad_history_unavailable';
export const zammadHistoryUnavailableResponse=zammadConversationResponse.pick({outgoing:true}).extend({
  error:z.string(),code:z.literal(zammadHistoryUnavailableCode),revision:zammadRevision,
});
export const zammadUnlinkInput = zammadLinkInput.extend({ revision:zammadRevision });
export const zammadCreateInput = z.strictObject({ title, customer: z.email().max(254), note: memo.min(1) });
export const zammadNoteInput = z.strictObject({ id, ticketId, revision:zammadRevision, body: memo.min(1) });
export const zammadMessage = z.strictObject({
  id, revision:zammadRevision, recipient: z.email().max(254), subject: title, body: memo.min(1),
  replyArticleId: z.number().int().positive().max(2_147_483_647).optional(),
  attachment: z.strictObject({ name: z.string().max(180).regex(/^[^/\\\r\n]+\.pdf$/i), data: z.base64().max(6_990_508) }).optional(),
});
