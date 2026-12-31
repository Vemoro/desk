import type { RefObject } from 'react';
import { api, type Row } from './client';
import type { Data } from './projects';
import { useScopedRead, type ScopedRead } from './scoped-read';

function loadWarehouseStock(signal:AbortSignal) {
  return api<Row[]>('stock','GET',undefined,undefined,undefined,signal);
}

export function stockCatalogComplete(rows:Row[]|undefined,{items,locations}:Pick<Data,'items'|'locations'>) {
  if(!rows?.length) return true;
  const articleIds=new Set(items.map(item=>item.id));
  const locationIds=new Set(locations.map(location=>location.id));
  return rows.every(row=>articleIds.has(row.item_id) && locationIds.has(row.location_id));
}

export type InventoryStatus = 'ready'|'loading'|'error';

export function useWarehouseStock(session:number|undefined,enabled:boolean,
  {appliedRead,requestedRead,failedRead,refreshRequired}:{appliedRead:number;requestedRead:number;failedRead:number;refreshRequired:boolean},
  endSession:(session:number)=>void,
) {
  const stockLoad=useScopedRead(loadWarehouseStock,session,enabled?'warehouse-stock':undefined,appliedRead,endSession);
  const inventoryStatus:InventoryStatus=requestedRead===appliedRead ? 'ready'
    : !refreshRequired && failedRead===requestedRead ? 'error' : 'loading';
  return {stockLoad,inventoryStatus};
}

type StockLoadNoticeProps = ScopedRead<Row[]> & {
  id:string;
  inventoryStatus:InventoryStatus;
  catalogComplete:boolean;
  reloadInventory:()=>void;
  focusAfterRetry:RefObject<HTMLInputElement|null>;
};

export function StockLoadNotice({id,status,value,reload,inventoryStatus,catalogComplete,reloadInventory,focusAfterRetry}:StockLoadNoticeProps) {
  function retry(load:()=>void) {
    focusAfterRetry.current?.focus();
    load();
  }
  if(inventoryStatus==='error') return <div className="notice error actions">
    <p id={id} role="alert">Stammdaten konnten nicht geladen werden.</p>
    <button type="button" onClick={()=>retry(reloadInventory)}>Stammdaten aktualisieren</button>
  </div>;
  if(inventoryStatus==='loading') return <p id={id} className="notice" role="status">Für einen aktuellen Bestand müssen die Stammdaten geladen sein.</p>;
  const previous=catalogComplete && value?.length?' Der angezeigte Bestand kann veraltet sein.':'';
  if(status==='loading') return <p id={id} className="notice" role="status">Lagerbestand wird geladen …{previous}</p>;
  if(status==='ready') return catalogComplete ? null : <div className="notice actions">
    <p id={id} role="status">Für den Lagerbestand fehlen aktuelle Artikel oder Lagerorte.</p>
    <button type="button" onClick={()=>retry(reloadInventory)}>Stammdaten aktualisieren</button>
  </div>;
  return <div className="notice error actions">
    <p id={id} role="alert">Lagerbestand konnte nicht geladen werden.{previous}</p>
    <button type="button" onClick={()=>retry(reload)}>Lagerbestand erneut laden</button>
  </div>;
}
