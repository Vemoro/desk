import type { RefObject } from 'react';
import { api, type Row } from './client';
import type { ScopedRead } from './scoped-read';

export function loadWarehouseStock(signal:AbortSignal) {
  return api<Row[]>('stock','GET',undefined,undefined,undefined,signal);
}

type StockLoadNoticeProps = ScopedRead<Row[]> & {
  id:string;
  inventoryReady:boolean;
  focusAfterRetry:RefObject<HTMLInputElement|null>;
};

export function StockLoadNotice({id,status,value,reload,inventoryReady,focusAfterRetry}:StockLoadNoticeProps) {
  if(!inventoryReady) return <p id={id} className="notice" role="status">Für einen aktuellen Bestand müssen die Stammdaten geladen sein.</p>;
  if(status==='ready') return null;
  const previous=value?.length?' Der angezeigte Bestand kann veraltet sein.':'';
  if(status==='loading') return <p id={id} className="notice" role="status">Lagerbestand wird geladen …{previous}</p>;
  function retry() {
    focusAfterRetry.current?.focus();
    reload();
  }
  return <div className="notice error actions">
    <p id={id} role="alert">Lagerbestand konnte nicht geladen werden.{previous}</p>
    <button type="button" onClick={retry}>Lagerbestand erneut laden</button>
  </div>;
}
