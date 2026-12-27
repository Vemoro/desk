import { useEffect, useState } from 'react';
import { microsecondsWithinMillisecond } from '../time';
import type { Data } from './projects';

type Booking=Data['reservations'][number];

export const endedCheckoutsPath='open-checkouts-ended';

function checkoutDeadline(row:Booking) {
  const submillisecond=row.ends_at_submillisecond ?? microsecondsWithinMillisecond(row.ends_at);
  return Date.parse(row.ends_at)+Number(submillisecond>0);
}

function useCheckoutClock(deadlines:number[]) {
  const [now,setNow]=useState(Date.now);
  const next=deadlines.reduce((earliest,end)=>end>now ? Math.min(earliest,end) : earliest,Infinity);
  useEffect(()=>{
    const refresh=()=>setNow(Date.now());
    const refreshVisible=()=>{if(document.visibilityState==='visible') refresh();};
    const timer=Number.isFinite(next) ? window.setTimeout(refresh,Math.min(next-Date.now(),2_147_483_647)) : undefined;
    window.addEventListener('focus',refresh);
    document.addEventListener('visibilitychange',refreshVisible);
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener('focus',refresh);
      document.removeEventListener('visibilitychange',refreshVisible);
    };
  },[next,now]);
  return now;
}

export function useOpenCheckouts(bookings:Booking[]) {
  const checkouts=bookings.filter(row=>row.item_id && row.checked_out>0)
    .map(row=>({row,deadline:checkoutDeadline(row)}));
  const now=useCheckoutClock(checkouts.map(({deadline})=>deadline));
  return {checkouts,now};
}
