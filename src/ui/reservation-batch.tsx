import { useEffect, useEffectEvent, useId, useRef, useState, type MouseEvent, type RefObject } from 'react';
import { reservationBatchLimit } from '../reservation-batch';
import { api, ApiError, inventoryName, moment, name, type Row } from './client';
import { Field } from './field';
import { Form, FormDialog, hasPendingWrite, type Run } from './widgets';
import type { ReservationLink } from './project-views';

type BatchRow={id:string;revision:string;resource:string;location:string;period:string;quantity:string};
type BatchDraft={rows:BatchRow[];trigger:HTMLButtonElement};
type BatchResult={confirmed:string[];already_firm:string[]};
type BatchOutcome=BatchResult & {rows:BatchRow[]};
type Labels={users:Row[];items:Row[];locations:Row[]};

function selectionRow(row:Row,labels:Labels):BatchRow {
  return {
    id:row.id,revision:row.period_revision,
    resource:row.user_id ? name(labels.users,row.user_id) : inventoryName(labels.items,row.item_id),
    location:row.item_id ? name(labels.locations,row.location_id) : '',
    period:`${moment(row.starts_at)} bis ${moment(row.ends_at)}`,
    quantity:String(row.quantity),
  };
}

function readBatch(value:string|undefined):BatchRow[] {
  try {
    const rows:unknown=JSON.parse(value ?? '[]');
    if(Array.isArray(rows) && rows.every(row=>row && ['id','revision','resource','location','period','quantity']
      .every(key=>typeof row[key]==='string'))) return rows;
  } catch {}
  return [];
}

function identifyBatchConflict(error:unknown,rows:BatchRow[]) {
  if(!(error instanceof ApiError) || error.code!=='reservation_batch_conflict') return error;
  const data=error.data as {reservation_id?:string}|undefined;
  const row=rows.find(entry=>entry.id===data?.reservation_id);
  if(!row) return error;
  const label=[row.resource,row.location,row.period].filter(Boolean).join(' · ');
  return new ApiError(error.status,`${label}: ${error.message}`,error.code,error.data);
}

function BatchPreview({rows}:{rows:BatchRow[]}) {
  if(!rows.length) return <p id="reservation-batch-empty" className="subtle">Wähle die Vormerkungen in der Ressourcenplanung.</p>;
  return <ul className="reservation-batch-review" aria-label="Ausgewählte Vormerkungen">
    {rows.map(row=><li key={row.id}><strong>{row.resource}</strong>
      <span>{row.period}</span>
      <span>{row.location ? `${row.location} · ` : ''}Menge {row.quantity}</span>
    </li>)}
  </ul>;
}

type Availability={kind:'checking'|'available'|'outdated'} | {kind:'conflict'|'failed';message:string};

function useBatchAvailability(draft:BatchDraft,scope:string,accountId:string,projectId:string,run:Run) {
  const [restored]=useState(()=>hasPendingWrite(scope));
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<Availability>({kind:restored?'outdated':'checking'});
  const hintId=useId();
  const refreshPlanning=useEffectEvent(()=>{void run(async()=>{},undefined,{kind:'read'});});

  useEffect(()=>{
    if((restored && !attempt) || !draft.rows.length) return;
    let active=true;
    const reservations=draft.rows.map(({id,revision})=>({id,revision}));
    void api(`projects/${projectId}/reservations/preview`,'POST',{reservations},undefined,accountId).then(
      ()=>{if(active) setState({kind:'available'});},
      error=>{
        if(!active) return;
        if(error instanceof ApiError && (error.status===409 || error.status===404)) {
          const problem=identifyBatchConflict(error,draft.rows);
          setState({kind:'conflict',message:problem instanceof Error ? problem.message : error.message});
          const reason=(error.data as {reason?:string}|undefined)?.reason;
          if(reason!=='capacity') refreshPlanning();
        } else setState({kind:'failed',message:'Die Verfügbarkeit konnte nicht geprüft werden.'});
      },
    );
    return ()=>{active=false;};
  },[draft,restored,attempt,projectId,accountId]);

  function retry() {
    setState({kind:'checking'});
    setAttempt(value=>value+1);
  }

  const visible=draft.rows.length>0;
  const blocking=visible && (state.kind==='checking' || state.kind==='conflict' || state.kind==='outdated');
  return {state,attempt,visible,blockedBy:blocking?hintId:undefined,hintId,retry,outdate:()=>setState({kind:'outdated'})};
}

