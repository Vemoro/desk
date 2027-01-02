import { useEffect, useEffectEvent, useState } from 'react';
import type { HabenCostDayStatus } from '../server/haben-cost-day-contract';
import { api, calendarDate } from './client';
import { noWrite, type Run } from './widgets';

type Operation = NonNullable<HabenCostDayStatus['operation']>;
type Recovery =
  | {status:'loading'}
  | {status:'error';message:string}
  | {status:'loaded';operation:Operation|null};

export function useHabenDayRecovery(run:Run,accountId:string) {
  const [state,setState]=useState<Recovery>({status:'loading'});
  const [attempt,setAttempt]=useState(0);
  const read=useEffectEvent(async(signal:AbortSignal)=>{
    try {
      await run(async isCurrent=>{
        const {operation}=await api<HabenCostDayStatus>('integrations/haben/costs/day/status',
          'GET',undefined,undefined,accountId,signal);
        if(isCurrent() && !signal.aborted) setState({status:'loaded',operation});
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch {
      if(!signal.aborted) setState({status:'error',message:'Der Tagesimport-Status konnte nicht geladen werden.'});
    }
  });

  useEffect(()=>{
    const controller=new AbortController();
    void read(controller.signal);
    return ()=>controller.abort();
  },[attempt]);

  function reload() {
    setState({status:'loading'});
    setAttempt(value=>value+1);
  }

  return {state,reload};
}

export function HabenRecoveryStatus({state,pending,resumeBlocked,reload,resume,startNew}:{
  state:Recovery; pending:boolean; resumeBlocked:boolean; reload:()=>void;
  resume:(operation:Operation)=>void; startNew:()=>void;
}) {
  if(state.status==='loading') return <p role="status">Tagesimport-Status wird geladen …</p>;
  if(state.status==='error') return <>
    <p role="alert" className="inline-error">{state.message}</p>
    <div className="actions"><button type="button" onClick={reload}>Status erneut laden</button></div>
  </>;
  const operation=state.operation;
  if(!operation) return null;
  const day=calendarDate(operation.day);
  const progress=resumeBlocked ? `Für den Buchungstag ${day} ist eine neue Vorschau erforderlich.`
    : `Die Bestätigungsprüfung für den Buchungstag ${day} kann fortgesetzt werden.`;
  return <>
    <p role="status">{operation.phase==='done'
      ? `Buchungstag ${day} abgeschlossen. Neu übernommene Zeilen: ${operation.imported}.` : progress}</p>
    <div className="actions">
      {operation.phase==='verify' && !resumeBlocked && <button type="button" className="primary" disabled={pending}
        onClick={()=>resume(operation)}>{pending?'Wird übernommen …':'Übernahme fortsetzen'}</button>}
      <button type="button" disabled={pending} onClick={startNew}>Neuen Abruf beginnen</button>
    </div>
  </>;
}
