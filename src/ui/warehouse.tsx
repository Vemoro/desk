import { Field } from './field';
import { useEffect, useId, useRef, useState } from 'react';
import { deliveryReferenceError } from '../delivery-reference';
import { api, downloadBlob, inventoryLabel, inventoryName, moment, movementStages, name } from './client';
import { csvFile, csvText } from './csv';
import type { Data } from './projects';
import { Expand, Form, hasPendingWrite, options, Panel, RowActions, Table, type Run } from './widgets';
import { ListEmpty, PageHeading, openListForm } from './list-page';
import { projectHash } from './project-views';
import { articleChoices } from './object-choice';
import { WarehouseBooking, bookingPeriod, type PrepareReturn } from './warehouse-booking';
import { WarehouseCount } from './warehouse-count';
import { CountMovementAction, CountMovementDialog } from './warehouse-count-history';
import { WarehouseLocationRename } from './warehouse-location-rename';
import { PhysicalStock, WarehouseMinimum } from './warehouse-minimum';
import { WarehouseTransfer } from './warehouse-transfer';
import { downloadWarehouseStock } from './warehouse-stock-export';

type WarehouseProps={data:Data;run:Run;accountId:string};
type WarehouseMovementProps=WarehouseProps & {filters:MovementFilterValues;onFilter:(filters:MovementFilterValues)=>void};

export function Warehouse(props:WarehouseMovementProps) {
  const prepareReturn=useRef<PrepareReturn>(null);
  const bookings=props.data.reservations.filter(row=>row.item_id&&(row.status==='firm'||row.checked_out>0));
  return <>
    <WarehouseStock {...props} bookings={bookings} prepareReturn={prepareReturn}/>
    <OpenCheckouts data={props.data} bookings={bookings} onReturn={id=>prepareReturn.current?.(id)}/>
    <WarehouseMovements key={props.accountId} {...props}/>
  </>;
}

type Bookings=Data['reservations'];

