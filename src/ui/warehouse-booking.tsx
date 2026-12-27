import { useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { api, inventoryName, moment, name } from './client';
import type { Data } from './projects';
import type { ReservationLookup } from './linked-reservation';
import type { WarehousePreparationAction, WarehousePreparationLink } from './warehouse-preparation-link';
import { Expand, Form, hasPendingWrite, type Run } from './widgets';

type Booking = Data['reservations'][number];
export type PrepareReturn = (bookingId:string)=>void;

export function bookingPeriod(row:Booking) {
  return moment(row.starts_at)+' bis '+moment(row.ends_at);
}

function bookingContext(data:Data,row:Booking) {
  return [name(data.projects,row.project_id),inventoryName(data.items,row.item_id),
    name(data.locations,row.location_id),bookingPeriod(row)].join(' · ');
}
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

export function WarehouseBooking({data,bookings,run,accountId,prepareReturn,preparationLookup}:{
  data:Data; bookings:Booking[]; run:Run; accountId:string; prepareReturn:Ref<PrepareReturn>; preparationLookup?:ReservationLookup<WarehousePreparationLink>;
}) {
  const panel=useRef<HTMLDetailsElement>(null);
  const pendingContext=useRef<HTMLParagraphElement>(null);
  const [directReturn,setDirectReturn]=useState<string>();
  const [formVersion,setFormVersion]=useState(0);
  const retryScope='movements:'+accountId+':booking';
  const [directBooking,setDirectBooking]=useState(()=>hasPendingWrite(retryScope)?undefined:preparationLookup?.link.id);
  const [action,setAction]=useState(directBooking ? preparationLookup?.link.action ?? '' : '');
  const [bookingId,setBookingId]=useState(directBooking ?? '');
  const preparationNotice=useRef<HTMLParagraphElement>(null);
  const awaitingPreparation=Boolean(directBooking && preparationLookup?.state==='loading');
  const {now,refresh}=useIssueClock(action,bookings);
  useImperativeHandle(prepareReturn,()=>id=>{
    const details=panel.current;
    if(!details) return;
    details.open=true;
    const quantity=details.querySelector<HTMLInputElement>('input[name="quantity"]');
    if(hasPendingWrite(retryScope) || quantity?.disabled) {
      (pendingContext.current ?? details.querySelector('summary'))?.focus();
      return;
    }
    setDirectBooking(undefined);
    setDirectReturn(id);
    setAction('return');
    setBookingId(id);
    setFormVersion(version=>version+1);
  },[retryScope]);
  useLayoutEffect(()=>{
    if(formVersion) panel.current?.querySelector<HTMLElement>('input[name="quantity"]')?.focus();
  },[formVersion]);
  const itemsById=new Map(data.items.map(item=>[item.id,item]));
  const eligible=bookings.filter(booking=>canChoose(booking,action,itemsById.get(booking.item_id)?.kind,now));
  const choices=eligible.flatMap(row=>{
    const limit=action==='return' ? row.checked_out : row.bookable_quantity;
    if(action && !(limit>0)) return [];
    return [{value:row.id,limit,
      label:bookingContext(data,row)}];
  });
  const selected=(!directBooking || preparationLookup?.state==='ready') ? choices.find(choice=>choice.value===bookingId) : undefined;
  const selectedId=selected?.value;
  const maximum=action ? selected?.limit : undefined;
  const noChoice=eligible.length ? 'Für die passenden Reservierungen ist derzeit keine Menge buchbar.' : emptyChoice[action];
  useEffect(()=>{
    if (bookingId && !selectedId && !awaitingPreparation) setBookingId('');
  },[bookingId,selectedId,awaitingPreparation]);

  usePreparationFocus(preparationLookup?.state,directBooking,selectedId,retryScope,panel,pendingContext,preparationNotice);

  return <Expand title="Ausgabe, Rückgabe oder Verbrauch" detailsRef={panel}>
    <Form key={formVersion} caption="Bewegung buchen" retryScope={retryScope} disabled={awaitingPreparation} rejectionStatuses={[400,403,409]}
      onConfirmed={values=>{if(values.reservation_id===directReturn) setDirectReturn(undefined);}} fields={[
      {name:'action',label:'Bewegungsart',choices:actions,required:true,value:action,onChange:value=>{setDirectReturn(undefined);setDirectBooking(undefined);setAction(value);refresh();}},
      {name:'reservation_id',label:'Projektreservierung',choices,required:true,value:selectedId,onChange:value=>{setDirectReturn(undefined);setDirectBooking(undefined);setBookingId(value);},
        hint:choices.length===0 ? noChoice : undefined,describedBy:selected?'warehouse-booking-details':undefined},
      {name:'quantity',label:'Menge',type:'number',min:1,max:maximum,value:1,required:true,
        describedBy:maximum?'warehouse-booking-quantity':undefined},
    ]} submit={(input,key)=>run(()=>api('movements','POST',{...input,quantity:Number(input.quantity)},key,accountId),
      'Lagerbewegung gebucht.',{reportInlineError:true})}>
      {({pendingValues})=>{
        if(pendingValues) {
          const pending=data.reservations.find(row=>row.id===pendingValues.reservation_id);
          return <p ref={pendingContext} tabIndex={-1} className="wide booking-details">
            Ausstehende Buchung: {actions.find(entry=>entry.value===pendingValues.action)?.label} · Menge {pendingValues.quantity}
            {pending && <> · {bookingContext(data,pending)}</>} · Reservierung {pendingValues.reservation_id}
          </p>;
        }
        if(!selected && directBooking && preparationLookup) return <WarehousePreparationNotice state={preparationLookup.state} action={preparationLookup.link.action} messageRef={preparationNotice}
          retry={()=>{setBookingId(directBooking);preparationLookup.retry();}}/>;
        if(!selected) return directReturn && <p role="status" className="wide">
          Für diese Ausgabe ist keine Rückgabe mehr offen. Prüfe die aktuelle Liste.
        </p>;
        return <p id="warehouse-booking-details" className="wide booking-details">{selected.label}
          {(directReturn || directBooking) && <> · Reservierung {directReturn ?? directBooking}</>}
          {maximum ? <> · <strong id="warehouse-booking-quantity">Noch {maximum} buchbar</strong></> : null}
        </p>;
      }}
    </Form>
  </Expand>;
}

function usePreparationFocus(
  state:ReservationLookup['state']|undefined,directBooking:string|undefined,selectedId:string|undefined,retryScope:string,
  panel:RefObject<HTMLDetailsElement|null>,pendingContext:RefObject<HTMLParagraphElement|null>,preparationNotice:RefObject<HTMLParagraphElement|null>,
) {
  useLayoutEffect(()=>{
    const details=panel.current;
    if(!state || !details) return;
    if(hasPendingWrite(retryScope)) {
      details.open=true;
      (pendingContext.current ?? details.querySelector('summary'))?.focus();
    } else if(directBooking) {
      details.open=true;
      if(selectedId) details.querySelector<HTMLInputElement>('input[name="quantity"]')?.focus();
      else preparationNotice.current?.focus();
    }
  },[state,directBooking,retryScope,selectedId,panel,pendingContext,preparationNotice]);
}

function WarehousePreparationNotice({state,action,messageRef,retry}:{
  state:ReservationLookup['state'];action:WarehousePreparationAction;messageRef:RefObject<HTMLParagraphElement|null>;retry:()=>void;
}) {
  const context=action==='issue' ? 'eine Geräteausgabe' : 'einen Verbrauch';
  const message=state==='loading' ? 'Reservierung wird geprüft …'
    : state==='error' ? 'Aktuelle Reservierung konnte nicht geladen werden.'
    : action==='return' ? 'Für diese Reservierung ist keine Rückgabe mehr offen.'
    : 'Diese Reservierung ist derzeit nicht für '+context+' verfügbar.';
  return <div className="wide">
    <p ref={messageRef} tabIndex={-1} role="status">{message}</p>
    {state==='error' && <button type="button" onClick={retry}>Reservierung erneut laden</button>}
  </div>;
}
