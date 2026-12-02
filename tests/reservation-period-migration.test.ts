import { expect,test } from 'bun:test';
import { db,first } from '../src/server/db';
import { required } from '../src/server/errors';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');

test('Zeitraummigration erhält Reservierungen und vorhandene Verlaufseinträge',async()=>{
  await db.begin(async transaction=>{
    const schema='period_upgrade_'+crypto.randomUUID().replaceAll('-','');
    await transaction.unsafe(`CREATE SCHEMA ${schema}`);
    await transaction.unsafe("SELECT set_config('search_path',$1,true)",[schema]);
    for (const migration of ['001_core.sql','007_project_history.sql']) {
      const file=new URL('../migrations/'+migration,import.meta.url);
      await transaction.unsafe(await Bun.file(file).text()).simple();
    }
    const ids=required(await first<{id:string}>(transaction,`WITH contact AS (
        INSERT INTO contacts(name) VALUES ('Muster Auftragsservice') RETURNING id
      ), project AS (
        INSERT INTO projects(contact_id,name) SELECT id,'Büroinstallation' FROM contact RETURNING id
      ), actor AS (
        INSERT INTO users(email,name,password_hash,role)
          VALUES ('period@example.test','Musterplanung','unused','member') RETURNING id
      )
      INSERT INTO reservations(project_id,user_id,quantity,starts_at,ends_at,status)
      SELECT project.id,actor.id,1,'2031-06-16T08:00:00.123456Z','2031-06-16T11:00:00.654321Z','firm'
        FROM project,actor RETURNING id`));
    await transaction.unsafe(`INSERT INTO project_history(project_id,actor_id,kind,source,status,reservation_id)
      SELECT project_id,user_id,'reservation','desk','firm',id FROM reservations WHERE id=$1`,[ids.id]);
    const oldBooking=await first(transaction,'SELECT to_jsonb(r) AS booking FROM reservations r WHERE id=$1',[ids.id]);
    const oldHistory=await first(transaction,'SELECT * FROM project_history WHERE reservation_id=$1',[ids.id]);

    const file=new URL('../migrations/012_reservation_periods.sql',import.meta.url);
    await transaction.unsafe(await Bun.file(file).text()).simple();

    expect(await first(transaction,"SELECT to_jsonb(r)-'period_revision' AS booking FROM reservations r WHERE id=$1",[ids.id]))
      .toEqual(oldBooking);
    expect(await first(transaction,'SELECT * FROM project_history WHERE reservation_id=$1',[ids.id])).toEqual(oldHistory);
    expect(await first(transaction,'SELECT period_revision IS NOT NULL AS ready FROM reservations WHERE id=$1',[ids.id]))
      .toEqual({ready:true});
    expect(await first(transaction,'SELECT count(*)::integer AS recorded FROM reservation_period_history'))
      .toEqual({recorded:0});
    await transaction.unsafe(`DROP SCHEMA ${schema} CASCADE`);
  });
});
