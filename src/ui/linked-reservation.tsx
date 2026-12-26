import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReservationLink } from './project-views';

type LookupState='loading'|'ready'|'missing'|'error';
export type ReservationLookup={link:ReservationLink;state:LookupState;retry:()=>void};

export function useReservationLookup(link:ReservationLink|undefined,accountId:string|undefined,available:boolean,load:()=>Promise<boolean>):ReservationLookup|undefined {
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState<{link:ReservationLink;accountId:string;attempt:number;loaded:boolean}>();
  const loadIfMissing=useEffectEvent(()=>available ? Promise.resolve(true) : load());

  useEffect(()=>{
    if(!link || !accountId) return;
    let active=true;
    void loadIfMissing().then(loaded=>{
      if(active) setResult({link,accountId,attempt,loaded});
    });
    return ()=>{active=false;};
  },[link,accountId,attempt]);

  if(!link) return undefined;
  const settled=result?.link===link && result.accountId===accountId && result.attempt===attempt;
  const state=available ? 'ready' : !settled ? 'loading' : result.loaded ? 'missing' : 'error';
  return {link,state,retry:()=>setAttempt(value=>value+1)};
}

export function ReservationLookupNotice({lookup,missingProject=false}:{lookup:ReservationLookup;missingProject?:boolean}) {
  const message=useRef<HTMLParagraphElement>(null);
  const {link,state,retry}=lookup;
  useEffect(()=>{
    if(state==='loading') return;
    const frame=requestAnimationFrame(()=>message.current?.focus());
    return ()=>cancelAnimationFrame(frame);
  },[link,state]);

  if(state==='loading') return <p className="subtle" role="status">Reservierung wird geladen …</p>;
  const description=state==='error' ? 'Reservierung konnte nicht geladen werden.'
    : missingProject ? 'Dieses Projekt ist nicht verfügbar.' : 'Diese Reservierung ist in diesem Projekt nicht verfügbar.';
  return <div className="notice">
    <p ref={message} tabIndex={-1} role={state==='error'?'alert':'status'}>{description}</p>
    {state==='error' && <button type="button" onClick={retry}>Reservierung erneut laden</button>}
  </div>;
}

export function useLinkedReservationRow(link:ReservationLink|undefined,visible:boolean,modalOpen:boolean,reveal:()=>void) {
  const row=useRef<HTMLSpanElement>(null);
  const handled=useRef<ReservationLink>(undefined);
  const revealRow=useEffectEvent(reveal);

  useEffect(()=>{
    if(!link || handled.current===link || modalOpen) return;
    if(!visible) {
      revealRow();
      return;
    }
    const frame=requestAnimationFrame(()=>{
      if(!row.current) return;
      row.current.closest('tr')?.scrollIntoView({block:'nearest'});
      row.current.focus({preventScroll:true});
      handled.current=link;
    });
    return ()=>cancelAnimationFrame(frame);
  },[link,visible,modalOpen]);

  return row;
}
