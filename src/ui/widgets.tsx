import { createContext, useContext, useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from 'react';
import type { Row } from './client';

export const noWrite = Symbol('noWrite');

type RunOptions = { kind?:'read'|'write'; reportWriteRejection?:boolean; reportInlineError?:boolean; onSaved?:(version:number)=>void };
export type Run = (operation:(isCurrent:()=>boolean)=>Promise<unknown>, feedback?:string, options?:RunOptions)=>Promise<boolean>;
export function options(records:Row[], label:(record:Row)=>string = record=>record.name ?? record.label ?? record.id) {
  return records.map(record=>({value:record.id,label:label(record)}));
}

export { Form, hasPendingWrite } from './form';

export function FormDialog({title,trigger,dismiss,fallbackFocus,focusFallbackAfterSave,closeLabel='Schließen',children}:{
  title:string; trigger:HTMLButtonElement; dismiss:()=>void; fallbackFocus?:RefObject<HTMLElement|null>;
  focusFallbackAfterSave?:boolean;closeLabel?:string;children:(save:(action:()=>Promise<boolean>)=>Promise<boolean>)=>ReactNode;
}) {
  const titleId=useId();
  const dialog=useRef<HTMLDialogElement>(null);
  const busy=useRef(false);
  const [saving,setSaving]=useState(false);

  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    element?.querySelector<HTMLElement>('input, textarea, select')?.focus();
    return ()=>element?.close();
  },[]);

  function close(saved=false) {
    dialog.current?.close();
    dismiss();
    const restoreTrigger=(!saved || !focusFallbackAfterSave) && trigger.isConnected && !trigger.matches(':disabled');
    (restoreTrigger ? trigger : fallbackFocus?.current)?.focus();
  }

  useEffect(()=>{
    if(saving) dialog.current?.querySelector<HTMLElement>('input, textarea, select')?.focus();
  },[saving]);

  async function save(action:()=>Promise<boolean>) {
    if(busy.current) return false;
    busy.current=true;
    setSaving(true);
    try {
      const saved=await action();
      if(saved && dialog.current) close(true);
      return saved;
    } finally {
      busy.current=false;
      setSaving(false);
    }
  }

  return <dialog ref={dialog} className="confirm-dialog form-dialog" aria-labelledby={titleId}
    onCancel={event=>{if(event.target!==event.currentTarget) return;event.preventDefault();if(!busy.current) close();}}
    onKeyDown={event=>{
      if(event.key!=='Tab' || !event.currentTarget.contains(event.target as Node)) return;
      const fields=event.currentTarget.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled)');
      const first=fields[0];
      const last=fields[fields.length-1];
      const current=document.activeElement;
      if(!Array.from(fields).some(field=>field===current)) {
        event.preventDefault();
        (event.shiftKey ? last : first)?.focus();
        return;
      }
      if(event.shiftKey && current===first) {
        event.preventDefault();
        last?.focus();
      } else if(!event.shiftKey && current===last) {
        event.preventDefault();
        first?.focus();
      }
    }}>
    <header className="form-dialog-head">
      <h2 id={titleId}>{title}</h2>
      <button type="button" disabled={saving} onClick={()=>close()}>{closeLabel}</button>
    </header>
    <div className="dialog-content">{children(save)}</div>
  </dialog>;
}

export function Panel({title,subtitle,headingIcon,children,action,focusRef,headingRef}:{
  title:string; subtitle?:string; headingIcon?:ReactNode; children:ReactNode; action?:ReactNode;
  focusRef?:RefObject<HTMLElement|null>; headingRef?:RefObject<HTMLHeadingElement|null>;
}) {
  const titleId=useId();
  const heading=<h2 id={focusRef?titleId:undefined} title={subtitle?title:undefined}
    ref={headingRef} tabIndex={headingRef?-1:undefined}>{title}</h2>;
  return <section className="panel" ref={focusRef} tabIndex={focusRef?-1:undefined} aria-labelledby={focusRef?titleId:undefined}>
    <header className="panel-head">
      {subtitle ? <div className="panel-heading">{headingIcon}{heading}<p className="subtle">{subtitle}</p></div> : heading}
      {action}
    </header>{children}
  </section>;
}