function BatchAvailability({state,attempt,hintId,locked,retry}:{
  state:Availability;attempt:number;hintId:string;locked:boolean;retry:()=>void;
}) {
  const progress=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{
    if(attempt && state.kind==='checking') progress.current?.focus();
  },[attempt,state.kind]);
  if(state.kind==='checking') return <p id={hintId} role="status" tabIndex={-1} ref={progress}>Verfügbarkeit wird geprüft …</p>;
  if(state.kind==='available') return <p id={hintId} role="status">Die Auswahl wäre nach aktuellem Stand buchbar.</p>;
  return <div>
    <p id={hintId} role={state.kind==='outdated'?'status':'alert'} className={state.kind==='outdated'?'subtle':'inline-error'}>
      {state.kind==='conflict' || state.kind==='failed' ? state.message : 'Die Vorschau ist nicht mehr aktuell.'}
    </p>
    <button type="button" disabled={locked} onClick={retry}>Verfügbarkeit erneut prüfen</button>
  </div>;
}

function BatchDialog({draft,scope,accountId,projectId,run,fallbackFocus,dismiss,onBooked}:{
  draft:BatchDraft;scope:string;accountId:string;projectId:string;run:Run;
  fallbackFocus:RefObject<HTMLElement|null>;dismiss:()=>void;onBooked:(outcome:BatchOutcome)=>void;
}) {
  const availability=useBatchAvailability(draft,scope,accountId,projectId,run);

  async function submit(serialized:string,key?:string) {
    const rows=readBatch(serialized);
    if(!rows.length) return false;
    const reservations=rows.map(({id,revision})=>({id,revision}));
    try {
      let result:BatchResult|undefined;
      const saved=await run(async()=>{
        result=await api<BatchResult>(`projects/${projectId}/reservations/confirm`,'POST',{reservations},key,accountId);
      },undefined,{reportInlineError:true});
      if(saved && result) onBooked({...result,rows});
      return saved;
    } catch(error) {
      if(!(error instanceof ApiError)) throw new Error('Die Antwort ist ausgeblieben. Du kannst denselben Buchungsversuch erneut prüfen.');
      if(error.code==='reservation_batch_conflict' || error.code==='reservation_batch_project_status') {
        availability.outdate();
        void run(async()=>{},undefined,{kind:'read'});
      }
      throw identifyBatchConflict(error,rows);
    }
  }

  return <FormDialog title="Vormerkungen fest reservieren" trigger={draft.trigger} dismiss={dismiss} fallbackFocus={fallbackFocus} focusFallbackAfterSave>{save=>
    <Form key={availability.attempt} fields={[]} caption="Festbuchung bestätigen" busyCaption="Auswahl wird fest reserviert …"
      submitBlockedBy={draft.rows.length ? availability.blockedBy : 'reservation-batch-empty'} retryScope={scope}
      revealError rejectionStatuses={[400,403,409]}
      definitiveRetryCodes={['invalid_input','reservation_batch_conflict','reservation_batch_project_status']}
      retryNote="Bei der Wiederholung prüft Desk denselben Buchungsversuch mit der ursprünglichen Auswahl."
      prepare={()=>({selection:JSON.stringify(draft.rows)})}
      submit={(values,key)=>save(()=>submit(values.selection,key))}>
      {({locked,pendingValues})=><>
        <BatchPreview rows={pendingValues ? readBatch(pendingValues.selection) : draft.rows}/>
        {!pendingValues && availability.visible && <BatchAvailability
          state={availability.state} attempt={availability.attempt} hintId={availability.hintId} locked={locked} retry={availability.retry}/>}
      </>}
    </Form>
  }</FormDialog>;
}

