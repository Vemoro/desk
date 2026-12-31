import { first,rows,type Query } from './db';
import { DeskError,required } from './errors';
import { physicalCount } from './stock-balance';
import { item,planningWrite,reservedCapacity } from './stock';
import type { StockCountEntry,StockCountInput,StockCountResult,StockCountState } from './stock-count-contracts';

export class StockCountConflict extends DeskError {
  constructor(public current:StockCountState) {
    super(409,'Der Buchbestand wurde inzwischen geändert oder erneut gezählt.','stock_count_conflict');
  }
}

async function countTarget(query:Query,itemId:string,locationId:string) {
  const article=await item(query,itemId);
  required(await first(query,'SELECT id FROM locations WHERE id=$1',[locationId]),'Lagerort fehlt.');
  if(article.inventory_number!==null) throw new DeskError(400,'Einzelgeräte werden über ihre Inventarnummer verfolgt.');
  return article;
}

async function readCountState(query:Query,itemId:string,locationId:string):Promise<StockCountState> {
  const state=required(await first<{physical:number;movements:string;counts:string}>(query,`
    SELECT ${physicalCount}::integer AS physical,count(*)::text AS movements,
      (SELECT count(*)::text FROM stock_counts WHERE item_id=$1 AND location_id=$2) AS counts
    FROM movements WHERE item_id=$1 AND location_id=$2`,[itemId,locationId]));
  // Beide Zähler stammen aus demselben SQL-Snapshot. Die Paare werden ausschließlich fortgeschrieben.
  return {physical:state.physical,revision:[itemId.toLowerCase(),locationId.toLowerCase(),state.movements,state.counts].join(':')};
}

export async function readStockCount(query:Query,itemId:string,locationId:string) {
  await countTarget(query,itemId,locationId);
  return readCountState(query,itemId,locationId);
}

const countLedger=`SELECT c.*,m.id AS movement_id FROM stock_counts c
  LEFT JOIN movements m ON m.stock_count_id=c.id`;

export async function readStockCountEntry(query:Query,countId:string) {
  return required(await first<StockCountEntry>(query,countLedger+' WHERE c.id=$1',[countId]),'Zählung fehlt.');
}

export async function listStockCountHistory(query:Query,itemId:string,locationId:string,limit:number,offset:number,cursor?:string) {
  await countTarget(query,itemId,locationId);
  const history=`${countLedger} WHERE c.item_id=$1 AND c.location_id=$2`;
  const order='ORDER BY c.created_at DESC,c.id LIMIT $3';
  if(cursor===undefined || cursor==='start') {
    return rows<StockCountEntry>(query,`${history} ${order} OFFSET $4`,[itemId,locationId,limit,offset]);
  }

  // Der SQL-Zeitstempel behält die Mikrosekunden der gespeicherten Zählung.
  const anchor=await first<{created_at:string}>(query,`SELECT created_at::text FROM stock_counts
    WHERE item_id=$1 AND location_id=$2 AND id=$3`,[itemId,locationId,cursor]);
  if(!anchor) throw new DeskError(400,'Die Zählung für die Fortsetzung wurde an diesem Artikel und Lagerort nicht gefunden.');
  return rows<StockCountEntry>(query,`${history}
    AND (c.created_at<$4::timestamptz OR (c.created_at=$4::timestamptz AND c.id>$5))
    ${order}`,[itemId,locationId,limit,anchor.created_at,cursor]);
}

export function confirmStockCount(query:Query,itemId:string,locationId:string,input:StockCountInput,actorId:string,key?:string) {
  const normalized={item_id:itemId.toLowerCase(),location_id:locationId.toLowerCase(),...input};
  return planningWrite<StockCountResult>('stock-counts',key?{actorId,key}:undefined,normalized,async transaction=>{
    const {item_id,location_id,counted,reason,expected_revision}=normalized;
    const article=await countTarget(transaction,item_id,location_id);
    const current=await readCountState(transaction,item_id,location_id);
    if(expected_revision!==current.revision) throw new StockCountConflict(current);
    if(counted<current.physical && counted<await reservedCapacity(transaction,article,location_id)) {
      throw new DeskError(409,'Der gezählte Bestand würde eine feste Reservierung ungedeckt lassen.','stock_count_capacity');
    }
    const count=required(await first<{id:string}>(transaction,`
      INSERT INTO stock_counts (item_id,location_id,actor_id,physical,counted,reason)
      VALUES($1,$2,$3,$4,$5,$6) RETURNING id`,[item_id,location_id,actorId,current.physical,counted,reason]));
    const difference=counted-current.physical;
    if(difference===0) return {id:count.id,movement_id:null};

    const movement=required(await first<{id:string}>(transaction,`
      INSERT INTO movements (item_id,location_id,actor_id,action,quantity,stock_count_id,created_at)
      SELECT item_id,location_id,actor_id,$2,$3,id,created_at FROM stock_counts WHERE id=$1 RETURNING id`,
      [count.id,difference>0?'count_increase':'count_decrease',Math.abs(difference)]));
    return {id:count.id,movement_id:movement.id};
  },query);
}
