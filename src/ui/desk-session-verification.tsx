import { useEffect, useEffectEvent, useId, useRef, type Dispatch, type ReactNode, type SetStateAction } from 'react';
import { accountChangedCode } from '../write-headers';
import { observeBrowserSessionChanges } from './browser-session';
import { api, ApiError } from './client';
import type { Person } from './navigation';

export type Verification = {status:'pending'|'failed';retry:()=>void};
export type SetVerification = Dispatch<SetStateAction<Verification|undefined>>;

export function useDeskSessionVerification(person:Person|null|undefined,session:number,
  endSession:(session:number)=>boolean,setNotice:(notice:{message:string;error:boolean})=>void,setVerification:SetVerification) {
  const closeSession=useEffectEvent((expectedSession:number,reason:string)=>{
    if(endSession(expectedSession)) setNotice({message:reason,error:true});
  });
  const accountId=person?.id;
  const role=person?.role;
  useEffect(()=>{
    if(!accountId) return;
    let active:AbortController|undefined;
    async function verify(replace:boolean) {
      if(active && !replace) return;
      active?.abort();
      const request=new AbortController();
      active=request;
      const retry=()=>void verify(false);
      setVerification({status:'pending',retry});
      try {
        const confirmed=await api<Person>('me','GET',undefined,undefined,accountId,request.signal);
        if(request.signal.aborted) return;
        if(confirmed.id!==accountId || confirmed.role!==role) closeSession(session,'Das Konto oder seine Rolle hat gewechselt. Melde dich erneut an.');
        setVerification(undefined);
      } catch(error) {
        if(request.signal.aborted) return;
        if(error instanceof ApiError && (error.status===401 || error.code===accountChangedCode)) {
          closeSession(session,error.status===401 ? 'Deine Sitzung ist abgelaufen. Melde dich erneut an.' : 'Das angemeldete Konto hat gewechselt. Melde dich erneut an.');
          setVerification(undefined);
        } else setVerification({status:'failed',retry});
      } finally {
        if(active===request) active=undefined;
      }
    }
    const stopObserving=observeBrowserSessionChanges(()=>void verify(true));
    function resumed() {
      if(document.visibilityState==='visible') void verify(true);
    }
    document.addEventListener('visibilitychange',resumed);
    return ()=>{
      active?.abort();
      stopObserving();
      document.removeEventListener('visibilitychange',resumed);
      setVerification(undefined);
    };
  },[accountId,role,session,setVerification]);
}

export function DeskSessionDialog({verification,logout,alert}:{verification:Verification;logout:()=>Promise<void>;alert:ReactNode}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const title=useId();
  useEffect(()=>{
    const element=dialog.current;
    element?.showModal();
    return ()=>element?.close();
  },[]);
  return <dialog ref={dialog} className="confirm-dialog" aria-labelledby={title}
    onCancel={event=>event.preventDefault()} onKeyDown={event=>event.stopPropagation()}>
    <h2 id={title}>Sitzung prüfen</h2>
    {verification.status==='pending' ? <p role="status">Die Desk-Sitzung wird geprüft …</p> :
      <p className="notice error" role="alert">Die Desk-Sitzung konnte nicht geprüft werden.</p>}
    {alert}
    <div className="actions">
      {verification.status==='failed' && <button className="primary" type="button" onClick={verification.retry}>Erneut prüfen</button>}
      <button type="button" onClick={()=>void logout()}>Abmelden</button>
    </div>
  </dialog>;
}
