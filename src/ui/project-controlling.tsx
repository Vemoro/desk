import { useEffect, useRef, useState } from 'react';
import { downloadBlob, euros, type Row } from './client';
import { csvFile, csvText } from './csv';
import { CostReference, costSourceLabel } from './haben-cost-details';
import { Field } from './field';
import { ListPages, useListPages } from './list-pages';
import { ListEmpty } from './list-page';
import type { Data } from './projects';
import type { ScopedRead } from './scoped-read';
import { CostLoadNotice } from './cost-load-notice';
import { ManualCostForm } from './manual-cost-form';
import { Panel, Table, type Run } from './widgets';

function downloadCosts(costs:Row[]) {
  const lines=costs.map(row=>[
    csvText(row.reference),csvText(row.name),csvText(row.source),(row.cents/100).toFixed(2).replace('.',','),
  ].join(';'));
  downloadBlob('ist-kosten.csv',csvFile(['Belegreferenz;Bezeichnung;Quelle;Netto in Euro',...lines]));
}

export function Controlling({project,data,costLoad,planCurrent,run}:{project:Row;data:Data;costLoad:ScopedRead<Row[]>;planCurrent:boolean;run:Run}) {
  const [source,setSource]=useState('');
  const [query,setQuery]=useState('');
  const searchInput=useRef<HTMLInputElement>(null);
  const lines=data.lines.filter((row)=>row.project_id===project.id);
  const costs=(costLoad.value ?? []).filter((row)=>row.project_id===project.id);
  const sources=[...new Set<string>(costs.map(row=>row.source))].sort();
  const selectedSource=sources.includes(source)?source:'';
  const term=query.trim().toLowerCase();
  const filterActive=Boolean(term || selectedSource);
  const visibleCosts=costs.filter(row=>
    (!selectedSource || row.source===selectedSource)
    && (!term || [row.reference,row.name].some(value=>value.toLowerCase().includes(term))));
  const {rows:pageCosts,...pages}=useListPages(visibleCosts);
  const {setPage}=pages;
  useEffect(()=>{
    if(costLoad.status!=='ready' || source===selectedSource) return;
    setSource(selectedSource);
    setPage(0);
  },[costLoad.status,source,selectedSource,setPage]);
  const budget=(kind:string)=>lines.filter((row)=>row.kind===kind).reduce((sum,row)=>sum+row.quantity*row.unit_cents,0);
  const actual=costs.reduce((sum,row)=>sum+row.cents,0);

  function clearSearch() {
    setQuery('');
    setPage(0);
    searchInput.current?.focus();
  }

  return <>
    <div className="metrics">{[
      ['Einkauf geplant',budget('buy')],['Ist-Kosten',costLoad.status==='ready'?actual:null],['Abweichung',costLoad.status==='ready' && planCurrent ? actual-budget('buy') : null],['Verkauf geplant',budget('sell')],
    ].map(([label,value])=><div className="metric" key={label}><span>{label}</span><strong>{value===null?'–':euros(Number(value))}</strong></div>)}</div>
    {costLoad.status==='ready' && !planCurrent && <p className="subtle" role="status">Die Abweichung wird nach dem Laden der Planwerte angezeigt.</p>}
    <Panel title="Belegbezogene Ist-Kosten" action={<button type="button" disabled={costLoad.status!=='ready' || !visibleCosts.length}
      onClick={()=>downloadCosts(visibleCosts)}>Ist-Kosten der Auswahl als CSV herunterladen</button>}>
      <div className="panel-body">
        <div className="form-grid">
          <Field label="Belege suchen">{props=><input {...props} type="search" ref={searchInput}
            value={query} onChange={event=>{setQuery(event.currentTarget.value);setPage(0);}}/>}</Field>
          <Field label="Kostenquelle filtern">{props=><select {...props} value={selectedSource}
            onChange={event=>{setSource(event.currentTarget.value);setPage(0);}}>
            <option value="">Alle Quellen</option>
            {sources.map(value=><option key={value} value={value}>{value==='haben-api'?costSourceLabel(value):value}</option>)}
          </select>}</Field>
        </div>
        <button className="project-cost-reset" type="button" disabled={!query && !selectedSource}
          onClick={()=>{setSource('');clearSearch();}}>
          Filter zurücksetzen
        </button>
        {sources.includes('haben-api') && <p className="subtle">Haben liefert gebuchten Aufwand, einschließlich Gegenbuchungen.</p>}
        <ManualCostForm projectId={project.id} run={run}/></div>
      <CostLoadNotice {...costLoad}/>
      {costLoad.status==='ready' && <><ListPages {...pages} label="Belegseiten" countLabel="Belege" fallback={searchInput}/>
      {term && costs.length>0 && !visibleCosts.length
        ? <ListEmpty action={<button type="button" onClick={clearSearch}>Suche leeren</button>}>
          Keine Belege für diese Filter.
        </ListEmpty>
        : <Table numeric={[3]} headers={['Belegreferenz','Bezeichnung','Quelle','Netto']} rows={pageCosts.map((row)=>({key:row.id,cells:[<CostReference row={row} run={run}/>,row.name,row.source==='haben-api'?costSourceLabel(row.source):row.source,euros(row.cents)]}))}/>}
      {filterActive&&visibleCosts.length>0&&<div className="panel-body">
        <output>Summe der gefilterten Belege <strong className="cost-subtotal">{euros(visibleCosts.reduce((sum,row)=>sum+row.cents,0))}</strong></output>
      </div>}</>}
    </Panel>
  </>;
}
