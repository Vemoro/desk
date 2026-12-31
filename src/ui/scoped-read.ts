import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { observeBrowserSessionChanges } from './browser-session';
import { ApiError } from './client';

type LoadStatus = 'loading'|'ready'|'error';
export type ScopedRead<T> = {status:LoadStatus;value?:T;loadedRevision?:number;reload:()=>void};

type Read<T> = {
  session:number;scope:string;revision:number;attempt:number;status:LoadStatus;
  completed?:{value:T;revision:number};
};

export function useScopedRead<T>(load:(signal:AbortSignal)=>Promise<T>,session:number|undefined,
  scope:string|undefined,revision:number,onExpired:(session:number)=>void,enabled=true):ScopedRead<T> {
  const [read,setRead]=useState<Read<T>>();
  const [attempt,setAttempt]=useState(0);
  const expire=useEffectEvent(onExpired);
  const changedSession=useRef<number|undefined>(undefined);

  useEffect(()=>{
    if(session===undefined) {
      setRead(undefined);
      return;
    }
    if(scope===undefined || !enabled) {
      if(scope===undefined) setRead(undefined);
      return observeBrowserSessionChanges(()=>{changedSession.current=session;});
    }
    if(changedSession.current===session) {
      expire(session);
      return;
    }
    const controller=new AbortController();
    const key={session,scope,revision,attempt};
    const updateStatus=(status:'loading'|'error')=>setRead(previous=>({...key,status,
      completed:previous?.session===session && previous.scope===scope ? previous.completed : undefined,
    }));
    updateStatus('loading');
    const stopObserving=observeBrowserSessionChanges(()=>{
      changedSession.current=session;
      controller.abort();
      expire(session);
    });
    void load(controller.signal).then(value=>{
      if(!controller.signal.aborted) setRead({...key,status:'ready',completed:{value,revision}});
    },error=>{
      if(controller.signal.aborted) return;
      if(error instanceof ApiError && error.status===401) {
        expire(session);
        return;
      }
      updateStatus('error');
    });
    return ()=>{
      stopObserving();
      controller.abort();
    };
  },[load,session,scope,revision,attempt,enabled]);

  const scoped=read?.session===session && read?.scope===scope ? read : undefined;
  const current=scoped && scoped.revision===revision && scoped.attempt===attempt;
  return {status:current?scoped.status:'loading',value:scoped?.completed?.value,loadedRevision:scoped?.completed?.revision,
    reload:()=>setAttempt(previous=>previous+1)};
}
