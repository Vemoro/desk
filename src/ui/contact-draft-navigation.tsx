import { useId, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { cycleConfirmationFocus } from './widgets';

type Destination={name:string;open:()=>void;trigger:HTMLButtonElement|null};
export type RequestContactSwitch=(destination:Destination)=>boolean;
type PendingSwitch={destination:Destination;hash:string;waiting:boolean};

export function useContactDraftNavigation(handle:Ref<RequestContactSwitch>,hasDraft:()=>boolean) {
  const saving=useRef(false);
  const pending=useRef<PendingSwitch|undefined>(undefined);
  const [visible,setVisible]=useState<PendingSwitch>();

  useLayoutEffect(()=>()=>{pending.current=undefined;},[]);

  function show(next?:PendingSwitch) {
    pending.current=next;
    setVisible(next);
  }

  useImperativeHandle(handle,()=>destination=>{
    if(pending.current) return true;
    if(!saving.current && !hasDraft()) return false;
    show({destination,hash:location.hash,waiting:saving.current});
    return true;
  });

  function beginSave() {
    saving.current=true;
  }

  function finishSave(result:'saved'|'failed'|'cancelled') {
    saving.current=false;
    const request=pending.current;
    if(!request?.waiting) return;
    if(result==='failed' && request.hash===location.hash) show({...request,waiting:false});
    else {
      show();
      if(result==='saved' && request.hash===location.hash) request.destination.open();
    }
  }

  function decide(confirmed:boolean) {
    const request=pending.current;
    show();
    if(!request || request.hash!==location.hash) return;
    if(confirmed) request.destination.open();
    else request.destination.trigger?.focus();
  }

  const feedback=visible?.waiting ? <p role="status" className="notice">Speicherung läuft. Der Wechsel zu „{visible.destination.name}“ wartet.</p>
    : visible ? <DiscardContactDraft name={visible.destination.name} decide={decide}/> : null;
  return {beginSave,finishSave,feedback};
}

function DiscardContactDraft({name,decide}:{name:string;decide:(confirmed:boolean)=>void}) {
  const titleId=useId();
  const descriptionId=useId();
  const modal=useRef<HTMLDialogElement>(null);
  const content=useRef<HTMLDivElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  const confirm=useRef<HTMLButtonElement>(null);

  useLayoutEffect(()=>{
    const dialog=modal.current;
    dialog?.showModal();
    cancel.current?.focus();
    return ()=>dialog?.close();
  },[]);

  function close(confirmed:boolean) {
    modal.current?.close();
    decide(confirmed);
  }

  return <dialog ref={modal} className="confirm-dialog action-confirmation" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event=>{event.preventDefault();close(false);}}
    onKeyDown={event=>cycleConfirmationFocus(event,content.current,[cancel.current,confirm.current])}>
    <header className="confirm-dialog-title"><h2 id={titleId}>Kontaktentwurf verwerfen?</h2></header>
    <div className="dialog-content" ref={content} role="region" aria-label="Folgen der Aktion" tabIndex={-1}>
      <p id={descriptionId}>Beim Wechsel zu „{name}“ gehen deine ungespeicherten Eingaben verloren.</p>
    </div>
    <div className="actions">
      <button type="button" ref={cancel} onClick={()=>close(false)}>Weiter bearbeiten</button>
      <button type="button" ref={confirm} className="primary destructive" onClick={()=>close(true)}>Entwurf verwerfen und wechseln</button>
    </div>
  </dialog>;
}
