import { createContext, useContext, useEffect, useId, useLayoutEffect, useRef, useState, type FocusEvent, type ReactNode, type RefObject } from 'react';
import { api, ApiError, inventoryLabel, inventoryName, isOpenProject, moment, name, reservationDurationLabel, reservationStages, type Row } from './client';
import { ReservationLookupNotice, useLinkedReservationRow, type ReservationLookup } from './linked-reservation';
import { useReservationBatch } from './reservation-batch';
import { ReservationExport } from './reservation-export';
import { emptyReservationFilters, reservationFilter, ReservationFilters } from './reservation-filters';
import { ReservationPeriodDialog, type PeriodEdit } from './reservation-period';
import { localTimeProblem, parseLocalMinute } from './reservation-period-time';
import { WorkStatus } from './work-status';
import { warehousePreparationHash, warehousePreparationLabels, type WarehousePreparationAction } from './warehouse-preparation-link';
import { ConfirmDialog, Expand, Form, noWrite, options, Panel, RowActions, Table, type Confirmation, type Run } from './widgets';
import type { Data } from './projects';

function reservationTimes(values:Record<string,string>) {
  const start=parseLocalMinute(values.starts_at);
  const end=parseLocalMinute(values.ends_at);
  if(!(end>start)) throw new Error('Das Ende muss nach dem Beginn liegen.');
  return {...values,starts_at:start.toISOString(),ends_at:end.toISOString()};
}

