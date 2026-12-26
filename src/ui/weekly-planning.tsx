import { Field } from './field';
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';
import type { PlanningBooking } from '../server/contracts';
import { microsecondsWithinMillisecond } from '../time';
import { ApiError, date, reservationStages } from './client';
import { loadCursorList } from './cursor-list-data';
import { WeeklyCalendarExport } from './weekly-calendar-export';
import { WeeklyBookingExport } from './reservation-export';
import { projectReservationHash, type ReservationLink } from './project-views';
import { Panel } from './widgets';

const weekday=new Intl.DateTimeFormat('de-DE',{weekday:'short',day:'numeric',month:'numeric'});
const timeStyle={hour:'2-digit',minute:'2-digit',hourCycle:'h23'} as const;
const clock=new Intl.DateTimeFormat('de-DE',timeStyle);
const offsetClock=new Intl.DateTimeFormat('de-DE',{...timeStyle,timeZoneName:'shortOffset'});
const names=new Intl.Collator('de-DE');

function localDate(value:Date) {
  return [String(value.getFullYear()).padStart(4,'0'),String(value.getMonth()+1).padStart(2,'0'),String(value.getDate()).padStart(2,'0')].join('-');
}

function localDay(value:Date, delta:number) {
  const day=new Date(value);
  day.setDate(day.getDate()+delta);
  day.setHours(0,0,0,0);
  return day;
}

function startOfWeek(value:Date) {
  return localDay(value,-((value.getDay()+6)%7));
}

type Day = {key:string; starts:Date; ends:Date; repeatsHour:boolean};
type Slot = {booking:PlanningBooking; period:string};
type Resource = {label:string; person:boolean; location:string | null; days:Map<string, Slot[]>};

function assignDays(bookings:PlanningBooking[], days:Day[]) {
  const resources=new Map<string,Resource>();
  for(const booking of bookings) {
    const key=`${booking.resource_kind}:${booking.resource_id}:${booking.location_id ?? ''}`;
    let resource=resources.get(key);
    if(!resource) {
      resource={
        label:booking.inventory_number ? `${booking.resource_name} (${booking.inventory_number})` : booking.resource_name,
        person:booking.resource_kind==='person',location:booking.location_name,days:new Map(),
      };
      resources.set(key,resource);
    }
    const start=Date.parse(booking.starts_at);
    const end=Date.parse(booking.ends_at);
    const endsAfterMillisecond=microsecondsWithinMillisecond(booking.ends_at)>0;
    for(const day of days) {
      const startOfDay=day.starts.getTime();
      const endOfDay=day.ends.getTime();
      if(start>=endOfDay || end<startOfDay || (end===startOfDay && !endsAfterMillisecond)) continue;
      const formatter=day.repeatsHour?offsetClock:clock;
      const from=formatter.format(Math.max(start,startOfDay));
      const to=end>=endOfDay?'24:00':formatter.format(end);
      const slots=resource.days.get(day.key) ?? [];
      slots.push({booking,period:`${from}–${to}`});
      resource.days.set(day.key,slots);
    }
  }
  return [...resources].sort(([,a],[,b])=>Number(b.person)-Number(a.person)
    || names.compare(a.label,b.label) || names.compare(a.location ?? '',b.location ?? ''));
}

function filterBookings(bookings:PlanningBooking[],search:string) {
  const term=search.trim();
  if(!term) return bookings;
  const pattern=new RegExp(term.replace(/[.*+?^{}$()|[\]\\]/g,'\\$&'),'iu');
  return bookings.filter(booking=>[booking.project_name,booking.resource_name,booking.inventory_number,booking.location_name]
    .some(value=>value!==null && pattern.test(value)));
}

function compareBookings(left:PlanningBooking,right:PlanningBooking) {
  // The range endpoint formats both times as UTC with six fractional digits.
  if(left.starts_at!==right.starts_at) return left.starts_at<right.starts_at ? -1 : 1;
  if(left.id===right.id) return 0;
  return left.id<right.id ? -1 : 1;
}

function WeekSearch({search,setSearch,input}:{search:string;setSearch:(value:string)=>void;input:RefObject<HTMLInputElement|null>}) {
  return <>
    <div className="week-controls">
      <Field label="Buchungen suchen" describedBy="week-search-hint">{props=><input {...props}
        type="search" ref={input} value={search} onChange={event=>setSearch(event.currentTarget.value)}/>}</Field>
      <button type="button" disabled={!search} onClick={()=>{setSearch('');input.current?.focus();}}>Suche zurücksetzen</button>
    </div>
    <small id="week-search-hint" className="subtle">Projekt, Ressource, Inventarnummer oder Lagerort.</small>
  </>;
}

function useWeekReturnFocus(loaded:boolean,returnLink:ReservationLink|undefined,searchInput:RefObject<HTMLInputElement|null>) {
  const restored=useRef<ReservationLink>(undefined);
  useEffect(()=>{
    if(!loaded || !returnLink || restored.current===returnLink) return;
    const frame=requestAnimationFrame(()=>{
      const href=projectReservationHash(returnLink.projectId,returnLink.id);
      const target=document.querySelector<HTMLAnchorElement>(`.week-booking a[href="${CSS.escape(href)}"]`);
      (target ?? searchInput.current)?.focus();
      restored.current=returnLink;
    });
    return ()=>cancelAnimationFrame(frame);
  },[loaded,returnLink,searchInput]);
}

