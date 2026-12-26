import { useEffect, useRef, useState } from 'react';
import type { PlanningBooking } from '../server/contracts';
import { api, ApiError, downloadBlob } from './client';
import { browserSessionChange } from './browser-session';
import { ownFirmBookings, weeklyCalendar } from './weekly-calendar';

export function WeeklyCalendarExport({bookings,accountId,week,onSessionExpired}:{
  bookings:PlanningBooking[]; accountId:string; week:string; onSessionExpired:()=>void;
}) {
  const active=useRef(false);
  const pending=useRef(false);
  const [busy,setBusy]=useState(false);
  const [problem,setProblem]=useState('');
  const own=ownFirmBookings(bookings,accountId);

  useEffect(()=>{
    active.current=true;
    return ()=>{active.current=false;};
  },[]);

  async function download() {
    if(!own.length || pending.current) return;
    pending.current=true;
    setBusy(true);
    setProblem('');
    try {
      const session=browserSessionChange();
      const current=await api<{id:string}>('me');
      if(!active.current) return;
      if(current.id!==accountId || browserSessionChange()!==session) {
        onSessionExpired();
        return;
      }
      const calendar=weeklyCalendar(own,new Date());
      downloadBlob('einsatzplanung-'+week+'.ics',new Blob([calendar],{type:'text/calendar;charset=utf-8'}));
    } catch(error) {
      if(!active.current) return;
      if(error instanceof ApiError && error.status===401) onSessionExpired();
      else setProblem(error instanceof ApiError || error instanceof TypeError || error instanceof DOMException
        ? 'Der Kalenderdownload ist fehlgeschlagen. Prüfe die Verbindung und versuche es erneut.'
        : error instanceof Error ? error.message : 'Die Kalenderdatei konnte nicht erstellt werden.');
    } finally {
      pending.current=false;
      if(active.current) setBusy(false);
    }
  }

  return <>
    <button type="button" disabled={!own.length} aria-disabled={busy || undefined} aria-busy={busy || undefined} onClick={()=>void download()}>
      {busy?'Kalenderdatei wird vorbereitet …':'Eigene feste Einsätze als Kalenderdatei herunterladen'}
    </button>
    {problem && <p className="inline-error" role="alert">{problem}</p>}
  </>;
}