export function ProjectReservations({project,data,run,accountId,lookup}:{
  project:Row;data:Data;run:Run;accountId:string;lookup?:ReservationLookup;
}) {
  const [confirmation,setConfirmation]=useState<ReservationRelease>();
  const {rejected}=useContext(ReservationStatusContext);
  const [periodEdit,setPeriodEdit]=useState<PeriodEdit>();
  const [filters,setFilters]=useState(emptyReservationFilters);
  const resourceSelector=useRef<HTMLSelectElement>(null);
  const link=lookup?.link;
  const [previousLink,setPreviousLink]=useState(link);
  if(previousLink!==link) {
    setPreviousLink(link);
    if(link) {setConfirmation(undefined);setPeriodEdit(undefined);}
  }

  const itemKinds=new Map(data.items.map(item=>[item.id,item.kind]));
  const equipmentIds=new Set(data.items.filter(item=>item.kind==='equipment').map(item=>item.id));
  const filter=reservationFilter(filters,data,equipmentIds);
  const reservations=data.reservations.filter(row=>row.project_id===project.id);
  const visibleReservations=reservations.filter(filter.matches);
  const filtered=Boolean(filters.query.trim() || filters.resource || filters.location || filters.status || filters.day || filters.onlyCheckedOut);
  const blockedPeople=new Set(data.users.filter(person=>person.blocked).map(person=>person.id));
  const batch=useReservationBatch({project,accountId,visible:visibleReservations,labels:data,blockedPeople,link,run,fallbackFocus:resourceSelector});
  const target=link && reservations.find(row=>row.id===link.id);
  const targetRef=useLinkedReservationRow(target ? link : undefined,Boolean(target && filter.matches(target)),
    Boolean(confirmation || periodEdit || batch.isOpen),()=>{if(target) setFilters(filter.show(target));});

  const {rememberStatusFocus,forgetStatusFocus}=useStatusActionFocus(data.reservations,resourceSelector);

  const activePeople=options(data.users.filter(person=>!person.blocked));
  const personTimeZoneId=useId();
  const inventoryTimeZoneId=useId();
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const timeZoneHint=`Die Zeitzone für neue Eingaben ist ${timeZone}.`;
  const retryNote='Die Wiederholung verwendet die ursprünglich bestätigten Zeitpunkte.';
  const timeFields=(describedBy:string)=>[
    {name:'starts_at',label:'Von',type:'datetime-local',required:true,describedBy,validate:localTimeProblem},
    {name:'ends_at',label:'Bis',type:'datetime-local',required:true,describedBy,validate:localTimeProblem},
  ];
  return <Panel title="Ressourcenplanung" action={<ReservationExport rows={visibleReservations} data={data}/>}>
      {lookup && lookup.state!=='ready' && <div className="panel-body"><ReservationLookupNotice lookup={lookup}/></div>}
      <ReservationFilters filters={filters} onChange={setFilters} resourceSelector={resourceSelector}
        locations={data.locations} count={visibleReservations.length} timeZone={timeZone}/>
      <div className="panel-body compact-actions reservation-forms">
      <Expand title="Personal vormerken"><Form caption="Person vormerken" retryScope={`reservations:${accountId}:${project.id}:person`} prepare={reservationTimes} retryNote={retryNote} fields={[
        {name:'user_id',label:'Person',choices:activePeople,required:true},...timeFields(personTimeZoneId),
      ]} submit={(v,key)=>run(()=>api('reservations','POST',{...v,project_id:project.id,quantity:1},key),'Person vorgemerkt.',{reportWriteRejection:true})}>
        <p id={personTimeZoneId} className="subtle wide">{timeZoneHint}</p>
      </Form></Expand>
      <Expand title="Inventar vormerken"><Form caption="Inventar vormerken" retryScope={`reservations:${accountId}:${project.id}:item`} prepare={reservationTimes} retryNote={retryNote} fields={[
        {name:'item_id',label:'Artikel',choices:options(data.items,inventoryLabel),required:true},
        {name:'location_id',label:'Lagerort',choices:options(data.locations),required:true},
        {name:'quantity',label:'Menge',type:'number',value:1,min:1,required:true},...timeFields(inventoryTimeZoneId),
      ]} submit={(v,key)=>run(()=>api('reservations','POST',{...v,project_id:project.id,quantity:Number(v.quantity)},key),'Inventar vorgemerkt.',{reportWriteRejection:true})}>
        <p id={inventoryTimeZoneId} className="subtle wide">{timeZoneHint}</p>
      </Form></Expand>
    </div>{batch.controls}{batch.result}{filtered && !visibleReservations.length ? <p className="empty">Keine Reservierungen für diese Filter.</p>
    : <Table numeric={[2,3]} headers={['Ressource','Zeitraum','Menge','Noch ausgegeben','Status','Aktion']} rows={visibleReservations.map((row)=>({
      key:row.id,cells:[<div className="reservation-batch-cell">{batch.check(row)}
        <div>{row.user_id ? name(data.users,row.user_id) : <><span>{inventoryName(data.items,row.item_id)}</span><small>{name(data.locations,row.location_id)}</small></>}</div>
      </div>,
        <><span ref={target?.id===row.id ? targetRef : undefined} tabIndex={target?.id===row.id ? -1 : undefined}
          data-linked-reservation={target?.id===row.id ? '' : undefined}>{target?.id===row.id &&
            <span className="sr-only">Verlinkte Reservierung · {row.user_id?name(data.users,row.user_id):inventoryName(data.items,row.item_id)} · </span>}
          {moment(row.starts_at)}</span><small>bis {moment(row.ends_at)}</small>
          {Number.isSafeInteger(row.duration_minutes) && row.duration_minutes>=0 && <small>{reservationDurationLabel(row.duration_minutes)}</small>}
        </>,row.quantity,
        equipmentIds.has(row.item_id) ? row.checked_out ?? '–' : '–',
        <WorkStatus label={reservationStages[row.status]} role={row.status==='tentative'?'waiting':row.status==='firm'?'active':'neutral'}/>,
        <ReservationActions row={row} resource={row.user_id?name(data.users,row.user_id):inventoryName(data.items,row.item_id)}
          location={row.item_id?name(data.locations,row.location_id):undefined} preparation={warehouseAction(row,itemKinds.get(row.item_id))}
          canReturn={equipmentIds.has(row.item_id) && row.checked_out>0} canBook={['confirmed','running'].includes(project.stage)} blocked={blockedPeople.has(row.user_id)}
          canReschedule={isOpenProject(project.stage) && row.has_movements===false}
          onFocus={rememberStatusFocus} onBlur={forgetStatusFocus} run={run} confirm={setConfirmation} editPeriod={setPeriodEdit}/>],
    }))}/>}{confirmation && <ConfirmDialog confirmation={confirmation} run={run}
      blockedReason={rejected.has(confirmation.snapshotKey)?staleStatusMessage:undefined}
      dismiss={()=>setConfirmation(undefined)} fallbackFocus={resourceSelector}/>}
    {periodEdit && <ReservationPeriodDialog edit={periodEdit} run={run} accountId={accountId}
      dismiss={()=>setPeriodEdit(undefined)} fallbackFocus={resourceSelector}/>}
    {batch.dialog}</Panel>;
}

