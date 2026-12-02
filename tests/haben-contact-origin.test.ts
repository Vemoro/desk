import { expect,test } from 'bun:test';
import { db,rows } from '../src/server/db';
import { applyHabenContactOrigins,previewHabenContactOrigins } from '../src/server/haben-contact-origin';

if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Isolierte Testdatenbank erforderlich.');
}

const origin='https://haben.example.test';
const other='https://haben-anders.example.test';
type ContactState={id:string;haben_id:string|null;haben_export_pending:boolean;haben_origin:string|null;name:string};

test('Übernimmt nur die explizit bestätigten Altzuordnungen und kann dieselbe Vorschau wiederholen',async()=>{
  const [linked,pending,unselected]=[crypto.randomUUID(),crypto.randomUUID(),crypto.randomUUID()];
  const foreignId=crypto.randomUUID();
  const previous=process.env.HABEN_URL;
  const ids=[linked,pending,unselected];
  const saved=()=>rows<ContactState>(db,`
    SELECT id,haben_id,haben_export_pending,haben_origin,name
    FROM contacts WHERE id=ANY($1::uuid[]) ORDER BY id
  `,[ids]);
  try {
    process.env.HABEN_URL=origin;
    await db.unsafe(`
      INSERT INTO contacts(id,name,haben_id,haben_export_pending) VALUES
      ($1,'Musterkontakt',$4,false),($2,'Ausstehender Export',NULL,true),($3,'Nicht ausgewählt',NULL,true)
    `,[...ids,foreignId]);
    const preview=await previewHabenContactOrigins(origin+'/',[linked,pending]);
    const initial=await saved();
    expect(preview.origin).toBe(origin);
    expect(preview.contacts.map(contact=>contact.id)).toEqual([linked,pending].sort());
    expect(initial.every(contact=>contact.haben_origin===null)).toBe(true);

    process.env.HABEN_URL=other;
    await expect(applyHabenContactOrigins(origin,preview)).rejects.toThrow('konfigurierte Haben-Adresse');
    expect(await saved()).toEqual(initial);
    process.env.HABEN_URL=origin;

    await db.unsafe('UPDATE contacts SET name=$2 WHERE id=$1',[pending,'Geänderter Export']);
    const changed=await saved();
    await expect(applyHabenContactOrigins(origin,preview)).rejects.toThrow('seit der Vorschau geändert');
    expect(await saved()).toEqual(changed);

    const updatedPreview=await previewHabenContactOrigins(origin,[linked,pending]);
    expect(await applyHabenContactOrigins(origin,updatedPreview)).toEqual({origin,updated:2});
    expect(await saved()).toEqual(changed.map(contact=>({...contact,
      haben_origin:contact.id===unselected ? null : origin,
    })));
    expect(await applyHabenContactOrigins(origin,updatedPreview)).toEqual({origin,updated:0});
  } finally {
    if (previous===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previous;
    await db.unsafe('DELETE FROM contacts WHERE id=ANY($1::uuid[])',[ids]);
  }
});

test('Eine zwischenzeitliche Teilübernahme bestätigt den Rest einer alten Vorschau nicht',async()=>{
  const ids=[crypto.randomUUID(),crypto.randomUUID()];
  const previous=process.env.HABEN_URL;
  try {
    process.env.HABEN_URL=origin;
    await db.unsafe(`
      INSERT INTO contacts(id,name,haben_export_pending) VALUES
      ($1,'Musterexport A',true),($2,'Musterexport B',true)
    `,ids);
    const complete=await previewHabenContactOrigins(origin,ids);
    const partial=await previewHabenContactOrigins(origin,ids.slice(0,1));
    expect(await applyHabenContactOrigins(origin,partial)).toEqual({origin,updated:1});
    await expect(applyHabenContactOrigins(origin,complete)).rejects.toThrow('seit der Vorschau geändert');
    expect((await previewHabenContactOrigins(origin,ids.slice(1))).contacts.map(contact=>contact.id)).toEqual(ids.slice(1));
  } finally {
    if (previous===undefined) delete process.env.HABEN_URL; else process.env.HABEN_URL=previous;
    await db.unsafe('DELETE FROM contacts WHERE id=ANY($1::uuid[])',[ids]);
  }
});
