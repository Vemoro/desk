import { db,first,type Query } from './db';
import { DeskError } from './errors';

export type ProjectWriteRequest = {actorId:string; key:string};

export function writeProjectOnce<T extends object>(request:ProjectWriteRequest,input:object,write:(query:Query)=>Promise<T>) {
  return db.begin(async transaction=>{
    const identity=[request.actorId,request.key];
    const claim=await first(transaction,`INSERT INTO project_create_requests(actor_id,request_key,request_data)
      VALUES($1,$2,$3::jsonb) ON CONFLICT (actor_id,request_key) DO NOTHING RETURNING request_key`,[...identity,input]);
    if(!claim) {
      // Nach einem konkurrierenden INSERT sieht dieses Statement dessen festgeschriebene Antwort.
      const saved=await first<{matches:boolean;response_data:T|null}>(transaction,
        `SELECT request_data=$3::jsonb AS matches,response_data FROM project_create_requests
         WHERE actor_id=$1 AND request_key=$2`,[...identity,input]);
      if(!saved || saved.response_data===null) throw new Error('Gespeichertes Ergebnis der Projektanlage fehlt.');
      if(!saved.matches) throw new DeskError(409,'Der Vorgangsschlüssel wurde bereits mit anderen Angaben verwendet.');
      return saved.response_data;
    }
    const response=await write(transaction);
    await transaction.unsafe(`UPDATE project_create_requests SET response_data=$3::jsonb
      WHERE actor_id=$1 AND request_key=$2`,[...identity,response]);
    return response;
  });
}