export function Expand({title,children,detailsRef,onToggle}:{title:string;children:ReactNode;
  detailsRef?:RefObject<HTMLDetailsElement|null>; onToggle?:(open:boolean)=>void;
}) {
  return <details className="expand" ref={detailsRef} onToggle={event=>onToggle?.(event.currentTarget.open)}>
    <summary>{title}</summary><div className="expand-body">{children}</div>
  </details>;
}

export function Table({headers,rows,hidden,numeric=[]}:{
  headers:string[]; rows:{key:string;cells:ReactNode[];hidden?:boolean}[]; hidden?:boolean; numeric?:number[];
}) {
  if (!rows.length) return <p className="empty">Noch keine Einträge.</p>;
  return <div className="table-wrap" hidden={hidden}><table role="table"><thead role="rowgroup"><tr role="row">
    {headers.map((header,index)=><th key={header} scope="col" role="columnheader" data-numeric={numeric.includes(index)||undefined}>{header}</th>)}
  </tr></thead><tbody role="rowgroup">{rows.map((row)=><tr key={row.key} role="row" hidden={row.hidden}>
    {row.cells.map((cell,index)=><td key={index} role="cell" data-label={headers[index]} data-numeric={numeric.includes(index)||undefined}><div>{cell}</div></td>)}
  </tr>)}</tbody>
  </table></div>;
}

export function Pill({label,tone='neutral'}:{label:string;tone?:string}) {
  return <span className={`pill ${tone}`}>{label}</span>;
}

export function RowActions({children}:{children:ReactNode}) {
  return <div className="actions row-actions">{children}</div>;
}

export const ConfirmationRequests = createContext(new Map<string,Promise<boolean>>());
const alreadyRunning = 'Diese Aktion läuft bereits.';

export type Confirmation = {
  actionKey:string;
  title:string;
  description:string;
  detail?:string;
  actionLabel:string;
  danger?:boolean;
  trigger:HTMLButtonElement;
  submit:(isCurrent:()=>boolean)=>Promise<unknown>;
  feedback?:string;
};

function cycleConfirmationFocus(event:KeyboardEvent<HTMLDialogElement>,content:HTMLElement|null,actions:(HTMLElement|null)[]) {
  if(event.key!=='Tab') return;
  const scrollable=content && content.scrollHeight>content.clientHeight ? content : null;
  const stops=[scrollable,...actions].filter(element=>element!==null);
  if(!stops.length) return;
  const active=event.currentTarget.ownerDocument.activeElement;
  const index=stops.findIndex(element=>element===active);
  const next=event.shiftKey ? (index<=0 ? stops.length-1 : index-1) : (index+1)%stops.length;
  event.preventDefault();
  stops[next]?.focus();
}

