import { useId, useRef, useState } from 'react';
import { api, ApiError } from './client';
import { noWrite, type Run } from './widgets';

type HabenCheckNotice={message:string;error:boolean};
export type HabenCheck={kind:HabenCheckKind;pending:boolean;notice?:HabenCheckNotice;start:()=>Promise<void>};

type HabenCheckKind = 'contact'|'costs';

const checks = {
  contact:{
    button:'Haben-Kontaktzugriff prüfen',
    busy:'Kontaktzugriff wird geprüft …',
    async request() {
      const {origin}=await api<{origin:string}>('integrations/haben/check','POST',{});
      return `Kontaktzugriff auf ${origin} bestätigt.`;
    },
  },
  costs:{
    button:'Haben-Ist-Kosten-Zugriff prüfen',
    busy:'Ist-Kosten-Zugriff wird geprüft …',
    async request() {
      const {origin,dimension}=await api<{origin:string;dimension:'kost1'|'kost2'}>('integrations/haben/costs/check','POST',{});
      return `Ist-Kosten-Zugriff auf ${origin} bestätigt. Kostenstellendimension: ${dimension}.`;
    },
  },
};

export function useHabenCheck(run:Run,session:number,kind:HabenCheckKind):HabenCheck {
  const inFlight=useRef<number|undefined>(undefined);
  const [state,setState]=useState<{session:number;pending:boolean;notice?:HabenCheckNotice}>();
  const current=state?.session===session ? state : undefined;
  function show(notice:HabenCheckNotice) {
    setState(previous=>previous?.session===session ? {...previous,notice} : previous);
  }
  async function start() {
    if(inFlight.current===session) return;
    inFlight.current=session;
    setState({session,pending:true});
    try {
      await run(async isCurrent=>{
        const message=await checks[kind].request();
        if(isCurrent()) show({message,error:false});
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(error) {
      show({message:error instanceof ApiError ? error.message : 'Desk ist nicht erreichbar. Starte die Prüfung erneut.',error:true});
    } finally {
      if(inFlight.current===session) inFlight.current=undefined;
      setState(previous=>previous?.session===session ? {...previous,pending:false} : previous);
    }
  }
  return {kind,pending:current?.pending ?? false,notice:current?.notice,start};
}

export function HabenCheckAction({check}:{check:HabenCheck}) {
  const noticeId=useId();
  const {busy,button}=checks[check.kind];
  return <div className="panel-body">
    <div className="form-action"><button type="button" className="primary" disabled={check.pending}
      onClick={()=>void check.start()} aria-describedby={check.notice?.error ? noticeId : undefined}>
      {check.pending ? busy : button}
    </button></div>
    {check.notice && <p id={noticeId} className={check.notice.error?'haben-check-notice inline-error':'haben-check-notice'}
      role={check.notice.error?'alert':'status'}>{check.notice.message}</p>}
  </div>;
}
