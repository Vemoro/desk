import type { z } from 'zod';
import type { stockTransferInput } from './contracts';
import { first, rows, type Query } from './db';
import { DeskError, required } from './errors';
import { item, physical, planningWrite, reservedCapacity } from './stock';

type Transfer = z.infer<typeof stockTransferInput>;
type TransferMovement = {id:string;action:'transfer_out'|'transfer_in'};

export async function transferStock(query:Query,input:Transfer,actorId:string,key?:string) {
  const normalized={
    item_id:input.item_id.toLowerCase(),source_location_id:input.source_location_id.toLowerCase(),
    destination_location_id:input.destination_location_id.toLowerCase(),quantity:input.quantity,
  };
  return planningWrite('stock-transfers',key ? {actorId,key} : undefined,normalized,async transaction=>{
    const {item_id,source_location_id,destination_location_id,quantity}=normalized;
    if (source_location_id===destination_location_id) {
      throw new DeskError(400,'Quell- und Ziellager müssen verschieden sein.');
    }
    const material=await item(transaction,item_id);
    const locations=await first<{count:number}>(transaction,
      'SELECT count(*)::integer AS count FROM locations WHERE id IN ($1,$2)',[source_location_id,destination_location_id]);
    if (locations?.count!==2) throw new DeskError(404,'Quell- oder Ziellager fehlt.');
    if (material.inventory_number && quantity!==1) {
      throw new DeskError(409,'Ein Einzelgerät kann nur einzeln umgelagert werden.');
    }
    const count=await physical(transaction,item_id,source_location_id);
    const reserved=await reservedCapacity(transaction,material,source_location_id);
    if (count-reserved<quantity) {
      throw new DeskError(409,'Am Quellort reicht der Bestand nach Abzug der Festreservierungen nicht aus.');
    }
    const destinationCount=await physical(transaction,item_id,destination_location_id);
    if (destinationCount>2_147_483_647-quantity) {
      throw new DeskError(409,'Am Zielort würde der maximal darstellbare Bestand überschritten.');
    }
    const transfer_id=crypto.randomUUID();
    const movements=await rows<TransferMovement>(transaction,
      `INSERT INTO movements (item_id,location_id,actor_id,action,quantity,transfer_id,created_at)
      VALUES ($1,$2,$3,'transfer_out',$4,$5,statement_timestamp()),($1,$6,$3,'transfer_in',$4,$5,statement_timestamp())
      RETURNING id,action`,
      [item_id,source_location_id,actorId,quantity,transfer_id,destination_location_id]);
    const outgoing_id=required(movements.find(row=>row.action==='transfer_out')).id;
    const incoming_id=required(movements.find(row=>row.action==='transfer_in')).id;
    return {transfer_id,outgoing_id,incoming_id};
  },query);
}
