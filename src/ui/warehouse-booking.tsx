import { useEffect, useState } from 'react';
import { api, inventoryName, moment, name } from './client';
import type { Data } from './projects';
import { Expand, Form, type Run } from './widgets';

type Booking = Data['reservations'][number];
const actions=[
  {value:'issue',label:'Ausgabe'},
  {value:'return',label:'Rückgabe'},
  {value:'consume',label:'Verbrauch'},
];
const emptyChoice:Record<string,string>={
  issue:'Keine feste Gerätereservierung im aktuellen Ausgabezeitfenster.',
  return:'Keine offene Geräteausgabe für eine Rückgabe.',
  consume:'Keine feste Reservierung für Verbrauchsmaterial.',
};

function canChoose(booking:Booking,action:string,kind:string|undefined,now:number) {
  if (!action) return true;
  if (action==='return') return kind==='equipment' && booking.checked_out>0;
  if (booking.status!=='firm') return false;
  if (action==='consume') return kind==='consumable';
  return action==='issue' && kind==='equipment' && Date.parse(booking.starts_at)<=now && now<Date.parse(booking.ends_at);
}

function useIssueClock(action:string,bookings:Booking[]) {
  const [now,setNow]=useState(Date.now);
  useEffect(()=>{
    if (action!=='issue') return;
    const refresh=()=>setNow(Date.now());
    const boundaries=bookings.filter(booking=>booking.status==='firm')
      .flatMap(booking=>[Date.parse(booking.starts_at),Date.parse(booking.ends_at)])
      .filter(timestamp=>timestamp>now);
    const next=boundaries.reduce((earliest,timestamp)=>Math.min(earliest,timestamp),Infinity);
    const timer=Number.isFinite(next) ? window.setTimeout(refresh,Math.min(next-Date.now(),2_147_483_647)) : undefined;
    window.addEventListener('focus',refresh);
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener('focus',refresh);
    };
  },[action,bookings,now]);
  return {now,refresh:()=>setNow(Date.now())};
}

export function WarehouseBooking({data,bookings,run,accountId}:{
  data:Data; bookings:Booking[]; run:Run; accountId:string;
}) {
  const [action,setAction]=useState('');
  const [bookingId,setBookingId]=useState('');
  const {now,refresh}=useIssueClock(action,bookings);
  const itemsById=new Map(data.items.map(item=>[item.id,item]));
  const eligible=bookings.filter(booking=>canChoose(booking,action,itemsById.get(booking.item_id)?.kind,now));
  const choices=eligible.flatMap(row=>{
    const limit=action==='return' ? row.checked_out : row.bookable_quantity;
    if(action && !(limit>0)) return [];
    return [{value:row.id,limit,
      label:`${name(data.projects,row.project_id)} · ${inventoryName(data.items,row.item_id)} · ${name(data.locations,row.location_id)} · ${moment(row.starts_at)} bis ${moment(row.ends_at)}`}];
  });
  const selected=choices.find(choice=>choice.value===bookingId);
  const selectedId=selected?.value;
  const maximum=action ? selected?.limit : undefined;
  const noChoice=eligible.length ? 'Für die passenden Reservierungen ist derzeit keine Menge buchbar.' : emptyChoice[action];
  useEffect(()=>{
    if (bookingId && !selectedId) setBookingId('');
  },[bookingId,selectedId]);

  return <Expand title="Ausgabe, Rückgabe oder Verbrauch">
    <Form caption="Bewegung buchen" retryScope={`movements:${accountId}:booking`} fields={[
      {name:'action',label:'Bewegungsart',choices:actions,required:true,value:action,onChange:value=>{setAction(value);refresh();}},
      {name:'reservation_id',label:'Projektreservierung',choices,required:true,value:selectedId,onChange:setBookingId,
        hint:choices.length===0 ? noChoice : undefined,describedBy:selected?'warehouse-booking-details':undefined},
      {name:'quantity',label:'Menge',type:'number',min:1,max:maximum,value:1,required:true,
        describedBy:maximum?'warehouse-booking-quantity':undefined},
    ]} submit={(input,key)=>run(()=>api('movements','POST',{...input,quantity:Number(input.quantity)},key,accountId),
      'Lagerbewegung gebucht.',{reportWriteRejection:true})}>
      {selected&&<p id="warehouse-booking-details" className="wide booking-details">{selected.label}
        {maximum ? <> · <strong id="warehouse-booking-quantity">Noch {maximum} buchbar</strong></> : null}
      </p>}
    </Form>
  </Expand>;
}
