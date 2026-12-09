import { z } from 'zod';
import { db, rows, type Query } from './db';
import { DeskError } from './errors';
import { integrationOrigin } from './remote';

const id=z.uuid().transform(value=>value.toLowerCase());
const contactIds=z.array(id).min(1).refine(ids=>new Set(ids).size===ids.length);
const entry=z.strictObject({
  id, haben_id:id.nullable(), haben_export_pending:z.boolean(), version:z.string().regex(/^\d+$/),
});
const selection=z.strictObject({origin:z.string(), contacts:z.array(entry).min(1)});

type Entry=z.infer<typeof entry>;
type ContactOrigin=Entry & {haben_origin:string|null};

export function habenContactOriginProblem(saved:string|null,origin:string) {
  if (!saved) return 'Lass die ursprüngliche Haben-Adresse für diese Kontaktzuordnung bestätigen.';
  if (saved!==origin) return 'Diese Kontaktzuordnung gehört zu einer anderen Haben-Adresse.';
  return null;
}

export function requireHabenContactOrigin(saved:string|null,origin:string) {
  const problem=habenContactOriginProblem(saved,origin);
  if (problem) throw new DeskError(409,problem);
}

function expectedOrigin(address:string) {
  const origin=integrationOrigin(address,'HABEN');
  const configured=process.env.HABEN_URL;
  if (!configured || integrationOrigin(configured,'HABEN')!==origin) {
    throw new DeskError(409,'Die konfigurierte Haben-Adresse stimmt nicht mit der bestätigten Adresse überein.');
  }
  return origin;
}

function selectedContacts(query:Query,ids:string[],lock=false) {
  return rows<ContactOrigin>(query,`
    SELECT id,haben_id,haben_export_pending,haben_origin,xmin::text AS version
    FROM contacts WHERE id=ANY($1::uuid[]) ORDER BY id ${lock ? 'FOR UPDATE' : ''}
  `,[ids]);
}

export async function previewHabenContactOrigins(address:string,ids:string[]) {
  const origin=expectedOrigin(address);
  const chosen=contactIds.parse(ids);
  const contacts=await selectedContacts(db,chosen);
  if (contacts.length!==chosen.length || contacts.some(contact=>
    contact.haben_origin!==null || (!contact.haben_id && !contact.haben_export_pending))) {
    throw new DeskError(409,'Die Auswahl muss aus bestehenden Haben-Zuordnungen oder Exporten ohne bestätigte Adresse bestehen.');
  }
  return {origin,contacts:contacts.map(({id,haben_id,haben_export_pending,version})=>({id,haben_id,haben_export_pending,version}))};
}

export async function applyHabenContactOrigins(address:string,preview:unknown) {
  const origin=expectedOrigin(address);
  const plan=selection.parse(preview);
  if (plan.origin!==origin) throw new DeskError(409,'Die bestätigte Adresse weicht von der Vorschau ab.');
  const ids=contactIds.parse(plan.contacts.map(contact=>contact.id));
  const expected=new Map(plan.contacts.map(contact=>[contact.id,contact]));
  return db.begin(async transaction=>{
    const current=await selectedContacts(transaction,ids,true);
    const unbound=current.filter(contact=>contact.haben_origin===null);
    if (current.length!==ids.length || (unbound.length>0 && unbound.length!==current.length) ||
        current.some(contact=>!matchesPreview(contact,expected.get(contact.id),origin))) {
      throw new DeskError(409,'Die Auswahl hat sich seit der Vorschau geändert. Erstelle eine neue Vorschau.');
    }
    if (unbound.length) {
      await transaction.unsafe('UPDATE contacts SET haben_origin=$1 WHERE id=ANY($2::uuid[])',[origin,ids]);
    }
    return {origin,updated:unbound.length};
  });
}

function matchesPreview(current:ContactOrigin,expected:Entry|undefined,origin:string) {
  if (!expected || (!current.haben_id && !current.haben_export_pending) ||
      current.haben_id!==expected.haben_id || current.haben_export_pending!==expected.haben_export_pending) return false;
  return current.haben_origin===origin || (current.haben_origin===null && current.version===expected.version);
}
