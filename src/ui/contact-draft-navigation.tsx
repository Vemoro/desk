import { useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { ConfirmationFrame } from './widgets';

type Destination={name:string;open:()=>void;trigger:HTMLButtonElement|null;closeSearch?:()=>void};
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
    if(result==='cancelled' || request.hash!==location.hash) {
      show();
      return;
    }
    request.destination.closeSearch?.();
    if(result==='failed') show({...request,waiting:false});
    else {
      show();
      request.destination.open();
    }
  }

  function decide(confirmed:boolean) {
    const request=pending.current;
    show();
    if(!request || request.hash!==location.hash) return;
    if(confirmed) request.destination.open();
    else request.destination.trigger?.focus();
  }

  const feedback=visible?.waiting ? <p role="status" className="notice contact-switch-wait">Speicherung läuft. Der Wechsel zu „{visible.destination.name}“ wartet.</p>
    : visible ? <DiscardContactDraft name={visible.destination.name} decide={decide}/> : null;
  return {beginSave,finishSave,feedback};
}

function DiscardContactDraft({name,decide}:{name:string;decide:(confirmed:boolean)=>void}) {
  const modal=useRef<HTMLDialogElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);

  function close(confirmed:boolean) {
    modal.current?.close();
    decide(confirmed);
  }

  return <ConfirmationFrame dialogRef={modal} cancelRef={cancel} title="Kontaktentwurf verwerfen?"
    description={`Beim Wechsel zu „${name}“ gehen deine ungespeicherten Eingaben verloren.`}
    cancelLabel="Weiter bearbeiten" actionLabel="Entwurf verwerfen und wechseln" danger
    cancel={()=>close(false)} confirm={()=>close(true)}/>;
}