function WarehouseStock({data,run,accountId,bookings,prepareReturn}:WarehouseProps & {bookings:Bookings;prepareReturn:React.Ref<PrepareReturn>}) {
  const addLocation=useRef<HTMLDetailsElement>(null);
  const addItem=useRef<HTMLDetailsElement>(null);
  const receive=useRef<HTMLDetailsElement>(null);
  const stockSearch=useRef<HTMLInputElement>(null);
  const [stockQuery,setStockQuery]=useState('');
  const [stockLocation,setStockLocation]=useState('');
  const [onlyAvailable,setOnlyAvailable]=useState(false);
  const [onlyBelowMinimum,setOnlyBelowMinimum]=useState(false);
  const itemsById=new Map(data.items.map((item)=>[item.id,item]));
  const stockTerm=stockQuery.trim().toLowerCase();
  const stockFilterActive=Boolean(stockTerm || stockLocation || onlyAvailable || onlyBelowMinimum);
  const visibleStock=data.stock.filter((row)=>{
    const item=itemsById.get(row.item_id);
    return (!onlyAvailable || row.free>0)
      && (!onlyBelowMinimum || row.below_minimum===true)
      && (!stockLocation || row.location_id===stockLocation)
      && (!stockTerm || [item?.name,item?.code,item?.inventory_number]
        .some((value)=>value?.toLowerCase().includes(stockTerm)));
  });
  const next=data.items.length===0
    ? {form:addItem,label:'Neuer Artikel',hint:'Lege einen Artikel an, um Wareneingänge zu buchen.'}
    : data.locations.length===0
      ? {form:addLocation,label:'Neuer Lagerort',hint:'Lege einen Lagerort an, um Wareneingänge zu buchen.'}
      : {form:receive,label:'Wareneingang erfassen',hint:'Hier erscheint der gebuchte Bestand je Lagerort.'};
  const openNext=()=>openListForm(next.form);
  return <>
    <PageHeading title="Projektlager" action={<button type="button" className="primary" onClick={openNext}>{next.label}</button>}/>
    <Panel title="Bestand je Lagerort" action={<div className="actions">
      <WarehouseLocationRename locations={data.locations} run={run}/>
      <WarehouseMinimum key={accountId} items={data.items} locations={data.locations} run={run} accountId={accountId}/>
      <WarehouseCount key={`count:${accountId}`} data={data} run={run} accountId={accountId}/>
    </div>}>
    <div className="panel-body compact-actions">
      <Expand title="Lagerort anlegen" detailsRef={addLocation}><Form caption="Lagerort speichern" fields={[{name:'name',label:'Lagerort',required:true}]}
        submit={(input)=>run(()=>api('locations','POST',input),'Lagerort angelegt.')}/></Expand>
      <Expand title="Artikel anlegen" detailsRef={addItem}><Form caption="Artikel speichern" fields={[
        {name:'name',label:'Artikelname',required:true},{name:'code',label:'Artikelnummer',required:true},
        {name:'kind',label:'Artikelart',choices:[{value:'equipment',label:'Gerät'},{value:'consumable',label:'Verbrauchsmaterial'}],required:true},
        {name:'inventory_number',label:'Inventarnummer für Einzelgerät'},
      ]} submit={(input)=>run(()=>api('items','POST',{...input,inventory_number:input.inventory_number||null}),'Artikel angelegt.')}/></Expand>
      <Expand title="Wareneingang" detailsRef={receive}><Form caption="Wareneingang buchen" retryScope={`movements:${accountId}:receive`} fields={[
        {name:'item_id',label:'Artikel',searchChoices:articleChoices(data.items),required:true},{name:'location_id',label:'Lagerort',choices:options(data.locations),required:true},
        {name:'quantity',label:'Menge',type:'number',min:1,value:1,required:true},{name:'project_id',label:'Projektbezug',choices:options(data.projects)},
        {name:'delivery_reference',label:'Lieferscheinreferenz',validate:deliveryReferenceError},
      ]} submit={(input,key)=>run(()=>api('movements','POST',{action:'receive',item_id:input.item_id,location_id:input.location_id,
        quantity:Number(input.quantity),project_id:input.project_id||undefined,
        delivery_reference:input.delivery_reference||undefined},key),'Wareneingang erfasst.',{reportWriteRejection:true})}/></Expand>
      <WarehouseBooking key={accountId} data={data} bookings={bookings} run={run} accountId={accountId} prepareReturn={prepareReturn}/>
      <WarehouseTransfer key={accountId} data={data} run={run} accountId={accountId}/>
    </div>
    <div className="panel-body form-grid">
      <Field label="Bestand suchen">{props=><input {...props} ref={stockSearch} type="search" value={stockQuery} onChange={(event)=>setStockQuery(event.target.value)}/>}</Field>
      <Field label="Lagerort filtern">{props=><select {...props} value={stockLocation} onChange={(event)=>setStockLocation(event.target.value)}>
        <option value="">Alle Lagerorte</option>
        {options(data.locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
      </select>}</Field>
      <Field label="Nur mit freiem Bestand" className="checkbox-label">{props=><input {...props}
        type="checkbox" checked={onlyAvailable} onChange={(event)=>setOnlyAvailable(event.target.checked)}/>}</Field>
      <Field label="Unter Mindestbestand" className="checkbox-label">{props=><input {...props}
        type="checkbox" checked={onlyBelowMinimum} onChange={(event)=>setOnlyBelowMinimum(event.target.checked)}/>}</Field>
      <button type="button" disabled={!stockQuery&&!stockFilterActive}
        onClick={()=>{
          setStockQuery('');setStockLocation('');setOnlyAvailable(false);setOnlyBelowMinimum(false);stockSearch.current?.focus();
        }}>Filter zurücksetzen</button>
      <div className="form-action">
        <button type="button" disabled={!visibleStock.length} onClick={()=>downloadWarehouseStock(visibleStock,data)}>
          Sichtbaren Bestand als CSV herunterladen
        </button>
      </div>
    </div>
    {visibleStock.length ? <Table numeric={[2,3,4]} headers={['Artikel','Lagerort','Physisch','Reserviert','Frei']} rows={visibleStock.map((row)=>({key:`${row.item_id}/${row.location_id}`,cells:[
      inventoryName(data.items,row.item_id),name(data.locations,row.location_id),<PhysicalStock row={row}/>,row.reserved,<strong>{row.free}</strong>,
    ]}))}/> : stockFilterActive ? <ListEmpty>Kein Bestand für diese Filter.</ListEmpty>
      : <ListEmpty action={<button type="button" onClick={openNext}>{next.label}</button>}>{next.hint}</ListEmpty>}
    </Panel>
  </>;
}

function OpenCheckouts({data,bookings,onReturn}:{data:Data;bookings:Bookings;onReturn:(id:string)=>void}) {
  const [projectFilter,setProjectFilter]=useState('');
  const [locationFilter,setLocationFilter]=useState('');
  const [checkoutItem,setCheckoutItem]=useState('');
  const projectsById=new Map(data.projects.map((project)=>[project.id,project]));
  const openCheckouts=bookings.filter((row)=>row.checked_out>0);
  const displayed=openCheckouts.map(row=>({
    row,article:inventoryName(data.items,row.item_id),location:name(data.locations,row.location_id),
    project:projectsById.get(row.project_id),period:bookingPeriod(row),
  }));
  function displayKey({row,article,location,project,period}:typeof displayed[number]) {
    return JSON.stringify([project?.name,article,location,period,row.checked_out]);
  }
  const occurrences=new Map<string,number>();
  for(const entry of displayed) {
    const key=displayKey(entry);
    occurrences.set(key,(occurrences.get(key)??0)+1);
  }
  const visibleCheckouts=displayed.filter(({row})=>
    (!projectFilter || row.project_id===projectFilter)
    && (!locationFilter || row.location_id===locationFilter)
    && (!checkoutItem || row.item_id===checkoutItem));
  return <Panel title="Offene Ausgaben">
      <div className="panel-body">
        <div className="form-grid">
          <Field label="Projekt filtern">{props=><select {...props} value={projectFilter} onChange={(event)=>setProjectFilter(event.target.value)}>
            <option value="">Alle Projekte</option>
            {options(data.projects).map(({value,label})=><option key={value} value={value}>{label}</option>)}
          </select>}</Field>
          <Field label="Lagerort filtern">{props=><select {...props} value={locationFilter} onChange={(event)=>setLocationFilter(event.target.value)}>
            <option value="">Alle Lagerorte</option>
            {options(data.locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
          </select>}</Field>
          <Field label="Artikel filtern">{props=><select {...props} value={checkoutItem} onChange={(event)=>setCheckoutItem(event.target.value)}>
            <option value="">Alle Artikel</option>
            {data.items.map((item)=><option key={item.id} value={item.id}>
              {inventoryLabel(item)}{item.code ? ` · ${item.code}` : ''}
            </option>)}
          </select>}</Field>
        </div>
        <div className="actions">
          <button type="button" disabled={!projectFilter && !locationFilter && !checkoutItem}
            onClick={()=>{setProjectFilter('');setLocationFilter('');setCheckoutItem('');}}>Filter zurücksetzen</button>
          <span className="subtle" role="status">
            {visibleCheckouts.length===1 ? '1 offene Ausgabe' : `${visibleCheckouts.length} offene Ausgaben`}
          </span>
        </div>
      </div>
      {visibleCheckouts.length ? <Table numeric={[3]} headers={['Projekt','Artikel','Lagerort','Ausgegeben','Zeitraum','Aktion']} rows={visibleCheckouts.map(entry=>{
        const {row,article,location,project,period}=entry;
        const reference=(occurrences.get(displayKey(entry))??0)>1 ? 'Reservierung '+row.id : undefined;
        const description=[project?.name,article,location,period,'Ausgegeben: '+row.checked_out,reference].filter(Boolean).join(' · ');
        return {key:row.id,cells:[
          project ? <a href={`#projects/${project.id}`}>{project.name}</a> : 'Projekt nicht verfügbar',
          article,location,row.checked_out,
          <>{period}{reference && <p className="booking-details">{reference}</p>}</>,
          <RowActions><button type="button" aria-label={'Rückgabe erfassen · '+description}
            onClick={()=>onReturn(row.id)}>Rückgabe erfassen</button></RowActions>,
        ]};
      })}/> : <p className="empty" role="status">{openCheckouts.length?'Keine offenen Ausgaben für diese Filter.':'Es gibt keine offenen Ausgaben.'}</p>}
    </Panel>;
}

export const defaultMovementFilters={query:'',kind:'',project:'',location:'',from:'',to:''};
type MovementFilterValues=typeof defaultMovementFilters;

function MovementFilters({filters,onChange,projects,locations,count,total,invalidRange}:{
  filters:MovementFilterValues;onChange:(filters:MovementFilterValues)=>void;
  projects:Data['projects'];locations:Data['locations'];count:number;total:number;invalidRange:boolean;
}) {
  const search=useRef<HTMLInputElement>(null);
  const timeZoneId=useId();
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;

  const fromDate=useRef<HTMLInputElement>(null);
  const toDate=useRef<HTMLInputElement>(null);
  const [incompleteDate,setIncompleteDate]=useState(false);

  // Native date inputs can hold incomplete segments while their value is empty.
  function trackDateInput() {
    setIncompleteDate(Boolean(fromDate.current?.validity.badInput || toDate.current?.validity.badInput));
  }

  function resetFilters() {
    for(const input of [fromDate.current,toDate.current]) {
      if(input) input.value='';
    }
    setIncompleteDate(false);
    onChange(defaultMovementFilters);
    search.current?.focus();
  }
  return <>
    <div className="form-grid movement-filters">
      <Field label="Lagerbewegungen suchen">{props=><input {...props} ref={search} type="search" value={filters.query}
        onChange={event=>onChange({...filters,query:event.currentTarget.value})}/>}</Field>
      <Field label="Bewegungsart filtern">{props=><select {...props} value={filters.kind}
        onChange={event=>onChange({...filters,kind:event.currentTarget.value})}>
        <option value="">Alle Bewegungsarten</option>
        {Object.entries(movementStages).map(([value,label])=><option key={value} value={value}>{label}</option>)}
      </select>}</Field>
      <Field label="Projekt filtern">{props=><select {...props} value={filters.project}
        onChange={event=>onChange({...filters,project:event.currentTarget.value})}>
        <option value="">Alle Projekte</option>
        <option value="without-project">Ohne Projektbezug</option>
        {options(projects).map(({value,label})=><option key={value} value={value}>{label}</option>)}
      </select>}</Field>
      <Field label="Lagerort filtern">{props=><select {...props} value={filters.location}
        onChange={event=>onChange({...filters,location:event.currentTarget.value})}>
        <option value="">Alle Lagerorte</option>
        {options(locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
      </select>}</Field>
      <Field label="Vom Datum" describedBy={timeZoneId}>{props=><input {...props} type="date" ref={fromDate} value={filters.from} onInput={trackDateInput} onKeyUp={trackDateInput} onBlur={trackDateInput}
        onChange={event=>onChange({...filters,from:event.currentTarget.value})}/>}</Field>
      <Field label="Bis Datum" describedBy={timeZoneId} error={invalidRange?'Das Bis-Datum liegt vor dem Vom-Datum.':undefined}>
        {props=><input {...props} type="date" ref={toDate} value={filters.to} onInput={trackDateInput} onKeyUp={trackDateInput} onBlur={trackDateInput}
          onChange={event=>onChange({...filters,to:event.currentTarget.value})}/>}
      </Field>
    </div>
    <div className="actions">
      <button type="button" disabled={!incompleteDate && !Object.values(filters).some(Boolean)} onClick={resetFilters}>Filter zurücksetzen</button>
      <span className="subtle" id={timeZoneId}>Browser-Zeitzone {timeZone}</span>
      {!invalidRange && <span className="subtle" role="status">{count} von {total} Bewegungen</span>}
    </div>
  </>;
}

function matchesMovementDay(createdAt:string,from:number,to:number) {
  if(!from && !to) return true;
  const date=new Date(createdAt);
  const day=date.getFullYear()*10000+(date.getMonth()+1)*100+date.getDate();
  return day>=from && (!to || day<=to);
}

function downloadMovements(rows:Data['movements'],data:Data) {
  const lines=rows.map(row=>[
    csvText(new Date(row.created_at).toISOString()),
    csvText(movementStages[row.action]),
    csvText(inventoryName(data.items,row.item_id)),
    csvText(name(data.locations,row.location_id)),
    csvText(name(data.projects,row.project_id)),
    row.quantity,
    csvText(row.delivery_reference || '–'),
    csvText(name(data.users,row.actor_id)),
  ].join(';'));
  downloadBlob('lagerbewegungen.csv',csvFile([
    'Zeitpunkt (UTC);Bewegung;Artikel;Lagerort;Projekt;Menge;Lieferschein;Erfasst durch',...lines,
  ]));
}

function useCorrectionFocus(movements:Data['movements'],opened:string,writing:string) {
  const restore=useRef<{id:string;before:Data['movements']}|undefined>(undefined);
  useEffect(()=>{
    const pending=restore.current;
    if(!pending || opened===pending.id || writing) return;
    restore.current=undefined;
    if(document.activeElement!==document.body) return;
    const anchor=document.getElementById(`bewegung-${pending.id}`);
    if(!anchor?.getClientRects().length) return;
    const action=movements===pending.before?null:anchor.closest('tr')?.querySelector<HTMLButtonElement>('[data-correction-action]:not(:disabled)');
    (action??anchor).focus();
  },[movements,opened,writing]);
  return restore;
}

function correctionTotals(movements:Data['movements']) {
  const totals=new Map<string,number>();
  for(const row of movements) {
    if(row.corrects_movement_id) totals.set(row.corrects_movement_id,(totals.get(row.corrects_movement_id)??0)+row.quantity);
  }
  return totals;
}

function filterMovements(data:Data,filters:MovementFilterValues) {
  const {kind,project,location}=filters;
  const from=Number(filters.from.replaceAll('-',''));
  const to=Number(filters.to.replaceAll('-',''));
  const invalidRange=Boolean(from && to && from>to);
  const term=filters.query.trim().toLowerCase();
  const items=new Map(data.items.map(item=>[item.id,item]));
  const visibleMovements=invalidRange ? [] : data.movements.filter(row=>{
    const item=items.get(row.item_id);
    return (!kind || row.action===kind)
      && matchesMovementDay(row.created_at,from,to)
      && (!project || (project==='without-project' ? !row.project_id : row.project_id===project))
      && (!location || row.location_id===location)
      && (!term || [item?.name,item?.code,item?.inventory_number,row.delivery_reference]
        .some(value=>value?.toLowerCase().includes(term)));
  });
  return {visibleMovements,invalidRange};
}

function WarehouseMovements({data,run,accountId,filters,onFilter}:WarehouseMovementProps) {
  const [openedCount,setOpenedCount]=useState<{id:string;trigger:HTMLButtonElement}>();
  const [correctionId,setCorrectionId]=useState('');
  const [writingCorrection,setWritingCorrection]=useState('');
  const restoreFocus=useCorrectionFocus(data.movements,correctionId,writingCorrection);
  const correctionProgress=writingCorrection ? `korrektur-laeuft-${writingCorrection}` : undefined;
  const projectsById=new Map(data.projects.map(project=>[project.id,project]));
  const {visibleMovements,invalidRange}=filterMovements(data,filters);
  const visibleMovementIds=new Set(visibleMovements.map(row=>row.id));
  const progressOutsideRow=Boolean(writingCorrection && !visibleMovementIds.has(writingCorrection));
  // Keep an open correction mounted until it closes, including while its row is filtered out.
  const renderedMovements=data.movements.filter(row=>visibleMovementIds.has(row.id) || row.id===correctionId);
  const movements=new Map(data.movements.map(row=>[row.id,row]));
  const corrected=correctionTotals(data.movements);
  return <Panel title="Lagerbewegungen" action={<button type="button" disabled={!visibleMovements.length}
    onClick={()=>downloadMovements(visibleMovements,data)}>CSV herunterladen</button>}>
      <div className="panel-body">
          <MovementFilters filters={filters} onChange={onFilter} projects={data.projects} locations={data.locations}
          count={visibleMovements.length} total={data.movements.length} invalidRange={invalidRange}/>
        {progressOutsideRow && <p id={correctionProgress} className="subtle" role="status">Eine ausgeblendete Korrektur wird noch gebucht.</p>}
      </div>
      {renderedMovements.length > 0 && <Table numeric={[5]} hidden={visibleMovements.length===0}
      headers={['Zeitpunkt','Bewegung','Artikel','Lagerort','Projekt','Menge','Lieferschein','Erfasst durch','Aktion']}
      rows={renderedMovements.map(row=>{
          const linkedProject=projectsById.get(row.project_id);
        const remaining=row.quantity-(corrected.get(row.id) ?? 0);
        const original=movements.get(row.corrects_movement_id);
        const originalLabel=original && `Original vom ${moment(original.created_at)}`;
        const correctable=['receive','consume'].includes(row.action);
        const correctionScope=`movements:${accountId}:correction:${row.id}`;
        return {key:row.id,hidden:!visibleMovementIds.has(row.id),cells:[
          <span id={`bewegung-${row.id}`} tabIndex={-1}>{moment(row.created_at)}</span>,
          <div><span>{movementStages[row.action]}</span>{original && <small>{visibleMovementIds.has(original.id) ? <a href={`#bewegung-${original.id}`}
            onClick={event=>{
              event.preventDefault();
              const target=document.getElementById(`bewegung-${original.id}`);
              target?.focus({preventScroll:true});
              target?.scrollIntoView({block:'center'});
            }}>{originalLabel}</a> : originalLabel}</small>}
            {row.transfer_location_id && <small>{row.action==='transfer_out'?'Nach':'Aus'} {name(data.locations,row.transfer_location_id)}</small>}
            {row.correction_reason && <small>{row.correction_reason}</small>}</div>,
          <span id={`artikel-bewegung-${row.id}`}>{inventoryName(data.items,row.item_id)}</span>,name(data.locations,row.location_id),
          linkedProject ? <a href={projectHash(linkedProject.id)}>{linkedProject.name}</a> : '–',row.quantity,
          row.delivery_reference ? <span className="delivery-reference">{row.delivery_reference}</span> : '–',name(data.users,row.actor_id),
          row.stock_count_id ? <CountMovementAction row={row} open={setOpenedCount}/> :
          correctable && (remaining > 0 || hasPendingWrite(correctionScope) ? <div>
            <RowActions><button type="button" data-correction-action aria-expanded={correctionId===row.id} disabled={Boolean(writingCorrection)}
              aria-describedby={correctionProgress??`artikel-bewegung-${row.id} bewegung-${row.id}`}
              onClick={()=>setCorrectionId(current=>current===row.id?'':row.id)}>{remaining>0?'Korrigieren':'Korrektur prüfen'}</button></RowActions>
            {writingCorrection===row.id && !progressOutsideRow && <p id={correctionProgress} className="subtle" role="status">Korrektur wird gebucht …</p>}
            {correctionId===row.id && <div className="stock-correction-form"><Form caption="Korrektur buchen"
              retryScope={correctionScope} fields={[
                {name:'quantity',label:'Korrekturmenge',type:'number',required:true,min:1,max:remaining,value:1},
                {name:'reason',label:'Begründung',type:'textarea',required:true},
              ]} submit={async (input,key)=>{
                setWritingCorrection(row.id);
                try {
                  const saved=await run(()=>api(`movements/${row.id}/corrections`,'POST',
                    {quantity:Number(input.quantity),reason:input.reason},key),'Korrektur gebucht.',{reportWriteRejection:true});
                  if(saved) {
                    restoreFocus.current={id:row.id,before:data.movements};
                    setCorrectionId(current=>current===row.id?'':current);
                  }
                  return saved;
                } finally {
                  setWritingCorrection('');
                }
              }}/></div>}
          </div>
            : row.transfer_id ? '–' : <span className="subtle">Vollständig korrigiert</span>),
        ]};
      })}/>}
      {openedCount && <CountMovementDialog countId={openedCount.id} trigger={openedCount.trigger}
        dismiss={()=>setOpenedCount(undefined)} data={data}/>}
      {!invalidRange && visibleMovements.length===0 && <p className="empty" role="status">{data.movements.length?'Keine Lagerbewegungen für diese Filter.':'Es gibt keine Lagerbewegungen.'}</p>}
    </Panel>;
}
