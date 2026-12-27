import { useEffect, useRef, useState, type RefObject } from 'react';
import { activityCategories, type ActivityCategory } from '../project-activity-categories';
import type { ProjectActivityEntry } from '../server/contracts';
import { api, euros, moment, movementStages, projectStages, reservationStages } from './client';
import { Field } from './field';
import { ListEmpty } from './list-page';
import { Panel, Table } from './widgets';
import { reservationPeriodMoment } from './reservation-period-time';

const pageSize=50;
const sourceLabel={desk:'',haben:'Haben-Abgleich',project:'Automatische Freigabe'};
const categoryLabel:Record<ActivityCategory,string>={
  stage:'Projektstatus',planning:'Ressourcenplanung',warehouse:'Lager',calculation:'Kalkulation',
};
const calculationLabel={
  created:'Kalkulationsposition angelegt',updated:'Kalkulationsposition geändert',
  deleted:'Kalkulationsposition entfernt',copied:'Kalkulationsposition übernommen',
};
type CalculationChange=Extract<ProjectActivityEntry,{kind:'calculation'}>['calculation_change'];

function calculationState({kind,name,quantity,unit_cents}:NonNullable<CalculationChange['before']>) {
  return `${kind==='buy'?'Einkauf':'Verkauf'} · ${name} · ${quantity} × ${euros(unit_cents)} netto`;
}

function calculationDetails({before,after}:CalculationChange) {
  if(!before) return after ? calculationState(after) : '–';
  if(!after) return calculationState(before);
  return <span className="calculation-history-values">
    <span>Vorher {calculationState(before)}</span>
    <span>Jetzt {calculationState(after)}</span>
  </span>;
}

function eventLabel(event:ProjectActivityEntry) {
  if (event.kind==='calculation') return calculationLabel[event.status];
  if (event.kind==='stage') return 'Status geändert';
  if (event.kind==='reservation') return reservationStages[event.status];
  if (event.kind==='reservation_period') return 'Zeitraum geändert';
  return movementStages[event.status];
}

function details(event:ProjectActivityEntry) {
  if (event.kind==='calculation') return calculationDetails(event.calculation_change);
  if (event.kind==='stage') return `${projectStages[event.previous_status ?? '']} → ${projectStages[event.status]}`;
  const resource=event.inventory_number ? `${event.resource_name} (${event.inventory_number})` : event.resource_name;
  if (event.kind==='reservation_period') {
    const {previous_starts_at,previous_ends_at,starts_at,ends_at}=event.period_change;
    return <>{[resource,event.location_name].filter(Boolean).join(' · ')}
      <small>Vorher <time dateTime={previous_starts_at}>{reservationPeriodMoment(previous_starts_at)}</time>
        {' bis '}<time dateTime={previous_ends_at}>{reservationPeriodMoment(previous_ends_at)}</time></small>
      <small>Jetzt <time dateTime={starts_at}>{reservationPeriodMoment(starts_at)}</time>
        {' bis '}<time dateTime={ends_at}>{reservationPeriodMoment(ends_at)}</time></small></>;
  }
  return [resource && (event.location_name ? `${event.quantity} × ${resource}` : resource),
    event.location_name,event.correction_reason].filter(Boolean).join(' · ') || '–';
}

export function ProjectHistory({projectId}:{projectId:string}) {
  const [category,setCategory]=useState<ActivityCategory|''>('');
  const filter=useRef<HTMLSelectElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);

  function showAll() {
    filter.current?.focus();
    setCategory('');
  }

  return <Panel title="Projektverlauf" headingRef={heading}>
    <div className="panel-body">
      <Field label="Ereignisart filtern" className="filter">{props=><select {...props} ref={filter}
        value={category} onChange={event=>setCategory(event.currentTarget.value as ActivityCategory|'')}>
        <option value="">Alle Ereignisse</option>
        {activityCategories.map(value=><option key={value} value={value}>{categoryLabel[value]}</option>)}
      </select>}</Field>
    </div>
    <ActivityPages key={category} projectId={projectId} category={category} heading={heading} showAll={showAll}/>
  </Panel>;
}

function ActivityPages({projectId,category,heading,showAll}:{
  projectId:string; category:ActivityCategory|''; heading:RefObject<HTMLHeadingElement|null>; showAll:()=>void;
}) {
  const [anchors,setAnchors]=useState(['start']);
  const [attempt,setAttempt]=useState(0);
  const [entries,setEntries]=useState<ProjectActivityEntry[]>();
  const [problem,setProblem]=useState('');
  const anchor=anchors[anchors.length-1];

  useEffect(()=>{
    let current=true;
    const query=new URLSearchParams({limit:String(pageSize+1),cursor:anchor});
    if(category) query.set('category',category);
    void api<ProjectActivityEntry[]>(`projects/${projectId}/activity?${query}`).then(
      result=>{if (current) setEntries(result);},
      error=>{if (current) setProblem(error instanceof Error ? error.message : 'Der Projektverlauf konnte nicht geladen werden.');},
    );
    return ()=>{current=false;};
  },[projectId,category,anchor,attempt]);

  function turnPage(next:string[]) {
    heading.current?.focus();
    setEntries(undefined);
    setProblem('');
    if (anchors===next) setAttempt(value=>value+1);
    else setAnchors(next);
  }

  const last=entries && entries.length>pageSize ? entries[pageSize-1] : undefined;
  const hasNewer=anchors.length>1;
  return <>
    {problem ? <div className="panel-body">
      <p className="inline-error" role="alert">{problem}</p>
      <div className="actions"><button type="button" onClick={()=>turnPage(anchors)}>Erneut laden</button></div>
    </div> : entries?.length===0 && category && !hasNewer ?
      <ListEmpty action={<button type="button" onClick={showAll}>Alle Ereignisse</button>}>
        Keine Ereignisse in dieser Kategorie.
      </ListEmpty>
    : entries ? <Table headers={['Zeitpunkt','Ereignis','Details','Ausgelöst von']} rows={entries.slice(0,pageSize).map(event=>({
      key:`${event.kind}:${event.id}`,
      cells:[<time dateTime={event.created_at}>{moment(event.created_at)}</time>, eventLabel(event),
        <span className="booking-details">{details(event)}</span>,
        [event.actor_name ?? 'Ohne Zuordnung',sourceLabel[event.source]].filter(Boolean).join(' · ')],
    }))}/> : <p className="empty" role="status">Projektverlauf wird geladen …</p>}
    {(hasNewer || last) && <div className="panel-body"><div className="actions">
      <button type="button" disabled={!hasNewer} onClick={()=>turnPage(anchors.slice(0,-1))}>Neuere Ereignisse</button>
      <button type="button" disabled={!last} onClick={()=>{if(last) turnPage([...anchors,`${last.kind}:${last.id}`]);}}>Ältere Ereignisse</button>
    </div></div>}
  </>;
}
