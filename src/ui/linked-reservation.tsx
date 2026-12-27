import { useEffect, useEffectEvent, useRef, useState } from 'react';
import type { ReservationLink } from './project-views';

type LookupState='loading'|'ready'|'missing'|'error';
export type ReservationLookup<Link extends ReservationLink=ReservationLink>={link:Link;state:LookupState;retry:()=>void};

export function useReservationLookup<Link extends ReservationLink>(link:Link|undefined,session:number|undefined,available:boolean,appliedRead:number,failedRead:number,load:()=>Promise<boolean>,refreshOnOpen=false):ReservationLookup<Link>|undefined {
  const [attempt,setAttempt]=useState(0);
  const [request,setRequest]=useState<{link:Link;session:number;attempt:number;after:number}>();
  const begin=useEffectEvent(()=>{
    const after=Math.max(appliedRead,failedRead);
    if(refreshOnOpen || !available) void load();
    return after;
  });

  useEffect(()=>{
    if(link && session!==undefined) setRequest({link,session,attempt,after:begin()});
  },[link,session,attempt]);

  if(!link) return undefined;
  let state:LookupState=available && !refreshOnOpen ? 'ready' : 'loading';
  if(state==='loading' && request?.link===link && request.session===session && request.attempt===attempt) {
    // Only the newest accepted read can confirm absence. An older response can still be in flight.
    if(appliedRead>request.after) state=available ? 'ready' : 'missing';
    else if(failedRead>request.after) state='error';
  }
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
      if(document.activeElement===row.current) handled.current=link;
    });
    return ()=>cancelAnimationFrame(frame);
  },[link,visible,modalOpen]);

  return row;
}
