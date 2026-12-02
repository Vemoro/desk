import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { microsecondsWithinMillisecond } from '../time';
import { api } from './client';
import { reservationPeriodMoment } from './reservation-period-time';
import { Form, FormDialog, type Run } from './widgets';

type Period = { revision:string; starts_at:string; ends_at:string };
export type PeriodEdit = { id:string; resource:string; trigger:HTMLButtonElement };

function localMinute(date:Date) {
  const [day,time]=new Date(date.getTime()-date.getTimezoneOffset()*60_000).toISOString().split('T');
  return `${day.replace(/^\+0+/, '')}T${time.slice(0,5)}`;
}

function parseLocalMinute(value:string) {
  return new Date(value.replace(/^(\d{5,6})-/,(_,year:string)=>`+${year.padStart(6,'0')}-`));
}

function localTimeProblem(value:string) {
  const instant=parseLocalMinute(value);
  if(!Number.isFinite(+instant) || localMinute(instant)!==value) {
    return 'Diese Ortszeit gibt es in der Browser-Zeitzone nicht. Wähle eine andere Uhrzeit.';
  }
  for(const hours of [-24,24]) {
    const nearby=new Date(+instant+hours*3_600_000);
    const difference=nearby.getTimezoneOffset()-instant.getTimezoneOffset();
    if(difference!==0 && localMinute(new Date(+instant+difference*60_000))===value) {
      return 'Diese Ortszeit kommt am Tag der Zeitumstellung zweimal vor. Wähle eine eindeutige Uhrzeit.';
    }
  }
}

function exactTime(value:string,initial:string,stored:string) {
  return value===initial?stored:parseLocalMinute(value).toISOString();
}

export function ReservationPeriodDialog({edit,run,dismiss,fallbackFocus}:{
  edit:PeriodEdit; run:Run; dismiss:()=>void; fallbackFocus:RefObject<HTMLElement|null>;
}) {
  const [period,setPeriod]=useState<Period>();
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
    void api<Period>(path).then(value=>{if(current) setPeriod(value);},error=>{
      if(current) setProblem(error instanceof Error ? error.message : 'Der Zeitraum konnte nicht geladen werden.');
    });
    return ()=>{current=false;};
  },[path,attempt]);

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
    }),'Zeitraum gespeichert.',{reportInlineError:true});
  }
  return <FormDialog title="Zeitraum ändern" trigger={edit.trigger} dismiss={dismiss} fallbackFocus={fallbackFocus}>{save=>
    <div ref={fields}>
      <p>{edit.resource}</p>
      {period ? <>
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