export function useReservationBatch({project,accountId,visible,labels,blockedPeople,link,run,fallbackFocus}:{
  project:Row;accountId:string;visible:Row[];labels:Labels;blockedPeople:Set<string>;link?:ReservationLink;run:Run;
  fallbackFocus:RefObject<HTMLElement|null>;
}) {
  const [picked,setPicked]=useState<string[]>([]);
  const [outcome,setOutcome]=useState<BatchOutcome>();
  const [draft,setDraft]=useState<BatchDraft>();
  const [previousLink,setPreviousLink]=useState(link);
  if(previousLink!==link) {
    setPreviousLink(link);
    if(link) {setDraft(undefined);setPicked([]);setOutcome(undefined);}
  }
  const eligible=['confirmed','running'].includes(project.stage);
  const candidates=eligible ? visible.filter(row=>row.status==='tentative' && row.period_revision && !blockedPeople.has(row.user_id)) : [];
  const availableIds=new Set(candidates.map(row=>row.id));
  const selected=picked.filter(id=>availableIds.has(id));
  const scope=`reservation-batch:${accountId}:${project.id}`;
  const pending=hasPendingWrite(scope);

  useEffect(()=>{
    if(selected.length!==picked.length) setPicked(selected);
  },[selected,picked]);

  function start(event:MouseEvent<HTMLButtonElement>) {
    setOutcome(undefined);
    setDraft({trigger:event.currentTarget,rows:candidates.filter(row=>selected.includes(row.id)).map(row=>selectionRow(row,labels))});
  }

  function check(row:Row) {
    if(!availableIds.has(row.id)) return null;
    const checked=selected.includes(row.id);
    const context=selectionRow(row,labels);
    const label=[context.resource,context.location,context.period].filter(Boolean).join(' · ');
    return <Field label={`${label} auswählen`} visuallyHiddenLabel className="reservation-batch-check">{props=>
      <input {...props} type="checkbox" checked={checked} disabled={!checked && selected.length>=reservationBatchLimit}
        onChange={event=>setPicked(event.currentTarget.checked ? [...selected,row.id] : selected.filter(id=>id!==row.id))}/>
    }</Field>;
  }

  const controls=(candidates.length>0 || pending) && <div className="panel-body reservation-batch-controls">
    <div className="actions">
      <span role="status">{selected.length} ausgewählt</span>
      <button type="button" disabled={!selected.length && !pending} onClick={start}>
        {pending?'Buchungsversuch prüfen':'Auswahl fest reservieren'}
      </button>
    </div>
    {selected.length>=reservationBatchLimit && <p className="subtle">Du kannst bis zu {reservationBatchLimit} Vormerkungen gleichzeitig buchen.</p>}
  </div>;
  const dialog=draft && <BatchDialog key={scope} draft={draft} scope={scope} accountId={accountId} projectId={project.id} run={run}
    dismiss={()=>setDraft(undefined)} onBooked={result=>{setPicked([]);setOutcome(result);}} fallbackFocus={fallbackFocus}/>;
  const result=outcome && <div className="panel-body"><BatchResultNotice outcome={outcome}/></div>;
  return {check,controls,dialog,result,isOpen:Boolean(draft)};
}

function BatchResultNotice({outcome}:{outcome:BatchOutcome}) {
  const confirmed=new Set(outcome.confirmed);
  return <section className="notice reservation-batch-result" aria-label="Bestätigte Auswahl">
    <p role="status">Buchung bestätigt. {outcome.confirmed.length} fest gebucht, {outcome.already_firm.length} bereits fest gebucht.</p>
    <ul className="reservation-batch-review" tabIndex={outcome.rows.length>3 ? 0 : undefined} aria-label="Ergebnis des bestätigten Vorgangs">
      {outcome.rows.map(row=><li key={row.id}><strong>{row.resource}</strong>
        <span>{row.period}{row.location && ` · ${row.location}`}</span>
        <span>{confirmed.has(row.id)?'Im Vorgang fest gebucht':'Beim Vorgang bereits fest gebucht'}</span>
      </li>)}
    </ul>
  </section>;
}
