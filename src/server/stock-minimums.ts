import { first, type Query } from './db';
import { DeskError, required } from './errors';
import type { StockMinimumInput, StockMinimumState } from './stock-minimum-contracts';

export class StockMinimumConflict extends DeskError {
  constructor(public current:StockMinimumState) {
    super(409,'Der Mindestbestand wurde inzwischen geändert.','stock_minimum_conflict');
  }
}

async function verifyPair(query:Query,itemId:string,locationId:string,writing=false) {
  // Lock the item even if the pair has no setting yet. Stock bookings can still reference the item.
  const material=required(await first<{inventory_number:string|null}>(query,
    'SELECT inventory_number FROM items WHERE id=$1'+(writing?' FOR NO KEY UPDATE':''),[itemId]),'Artikel fehlt.');
  required(await first(query,'SELECT id FROM locations WHERE id=$1',[locationId]),'Lagerort fehlt.');
  if(material.inventory_number!==null) throw new DeskError(400,'Einzelgeräte haben keinen Mindestbestand.');
}

function storedMinimum(query:Query,itemId:string,locationId:string):Promise<StockMinimumState|undefined> {
  return first<StockMinimumState>(query,'SELECT minimum,revision FROM stock_minimums WHERE item_id=$1 AND location_id=$2',
    [itemId,locationId]);
}

const unset={minimum:null,revision:null};

export async function readStockMinimum(query:Query,itemId:string,locationId:string) {
  await verifyPair(query,itemId,locationId);
  return await storedMinimum(query,itemId,locationId) ?? unset;
}

export async function changeStockMinimum(query:Query,itemId:string,locationId:string,input:StockMinimumInput) {
  await verifyPair(query,itemId,locationId,true);
  const current=await storedMinimum(query,itemId,locationId) ?? unset;
  if((input.expected_revision?.toLowerCase() ?? null)!==current.revision) throw new StockMinimumConflict(current);
  if(current.minimum===input.minimum) return current;

  // Keep the new revision when a minimum is cleared, so an older form cannot recreate it unnoticed.
  return required(await first<StockMinimumState>(query,`
    INSERT INTO stock_minimums (item_id,location_id,minimum) VALUES($1,$2,$3)
    ON CONFLICT (item_id,location_id) DO UPDATE SET minimum=EXCLUDED.minimum,revision=gen_random_uuid()
    RETURNING minimum,revision`,[itemId,locationId,input.minimum]));
}
