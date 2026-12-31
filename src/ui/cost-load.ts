import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { observeBrowserSessionChanges } from './browser-session';
import { api, ApiError } from './client';

type LoadStatus = 'loading'|'ready'|'error';
export type CostLoad<T> = {status:LoadStatus;value?:T;reload:()=>void};

type Read<T> = {
  session:number;scope:string;revision:number;attempt:number;status:'ready'|'error';value?:T;
};

export function loadUnassignedCosts(signal:AbortSignal) {
  return api<{count:number}>('costs/unassigned-count','GET',undefined,undefined,undefined,signal);
}

export function useCostLoad<T>(load:(signal:AbortSignal)=>Promise<T>,session:number|undefined,
  scope:string|undefined,revision:number,onExpired:(session:number)=>void):CostLoad<T> {
  const [read,setRead]=useState<Read<T>>();
  const [attempt,setAttempt]=useState(0);
  const expire=useEffectEvent(onExpired);
  const changedSession=useRef<number|undefined>(undefined);

  useEffect(()=>{
    if(session===undefined) {
      setRead(undefined);
      return;
    }
    if(scope===undefined) {
      setRead(undefined);
      return observeBrowserSessionChanges(()=>{changedSession.current=session;});
    }
    if(changedSession.current===session) {
      expire(session);
      return;
    }
    const controller=new AbortController();
    const key={session,scope,revision,attempt};
    const stopObserving=observeBrowserSessionChanges(()=>{
      changedSession.current=session;
      controller.abort();
      expire(session);
    });
    void load(controller.signal).then(value=>{
      if(!controller.signal.aborted) setRead({...key,status:'ready',value});
    },error=>{
      if(controller.signal.aborted) return;
      if(error instanceof ApiError && error.status===401) {
        expire(session);
        return;
      }
      setRead(previous=>({...key,status:'error',value:previous?.session===session && previous.scope===scope ? previous.value : undefined}));
    });
    return ()=>{
      stopObserving();
      controller.abort();
    };
  },[load,session,scope,revision,attempt]);

  const scoped=read?.session===session && read?.scope===scope ? read : undefined;
  const current=scoped && scoped.revision===revision && scoped.attempt===attempt;
  return {status:current?scoped.status:'loading',value:scoped?.value,
    reload:()=>setAttempt(previous=>previous+1)};
}
