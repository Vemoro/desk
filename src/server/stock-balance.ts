import { first, type Query } from './db';
import { DeskError } from './errors';
import { physicalStockLimit } from '../physical-stock';

export const physicalDelta = "CASE WHEN action IN ('receive','return','correct_consume','transfer_in','count_increase') THEN quantity ELSE -quantity END";
export const physicalCount = `COALESCE(sum(${physicalDelta}),0)`;

export async function physical(query:Query,itemId:string,locationId:string) {
  const stock=await first<{count:number}>(query,`SELECT ${physicalCount}::integer AS count
    FROM movements WHERE item_id=$1 AND location_id=$2`,[itemId,locationId]);
  return stock?.count ?? 0;
}

export async function requirePhysicalRoom(query:Query,itemId:string,locationId:string,quantity:number,
  message='Am Lagerort würde der maximal darstellbare Bestand überschritten.') {
  if(await physical(query,itemId,locationId)>physicalStockLimit-quantity) throw new DeskError(409,message);
}