export function WeeklyPlanning({accountId,selectedWeek,onWeek,search,onSearch,openProject,onSessionExpired,returnLink}:{
  accountId:string; selectedWeek:string | undefined; onWeek:(week:string)=>void; search:string; onSearch:(value:string)=>void;
  openProject:(id:string)=>void; onSessionExpired:()=>void; returnLink?:ReservationLink;
}) {
  const searchInput=useRef<HTMLInputElement>(null);
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState<{from:string; bookings:PlanningBooking[]; error:string}>();
  const today=selectedWeek?new Date(`${selectedWeek}T12:00:00`):new Date();
  const monday=startOfWeek(today);
  const days=Array.from({length:7},(_,index)=>{
    const starts=localDay(monday,index);
    const ends=localDay(monday,index+1);
    return {key:localDate(starts),starts,ends,repeatsHour:starts.getTimezoneOffset()<new Date(ends.getTime()-1).getTimezoneOffset()};
  });
  const from=monday.toISOString();
  const to=days[6].ends.toISOString();
  const current=result?.from===from ? result : undefined;
  const expireSession=useEffectEvent(onSessionExpired);

  useEffect(()=>{
    let active=true;
    void loadCursorList<PlanningBooking>('planning/reservations','Wochenplanung',{from,to}).then(
      bookings=>{if(active) setResult({from,bookings:bookings.sort(compareBookings),error:''});},
      error=>{
        if(!active) return;
        if(error instanceof ApiError && error.status===401) {
          expireSession();
          return;
        }
        setResult({from,bookings:[],error:error instanceof Error?error.message:'Die Wochenplanung konnte nicht geladen werden.'});
      },
    );
    return ()=>{active=false;};
  },[from,to,attempt]);

  useWeekReturnFocus(Boolean(current),returnLink,searchInput);

  function choose(value:Date) {
    if(!Number.isFinite(value.getTime())) return;
    const selected=localDate(startOfWeek(value));
    if(selected===days[0].key) return;
    setResult(undefined);
    onWeek(selected);
  }

  const bookings=current && !current.error ? filterBookings(current.bookings,search) : [];
  const resources=assignDays(bookings,days);
  return <>
    <Panel title={`${date(from)} bis ${date(days[6].starts.toISOString())}`}
      action={<span className="subtle">{Intl.DateTimeFormat().resolvedOptions().timeZone}</span>}>
      <div className="panel-body">
        <div className="week-controls">
          <div className="actions">
            <button type="button" onClick={()=>choose(localDay(monday,-7))}>Vorige Woche</button>
            <button type="button" onClick={()=>choose(new Date())}>Diese Woche</button>
            <button type="button" onClick={()=>choose(localDay(monday,7))}>Nächste Woche</button>
          </div>
          <Field label="Datum der Woche">{props=><input {...props} type="date" value={days[0].key} onChange={event=>choose(new Date(`${event.target.value}T12:00:00`))}/>}</Field>
        </div>
        <WeekSearch search={search} setSearch={onSearch} input={searchInput}/>
        <div className="actions"><WeeklyBookingExport bookings={bookings} week={days[0].key}/>
          <WeeklyCalendarExport key={JSON.stringify([accountId,from,search,attempt])} accountId={accountId}
            bookings={bookings} week={days[0].key} onSessionExpired={onSessionExpired}/>
        </div>
        {!current && <p className="subtle" role="status">Reservierungen werden geladen …</p>}
        {current?.error && <div className="actions">
          <p className="inline-error" role="alert">{current.error}</p>
          <button type="button" onClick={()=>{setResult(undefined);setAttempt(value=>value+1);}}>Erneut laden</button>
        </div>}
        {current && !current.error && !resources.length && <p className="subtle" role="status">
          {current.bookings.length ? 'Keine Reservierungen für diese Suche.' : 'Keine Reservierungen in dieser Woche.'}
        </p>}
      </div>
    </Panel>
    {resources.map(([key,resource])=><Panel key={key} title={resource.label}
      action={resource.location && <span className="subtle">{resource.location}</span>}>
      <div className="week-grid">{days.map(day=>{
        const slots=resource.days.get(day.key) ?? [];
        return <section aria-label={weekday.format(day.starts)} key={day.key} className={`week-day ${slots.length?'':'week-day-empty'}`}>
          <h3><time dateTime={day.key}>{weekday.format(day.starts)}</time></h3>
          {slots.length>0 && <ul>{slots.map(({booking,period})=><li key={booking.id} className={`week-booking week-${booking.status}`}>
            <a className="text-button week-period" href={projectReservationHash(booking.project_id,booking.id)}
              aria-label={`${period} · Reservierung für ${resource.label} in ${booking.project_name} öffnen`}>{period}</a>
            <button type="button" className="text-button" onClick={()=>openProject(booking.project_id)}>{booking.project_name}</button>
            <span>{reservationStages[booking.status]}{resource.person?'':` · Menge ${booking.quantity}`}</span>
          </li>)}</ul>}
        </section>;
      })}</div>
    </Panel>)}
  </>;
}
