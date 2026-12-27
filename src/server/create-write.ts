import { db,first,type Query } from './db';
import { DeskError } from './errors';

export type CreateWriteRequest = {actorId:string; key:string};

export function writeCreationOnce<T extends object>(
  table:'project_create_requests'|'contact_create_requests'|'task_create_requests'|'kanban_checklist_requests'|'calculation_copy_requests',
  request:CreateWriteRequest,
  input:object,
  write:(query:Query)=>Promise<T>,
) {
  return db.begin(async transaction=>{
    const identity=[request.actorId,request.key];
    const claim=await first(transaction,`INSERT INTO ${table}(actor_id,request_key,request_data)
      VALUES($1,$2,$3::jsonb) ON CONFLICT (actor_id,request_key) DO NOTHING RETURNING request_key`,[...identity,input]);
    if(!claim) {
      // Nach einem konkurrierenden INSERT sieht dieses Statement dessen festgeschriebene Antwort.
      const saved=await first<{matches:boolean;response_data:T|null}>(transaction,
        `SELECT request_data=$3::jsonb AS matches,response_data FROM ${table}
         WHERE actor_id=$1 AND request_key=$2`,[...identity,input]);
      if(!saved || saved.response_data===null) throw new Error('Gespeichertes Ergebnis der Anlage fehlt.');
      if(!saved.matches) throw new DeskError(409,'Der Vorgangsschlüssel wurde bereits mit anderen Angaben verwendet.');
      return saved.response_data;
    }
    const response=await write(transaction);
    await transaction.unsafe(`UPDATE ${table} SET response_data=$3::jsonb
      WHERE actor_id=$1 AND request_key=$2`,[...identity,response]);
    return response;
  });
}
