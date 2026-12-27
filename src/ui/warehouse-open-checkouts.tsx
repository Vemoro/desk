import { useLayoutEffect, useRef, useState } from 'react';
import { useOpenCheckouts } from './warehouse-checkouts';
import { inventoryLabel, inventoryName, name } from './client';
import { Field } from './field';
import type { Data } from './projects';
import { bookingPeriod } from './warehouse-booking';
import { options, Panel, RowActions, Table } from './widgets';
import { WorkStatus } from './work-status';

type Bookings=Data['reservations'];

export function OpenCheckouts({data,bookings,onReturn,initiallyOnlyEnded=false}:{
  data:Data;bookings:Bookings;onReturn:(id:string)=>void;initiallyOnlyEnded?:boolean;
}) {
  const [projectFilter,setProjectFilter]=useState('');
  const [locationFilter,setLocationFilter]=useState('');
  const [checkoutItem,setCheckoutItem]=useState('');
  const [onlyEnded,setOnlyEnded]=useState(initiallyOnlyEnded);
  const heading=useRef<HTMLHeadingElement>(null);
  useLayoutEffect(()=>{
    if(initiallyOnlyEnded) heading.current?.focus();
  },[initiallyOnlyEnded]);
  const projectsById=new Map(data.projects.map((project)=>[project.id,project]));
  const {checkouts,now}=useOpenCheckouts(bookings);
  const displayed=checkouts.map(({row,deadline})=>({
    row,article:inventoryName(data.items,row.item_id),location:name(data.locations,row.location_id),
    project:projectsById.get(row.project_id),period:bookingPeriod(row),deadline,
  }));
  function displayKey({row,article,location,project,period}:typeof displayed[number]) {
    return JSON.stringify([project?.name,article,location,period,row.checked_out]);
  }
  const occurrences=new Map<string,number>();
  for(const entry of displayed) {
    const key=displayKey(entry);
    occurrences.set(key,(occurrences.get(key)??0)+1);
  }
  const visibleCheckouts=displayed.filter(({row,deadline})=>
    (!projectFilter || row.project_id===projectFilter)
    && (!locationFilter || row.location_id===locationFilter)
    && (!checkoutItem || row.item_id===checkoutItem)
    && (!onlyEnded || deadline<=now));
  return <Panel title="Offene Ausgaben" headingRef={initiallyOnlyEnded?heading:undefined}>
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
          <Field label="Nur ab Einsatzende" className="checkbox-label">{props=><input {...props}
            type="checkbox" checked={onlyEnded} onChange={(event)=>setOnlyEnded(event.target.checked)}/>}</Field>
          <button type="button" disabled={!projectFilter && !locationFilter && !checkoutItem && !onlyEnded}
            onClick={()=>{setProjectFilter('');setLocationFilter('');setCheckoutItem('');setOnlyEnded(false);}}>Filter zurücksetzen</button>
          <span className="subtle" role="status">
            {visibleCheckouts.length===1 ? '1 offene Ausgabe' : `${visibleCheckouts.length} offene Ausgaben`}
          </span>
        </div>
      </div>
      {visibleCheckouts.length ? <Table numeric={[3]} headers={['Projekt','Artikel','Lagerort','Ausgegeben','Zeitraum','Aktion']} rows={visibleCheckouts.map(entry=>{
        const {row,article,location,project,period,deadline}=entry;
        const reference=(occurrences.get(displayKey(entry))??0)>1 ? 'Reservierung '+row.id : undefined;
        const description=[project?.name,article,location,period,'Ausgegeben: '+row.checked_out,reference].filter(Boolean).join(' · ');
        return {key:row.id,cells:[
          project ? <a href={`#projects/${project.id}`}>{project.name}</a> : 'Projekt nicht verfügbar',
          article,location,row.checked_out,
          <>{period}{deadline<=now && <div><WorkStatus label="Einsatzende erreicht" role="attention"/></div>}
            {reference && <p className="booking-details">{reference}</p>}</>,
          <RowActions><button type="button" aria-label={'Rückgabe erfassen · '+description}
            onClick={()=>onReturn(row.id)}>Rückgabe erfassen</button></RowActions>,
        ]};
      })}/> : <p className="empty" role="status">{checkouts.length?'Keine offenen Ausgaben für diese Filter.':'Es gibt keine offenen Ausgaben.'}</p>}
    </Panel>;
}