function warehouseAction(row:Row,kind:string|undefined):WarehousePreparationAction|undefined {
  if(row.status!=='firm') return undefined;
  if(kind==='equipment') return 'issue';
  if(kind==='consumable') return 'consume';
}

function useStatusActionFocus(reservations:Row[],resourceSelector:RefObject<HTMLSelectElement|null>) {
  const focusedStatusAction=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    const button=focusedStatusAction.current;
    if(!button || button.isConnected) return;
    focusedStatusAction.current=null;
    if(document.activeElement===document.body) {
      resourceSelector.current?.focus();
    }
  },[reservations]);

  function rememberStatusFocus(event:FocusEvent<HTMLButtonElement>) {
    focusedStatusAction.current=event.currentTarget;
  }

  function forgetStatusFocus(event:FocusEvent<HTMLButtonElement>) {
    if(event.relatedTarget && focusedStatusAction.current===event.currentTarget) {
      focusedStatusAction.current=null;
    }
  }

  return {rememberStatusFocus,forgetStatusFocus};
}

function staleReservation(error:unknown):error is ApiError {
  return error instanceof ApiError && error.code==='reservation_status_conflict';
}

type ReservationRelease=Confirmation & {snapshotKey:string};
const staleStatusMessage='Der Zeitraum oder Status wurde inzwischen geändert. Prüfe die Reservierung erneut.';
const ReservationStatusContext=createContext<{
  rejected:ReadonlySet<string>;reject:(key:string)=>void;isRejected:(key:string)=>boolean;
}>({
  rejected:new Set(),reject:()=>{},isRejected:()=>false,
});

export function ReservationStatusProvider({children}:{children:ReactNode}) {
  const [rejected,setRejected]=useState<ReadonlySet<string>>(()=>new Set());
  const current=useRef(rejected);

  function reject(key:string) {
    if(current.current.has(key)) return;
    const updated=new Set([...current.current,key]);
    current.current=updated;
    setRejected(updated);
  }

  return <ReservationStatusContext value={{rejected,reject,isRejected:key=>current.current.has(key)}}>{children}</ReservationStatusContext>;
}

function useReservationStatusAction(row:Row,run:Run) {
  const {rejected,reject,isRejected}=useContext(ReservationStatusContext);
  const [conflict,setConflict]=useState<{target:'firm'|'released';message:string}>();
  const [refreshing,setRefreshing]=useState(false);
  const snapshotKey=`${row.id}:${row.status}:${row.period_revision}`;
  const needsRefresh=!row.period_revision || rejected.has(snapshotKey);

  async function refresh() {
    setRefreshing(true);
    try { await run(async()=>{},undefined,{kind:'read'}); }
    finally { setRefreshing(false); }
  }

  async function changeStatus(status:'firm'|'released',isCurrent:()=>boolean) {
    if(isRejected(snapshotKey)) throw new ApiError(409,staleStatusMessage,'reservation_status_conflict');
    setConflict(undefined);
    const expected={status:row.status,period_revision:row.period_revision};
    try {
      return await api(`reservations/${row.id}`,'PATCH',{status,expected});
    } catch(error) {
      if(staleReservation(error) && isCurrent()) {
        reject(snapshotKey);
        setConflict({target:status,message:error.message});
        await refresh();
      }
      throw error;
    }
  }

  return {changeStatus,conflict,needsRefresh,refresh,refreshing,snapshotKey};
}

