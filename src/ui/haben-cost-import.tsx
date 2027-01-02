import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { HabenCostPreviewInput } from '../server/haben-cost-preview-contract';
import { Field } from './field';
import { useHabenCostDay } from './haben-cost-day';
import { HabenRecoveryStatus, useHabenDayRecovery } from './haben-cost-recovery';
import { HabenCostProgress, HabenDayPreview, HabenPreview } from './haben-cost-preview';
import { useHabenCostRange } from './haben-cost-range';
import type { ObjectOption } from './object-choice';
import { FormDialog, type Run } from './widgets';

import './haben-cost-import.css';

export function HabenCostImport({projects,run,accountId}:{projects:ObjectOption[];run:Run;accountId:string}) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  return <div>
    <button type="button" className="primary" onClick={event=>setTrigger(event.currentTarget)}>Haben-Ist-Kosten abrufen</button>
    {trigger && <HabenCostDialog trigger={trigger} dismiss={()=>setTrigger(undefined)} projects={projects} run={run} accountId={accountId}/>}
  </div>;
}

function HabenCostDialog({trigger,dismiss,projects,run,accountId}:{
  trigger:HTMLButtonElement; dismiss:()=>void; projects:ObjectOption[]; run:Run; accountId:string;
}) {
  const [dates,setDates]=useState<HabenCostPreviewInput>({from:'',to:''});
  const range=useHabenCostRange(run);
  const daily=useHabenCostDay(run,accountId);
  const recovery=useHabenDayRecovery(run,accountId);
  const [newImport,setNewImport]=useState(false);
  const operation=recovery.state.status==='loaded' ? recovery.state.operation : null;
  const expected=operation ? {id:operation.id,phase:operation.phase} : null;
  const showRecovery=recovery.state.status!=='loaded' || (operation && !newImport);

  function recoverLatest() {
    setNewImport(false);
    recovery.reload();
  }
  const sameDay=dates.from!=='' && dates.from===dates.to;
  const pending=Boolean(range.pending || daily.pending);
  const error=range.error || daily.error;
  const heading=useRef<HTMLHeadingElement>(null);
  const errorMessage=useRef<HTMLParagraphElement>(null);
  const dayPreview=!daily.verifying && daily.day?.phase==='ready' ? daily.day : undefined;

  useEffect(()=>{
    if(range.preview || dayPreview) heading.current?.focus();
  },[range.preview,dayPreview]);

  useEffect(()=>{
    if(error && !pending) errorMessage.current?.focus();
  },[error,pending]);

  function changeDate(field:keyof HabenCostPreviewInput,value:string) {
    range.reset();
    daily.reset();
    setDates(previous=>({...previous,[field]:value}));
  }

  const revision=range.preview && !range.preview.blockedReason && range.preview.rows.length ? range.preview.revision : null;
  const canConfirmDay=daily.verifying || (dayPreview && !dayPreview.blockedReason && dayPreview.count>0);
  return <FormDialog title="Haben-Ist-Kosten abrufen" trigger={trigger} dismiss={dismiss}>{save=><>
    {error && <p ref={errorMessage} tabIndex={-1} className="inline-error" role="alert">{error}</p>}
    {showRecovery ?
    <HabenRecoveryStatus state={recovery.state} pending={pending} resumeBlocked={operation!==null && operation.id===daily.blockedOperationId} reload={recoverLatest}
      resume={operation=>void save(()=>daily.confirm(operation,recoverLatest))}
      startNew={()=>{daily.reset();setNewImport(true);}}/> : <>
    <HabenCostDates dates={dates} change={changeDate} locked={pending || daily.verifying} focusFirstDate={!error}
      loading={range.pending==='preview' || daily.pending==='prepare'}
      resumable={daily.day?.phase==='prepare'}
      inspect={()=>void save(()=>sameDay ? daily.inspect(dates.from,expected,recoverLatest) : range.inspect(dates))}/>
    <HabenCostProgress phase={daily.pending} count={daily.day?.phase===daily.pending ? daily.day?.count ?? 0 : 0}/>
    {range.preview && <HabenPreview preview={range.preview} projects={projects} heading={heading}/>}
    {dayPreview && <HabenDayPreview preview={dayPreview} projects={projects} heading={heading} offset={daily.offset}
      disabled={pending} showPage={offset=>void save(()=>daily.showPage(offset))}/>}
    {(revision || canConfirmDay) && <HabenCostConfirm disabled={pending}
      label={daily.verifying ? daily.pending ? 'Wird übernommen …' : 'Übernahme fortsetzen' :
        range.pending==='confirm' ? 'Wird übernommen …' : 'Geprüfte Zeilen übernehmen'}
      confirm={()=>void save(()=>revision ? range.confirm(dates,revision) : daily.confirm(undefined,recoverLatest))}/>}
    </>}
  </>}</FormDialog>;
}

function HabenCostDates({dates,change,locked,focusFirstDate,loading,resumable,inspect}:{
  dates:HabenCostPreviewInput; change:(field:keyof HabenCostPreviewInput,value:string)=>void;
  locked:boolean; focusFirstDate:boolean; loading:boolean; resumable:boolean; inspect:()=>void;
}) {
  const firstDate=useRef<HTMLInputElement>(null);
  const focusDate=useEffectEvent(()=>{
    if(focusFirstDate) firstDate.current?.focus();
  });
  useEffect(()=>{ focusDate(); },[]);
  return <>
    <form className="form-grid haben-cost-dates" onSubmit={event=>{event.preventDefault();inspect();}}>
      <Field label="Buchungsdatum von">{props=><input {...props} ref={firstDate} type="date" required disabled={locked}
        value={dates.from} onChange={event=>change('from',event.currentTarget.value)}/>}</Field>
      <Field label="Buchungsdatum bis">{props=><input {...props} type="date" required disabled={locked}
        value={dates.to} onChange={event=>change('to',event.currentTarget.value)}/>}</Field>
      <button type="submit" disabled={locked}>{loading?'Vorschau wird geladen …':resumable?'Vorschau fortsetzen':'Vorschau laden'}</button>
    </form>
    <p className="subtle">Für einen einzelnen Buchungstag trägst du in beide Felder dasselbe Datum ein.</p>
  </>;
}

function HabenCostConfirm({disabled,label,confirm}:{disabled:boolean;label:string;confirm:()=>void}) {
  return <div className="actions haben-cost-confirm">
    <button type="button" className="primary" disabled={disabled} onClick={confirm}>{label}</button>
  </div>;
}
