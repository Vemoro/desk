import { useRef, useState } from 'react';
import { type StockCountEntry } from '../server/stock-count-contracts';
import { inventoryName, moment, name, type Row } from './client';
import type { Data } from './projects';
import { CountPairFields, countDifference, countPath, countQuantity, emptyCountPair,
  type CountPairFieldsProps } from './warehouse-count-fields';
import { useCountRead } from './warehouse-count-read';
import { FormDialog, RowActions } from './widgets';

const pageSize=10;

export function CountHistory({articles,data}:{articles:CountPairFieldsProps['articles'];data:Data}) {
  const [pair,setPair]=useState(emptyCountPair);
  const path=countPath(pair);
  return <div className="form-grid">
    <CountPairFields articles={articles} locations={data.locations} pair={pair} onChange={setPair}/>
    {path ? <CountHistoryPage key={path} path={path} data={data}/> : <p className="subtle">
      Wähle Artikel und Lagerort, um ihre Zählungen anzuzeigen.
    </p>}
  </div>;
}

function CountHistoryPage({path,data}:{path:string;data:Data}) {
  const [anchors,setAnchors]=useState(['start']);
  const [request,setRequest]=useState(0);
  const heading=useRef<HTMLHeadingElement>(null);
  const cursor=anchors[anchors.length-1];
  const read=useCountRead<StockCountEntry[]>(`${path}/history?limit=${pageSize+1}&cursor=${encodeURIComponent(cursor)}`,request);
  const entries=read?.data;
  const hasNewer=anchors.length>1;
  function show(next:string[]) {
    setAnchors(next);
    setRequest(current=>current+1);
    heading.current?.focus();
  }
  return <div>
    <h3 ref={heading} tabIndex={-1}>Zählungen am gewählten Lagerort</h3>
    {!entries ? <CountReadStatus failed={read?.failed} retry={()=>setRequest(current=>current+1)}/> :
      <CountHistoryList entries={entries.slice(0,pageSize)} data={data}/>}
    {(hasNewer || (entries && entries.length>pageSize)) && <div className="actions">
      {hasNewer && <button type="button" onClick={()=>show(anchors.slice(0,-1))}>Neuere Zählungen</button>}
      {entries && entries.length>pageSize &&
        <button type="button" onClick={()=>show([...anchors,entries[pageSize-1].id])}>Ältere Zählungen</button>}
    </div>}
  </div>;
}

function CountHistoryList({entries,data}:{entries:StockCountEntry[];data:Data}) {
  if(!entries.length) return <p className="subtle" role="status">Für diesen Artikel an diesem Lagerort gibt es keine Zählungen.</p>;
  return <ul className="form-grid">
    {entries.map(entry=><li key={entry.id}><CountEntry entry={entry} data={data}/></li>)}
  </ul>;
}

export function CountMovementAction({row,open}:{row:Row;open:(entry:{id:string;trigger:HTMLButtonElement})=>void}) {
  return <RowActions><button type="button" aria-describedby={`artikel-bewegung-${row.id} bewegung-${row.id}`}
    onClick={event=>open({id:row.stock_count_id,trigger:event.currentTarget})}>Zählung ansehen</button></RowActions>;
}

export function CountMovementDialog({countId,trigger,dismiss,data}:{
  countId:string;trigger:HTMLButtonElement;dismiss:()=>void;data:Data;
}) {
  return <FormDialog title="Zählung zur Lagerbewegung" trigger={trigger} dismiss={dismiss}>
    {()=> <CountMovement countId={countId} data={data}/>}
  </FormDialog>;
}

function CountMovement({countId,data}:{countId:string;data:Data}) {
  const [request,setRequest]=useState(0);
  const read=useCountRead<StockCountEntry>(`stock/counts/${encodeURIComponent(countId)}`,request);
  if(!read?.data) return <CountReadStatus failed={read?.failed} retry={()=>setRequest(current=>current+1)}/>;
  const entry=read.data;
  return <div className="form-grid">
    <div>
      <p>Artikel: {inventoryName(data.items,entry.item_id)}</p>
      <p>Lagerort: {name(data.locations,entry.location_id)}</p>
    </div>
    <CountEntry entry={entry} data={data}/>
  </div>;
}

function CountEntry({entry,data}:{entry:StockCountEntry;data:Data}) {
  return <div>
    <p><strong>{moment(entry.created_at)}</strong> · {name(data.users,entry.actor_id)}</p>
    <p>Physischer Buchbestand: {countQuantity(entry.physical)} · Gezählte Menge: {countQuantity(entry.counted)} · Abweichung: {countDifference(entry.physical,entry.counted)}</p>
    <p className="delivery-reference">Begründung: {entry.reason}</p>
    {entry.movement_id===null && <p className="subtle">Ohne Lagerbewegung</p>}
  </div>;
}

function CountReadStatus({failed,retry}:{failed?:boolean;retry:()=>void}) {
  return failed ? <div>
    <p className="inline-error" role="alert">Die Zähldaten konnten nicht geladen werden.</p>
    <button type="button" onClick={retry}>Erneut laden</button>
  </div> : <p className="subtle" role="status">Zähldaten werden geladen …</p>;
}
