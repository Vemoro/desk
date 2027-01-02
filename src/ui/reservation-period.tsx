import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { microsecondsWithinMillisecond } from '../time';
import { api, reservationStages } from './client';
import type { ReservationPeriodSnapshot } from '../server/contracts';
import { localMinute, localTimeProblem, parseLocalMinute, reservationPeriodMoment } from './reservation-period-time';
import { Form, FormDialog, type Run } from './widgets';

export type PeriodEdit = { id:string; resource:string; trigger:HTMLButtonElement };

function exactTime(value:string,initial:string,stored:string) {
  return value===initial?stored:parseLocalMinute(value).toISOString();
}

export function ReservationPeriodDialog({edit,run,dismiss,fallbackFocus,accountId}:{
  edit:PeriodEdit; run:Run; dismiss:()=>void; fallbackFocus:RefObject<HTMLElement|null>; accountId:string;
}) {
  const [period,setPeriod]=useState<ReservationPeriodSnapshot>();
  const [problem,setProblem]=useState('');
  const [attempt,setAttempt]=useState(0);
  const fields=useRef<HTMLDivElement>(null);
  const hintId=useId();
  const path=`reservations/${edit.id}/period`;
  const timeZone=Intl.DateTimeFormat().resolvedOptions().timeZone;
  const initialStart=period ? localMinute(new Date(period.starts_at)) : '';
  const initialEnd=period ? localMinute(new Date(period.ends_at)) : '';

  useEffect(()=>{
    let current=true;
    void api<ReservationPeriodSnapshot>(path+'/snapshot','GET',undefined,undefined,accountId).then(value=>{if(current) setPeriod(value);},error=>{
      if(current) setProblem(error instanceof Error ? error.message : 'Der Zeitraum konnte nicht geladen werden.');
    });
    return ()=>{current=false;};
  },[path,attempt,accountId]);

  useEffect(()=>{
    if(period) fields.current?.querySelector('input')?.focus();
  },[period]);

  function validateEnd(value:string) {
    if(!period) return;
    if(value!==initialEnd) {
      const problem=localTimeProblem(value);
      if(problem) return problem;
    }
    const start=fields.current?.querySelector<HTMLInputElement>('input[name="starts_at"]')?.value;
    if(!start || (start!==initialStart && localTimeProblem(start))) return;
    const exactStart=exactTime(start,initialStart,period.starts_at);
    const exactEnd=exactTime(value,initialEnd,period.ends_at);
    const difference=Date.parse(exactEnd)-Date.parse(exactStart);
    if(difference<0 || (difference===0 && microsecondsWithinMillisecond(exactEnd)<=microsecondsWithinMillisecond(exactStart))) {
      return 'Das Ende muss nach dem Beginn liegen.';
    }
  }

  function submit(values:Record<string,string>) {
    if(!period) return Promise.resolve(false);
    return run(()=>api(path,'PATCH',{
      starts_at:exactTime(values.starts_at,initialStart,period.starts_at),
      ends_at:exactTime(values.ends_at,initialEnd,period.ends_at),revision:period.revision,
      expected_status:period.status,
    },undefined,accountId),'Zeitraum gespeichert.',{reportInlineError:true});
  }
  return <FormDialog title="Zeitraum ändern" trigger={edit.trigger} dismiss={dismiss} fallbackFocus={fallbackFocus}>{save=>
    <div ref={fields}>
      <p>{edit.resource}</p>
      {period ? <>
        <p>Status: {reservationStages[period.status]}</p>
        <p>Bisher {reservationPeriodMoment(period.starts_at)} bis {reservationPeriodMoment(period.ends_at)}.</p>
        <p id={hintId} className="subtle">Die Zeitzone für neue Eingaben ist {timeZone}.</p>
        <Form caption="Zeitraum speichern" fields={[
          {name:'starts_at',label:'Von',type:'datetime-local',required:true,value:initialStart,describedBy:hintId,
            validate:value=>value===initialStart?undefined:localTimeProblem(value)},
          {name:'ends_at',label:'Bis',type:'datetime-local',required:true,value:initialEnd,describedBy:hintId,
            validate:validateEnd},
        ]} submit={values=>save(()=>submit(values))}/>
      </> : problem ? <>
        <p className="inline-error" role="alert">{problem}</p>
        <button type="button" onClick={()=>{setProblem('');setAttempt(value=>value+1);}}>Erneut laden</button>
      </> : <p role="status">Reservierungszeitraum wird geladen …</p>}
    </div>
  }</FormDialog>;
}