function ReservationActions({row,resource,location,preparation,canReturn,canBook,canReschedule,blocked,onFocus,onBlur,run,confirm,editPeriod}:{
  row:Row;resource:string;location?:string;preparation?:WarehousePreparationAction;canReturn:boolean;canBook:boolean;canReschedule:boolean;blocked:boolean;run:Run;
  confirm:(confirmation:ReservationRelease)=>void;editPeriod:(edit:PeriodEdit)=>void;
  onFocus:(event:FocusEvent<HTMLButtonElement>)=>void;onBlur:(event:FocusEvent<HTMLButtonElement>)=>void;
}) {
  const context=useId();
  const errorId=useId();
  const conflictId=useId();
  const {changeStatus,conflict,needsRefresh,refresh,refreshing,snapshotKey}=useReservationStatusAction(row,run);
  const [rejection,setRejection]=useState<{revision:string;message:string}>();
  const bookingError=rejection?.revision===row.period_revision ? rejection?.message : undefined;
  const bookingAttempt=useRef(0);
  const errorNotice=useRef<HTMLParagraphElement>(null);
  const conflictNotice=useRef<HTMLParagraphElement>(null);
  const bookButton=useRef<HTMLButtonElement>(null);
  useEffect(()=>{
    if(bookingError) errorNotice.current?.scrollIntoView({block:'nearest'});
  },[bookingError]);
  useLayoutEffect(()=>{
    const active=document.activeElement;
    if(conflict?.target==='firm' && (active===document.body || active===bookButton.current)) {
      conflictNotice.current?.focus();
    }
  },[conflict]);

  async function book() {
    const attempt=++bookingAttempt.current;
    setRejection(undefined);
    try {
      await run(async isCurrent=>{
        try { return await changeStatus('firm',isCurrent); }
        catch(error) {
          if(staleReservation(error)) return noWrite;
          throw error;
        }
      },'Fest reserviert.',{reportWriteRejection:Boolean(row.item_id)});
    } catch(error) {
      if(attempt===bookingAttempt.current) {
        setRejection({revision:row.period_revision,message:error instanceof Error?error.message:'Die Reservierung konnte nicht festgelegt werden.'});
      }
    }
  }

  const released=row.status==='released';
  if(released && !canReturn) return null;
  const reservation=[resource,location,`${moment(row.starts_at)} bis ${moment(row.ends_at)}`].filter(Boolean).join(' · ');
  const statusDescription=conflict || needsRefresh ? `${context} ${conflictId}` : context;
  return <div><RowActions>
    <span id={context} className="sr-only">{reservation}</span>
    {!released && canReschedule && !blocked && Date.parse(row.starts_at)>Date.now() &&
      <button type="button" aria-describedby={context} onFocus={onFocus} onBlur={onBlur}
        onClick={event=>editPeriod({id:row.id,resource,trigger:event.currentTarget})}>Zeitraum ändern</button>}
    {!released && <button type="button" className="danger" aria-describedby={statusDescription} disabled={needsRefresh || refreshing}
      onFocus={onFocus} onBlur={onBlur} onClick={event=>confirm({
      actionKey:`reservation-release:${row.id}`,title:'Reservierung freigeben',actionLabel:'Reservierung freigeben',danger:true,snapshotKey,
      description:`Die Reservierung „${reservation}“ wird freigegeben. Wenn du die Ressource wieder einplanen möchtest, lege eine neue Reservierung an.`,
      detail:`Angezeigter Status: ${reservationStages[row.status]}.`,
      trigger:event.currentTarget,submit:isCurrent=>changeStatus('released',isCurrent),feedback:'Reservierung freigegeben.',
    })}>Freigeben</button>}
    {preparation && <a className="reservation-action-link" href={warehousePreparationHash(preparation,row.project_id,row.id)} aria-describedby={context}>{warehousePreparationLabels[preparation]}</a>}
    {canReturn && <a className="reservation-action-link" href={warehousePreparationHash('return',row.project_id,row.id)} aria-describedby={context}>{warehousePreparationLabels.return}</a>}
    {row.status==='tentative' && canBook && (blocked ? <span className="subtle">Konto gesperrt</span>
      : <button type="button" ref={bookButton} aria-describedby={bookingError?`${statusDescription} ${errorId}`:statusDescription} disabled={needsRefresh || refreshing}
        onFocus={onFocus} onBlur={onBlur} onClick={book}>Fest reservieren</button>)}
  </RowActions>
    {!released && (conflict || needsRefresh) && <div>
      <p className="inline-error" id={conflictId} ref={conflictNotice} role="alert" tabIndex={-1}>
        {conflict?.message ?? 'Der angezeigte Reservierungsstand ist veraltet.'}
      </p>
      {needsRefresh && <button type="button" disabled={refreshing} onFocus={onFocus} onBlur={onBlur} onClick={()=>void refresh()}>
        {refreshing?'Reservierungen werden aktualisiert …':'Reservierungen aktualisieren'}
      </button>}
    </div>}
    {bookingError && row.status==='tentative' && canBook &&
      <p className="inline-error" ref={errorNotice} id={errorId} role="alert">{bookingError}</p>}
  </div>;
}
