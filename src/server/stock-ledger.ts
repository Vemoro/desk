import { db, first, rows } from './db';
import { DeskError } from './errors';
import type { Movement } from './stock';

export async function listMovements(limit: number, offset: number, cursor?:string) {
  const ledger='SELECT m.*, paired.location_id AS transfer_location_id FROM movements m LEFT JOIN movements paired'
    +' ON paired.transfer_id=m.transfer_id AND paired.action<>m.action';
  const order='ORDER BY m.created_at DESC,m.id';
  async function page(statement:string,values:unknown[]) {
    const movements=await rows<Movement & {transfer_id:string|null;transfer_location_id:string|null;stock_count_id:string|null}>(db,statement,values);
    return movements.map(({transfer_id,transfer_location_id,stock_count_id,...movement})=>({
      ...movement,
      ...(transfer_id ? {transfer_id,transfer_location_id} : {}),
      ...(stock_count_id ? {stock_count_id} : {}),
    }));
  }
  if(cursor===undefined || cursor==='start') {
    return page(`${ledger} ${order} LIMIT $1 OFFSET $2`, [limit,offset]);
  }
  // Ein JavaScript-Date würde Mikrosekunden am Seitenende abschneiden.
  const anchor=await first<{created_at:string}>(db,'SELECT created_at::text FROM movements WHERE id=$1',[cursor]);
  if(!anchor) throw new DeskError(400,'Die Lagerbewegung für die Fortsetzung wurde nicht gefunden.');
  return page(`${ledger}
    WHERE m.created_at<$2::timestamptz OR (m.created_at=$2::timestamptz AND m.id>$3)
    ${order} LIMIT $1`, [limit,anchor.created_at,cursor]);
}