export function ConfirmationFrame({dialogRef,cancelRef,title,description,detail,cancelLabel,actionLabel,danger,pending,blocked,message,cancel,confirm}:{
  dialogRef:RefObject<HTMLDialogElement|null>;cancelRef:RefObject<HTMLButtonElement|null>;
  title:string;description:string;detail?:string;cancelLabel:string;actionLabel:string;danger?:boolean;
  pending?:boolean;blocked?:boolean;message?:string;cancel:()=>void;confirm:()=>void;
}) {
  const titleId=useId();
  const descriptionId=useId();
  const detailId=`${descriptionId}-detail`;
  const contentRef=useRef<HTMLDivElement>(null);
  const confirmRef=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    const dialog=dialogRef.current;
    dialog?.showModal();
    cancelRef.current?.focus();
    return ()=>dialog?.close();
  },[dialogRef,cancelRef]);

  useLayoutEffect(()=>{
    const dialog=dialogRef.current;
    if(!blocked || !dialog?.open) return;
    const active=dialog.ownerDocument.activeElement;
    if(active===confirmRef.current || !dialog.contains(active)) cancelRef.current?.focus();
  },[blocked,dialogRef,cancelRef]);

  return <dialog ref={dialogRef} className="confirm-dialog action-confirmation" aria-labelledby={titleId} aria-describedby={detail ? `${descriptionId} ${detailId}` : descriptionId}
    onCancel={event=>{event.preventDefault();cancel();}}
    onKeyDown={event=>cycleConfirmationFocus(event,contentRef.current,[cancelRef.current,blocked?null:confirmRef.current])}>
    <header className="confirm-dialog-title"><h2 id={titleId}>{title}</h2></header>
    <div className="dialog-content" ref={contentRef} role="region" aria-label="Folgen der Aktion" tabIndex={-1}>
      <p id={descriptionId}>{description}</p>
      {detail && <p id={detailId}>{detail}</p>}
      {message && <p className="inline-error" role="alert">{message}</p>}
    </div>
    <div className="actions">
      <button type="button" ref={cancelRef} aria-disabled={pending || undefined} onClick={cancel}>{cancelLabel}</button>
      <button type="button" ref={confirmRef} className={danger?'primary destructive':'primary'} onClick={confirm} disabled={blocked}>{actionLabel}</button>
    </div>
  </dialog>;
}

export function ConfirmDialog({confirmation,run,dismiss,fallbackFocus,blockedReason}:{
  confirmation:Confirmation;
  run:Run;
  dismiss:(confirmed:boolean)=>void;
  fallbackFocus:RefObject<HTMLElement|null>;
  blockedReason?:string;
}) {
  const dialogRef=useRef<HTMLDialogElement>(null);
  const cancelRef=useRef<HTMLButtonElement>(null);
  const submitting=useRef(false);
  const requests=useContext(ConfirmationRequests);
  const [request,setRequest]=useState(()=>requests.get(confirmation.actionKey));
  const [problem,setProblem]=useState('');
  const pending=Boolean(request) && submitting.current;
  const message=problem || blockedReason || (request && !pending ? alreadyRunning : '');

  function close(confirmed=false) {
    if(submitting.current) return;
    dialogRef.current?.close();
    dismiss(confirmed);
    const trigger=confirmation.trigger;
    const target=confirmed || !trigger.isConnected || trigger.matches(':disabled') ? fallbackFocus.current : trigger;
    target?.focus();
  }

  const finish=useEffectEvent((completed:boolean,problem='')=>{
    submitting.current=false;
    setRequest(undefined);
    if(completed) close(true);
    else setProblem(problem);
  });

  useEffect(()=>{
    if(!request) return;
    let observing=true;
    void request.then(
      completed=>{if(observing) finish(completed);},
      (error:unknown)=>{
        if(observing) finish(false,error instanceof Error ? error.message : 'Die Aktion konnte nicht abgeschlossen werden.');
      },
    );
    return ()=>{observing=false;};
  },[request]);

  function confirm() {
    if(request || problem || blockedReason) return;
    const key=confirmation.actionKey;
    const inFlight=requests.get(key);
    if(inFlight) {
      setRequest(inFlight);
      return;
    }
    submitting.current=true;
    const result=run(confirmation.submit,confirmation.feedback,{reportInlineError:true});
    requests.set(key,result);
    const clear=()=>{requests.delete(key);};
    void result.then(clear,clear);
    setRequest(result);
    cancelRef.current?.focus();
  }

  return <ConfirmationFrame dialogRef={dialogRef} cancelRef={cancelRef} title={confirmation.title} description={confirmation.description}
    detail={confirmation.detail}
    cancelLabel={message?'Schließen':'Abbrechen'} actionLabel={pending?'Wird ausgeführt …':confirmation.actionLabel}
    danger={confirmation.danger} pending={pending} blocked={Boolean(request || problem || blockedReason)} message={message} cancel={()=>close()} confirm={confirm}/>;
}
