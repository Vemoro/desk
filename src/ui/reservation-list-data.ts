import type { Row } from './client';
import { loadCursorList } from './cursor-list-data';

type Reservation = Row & {starts_at:string;starts_at_submillisecond:number;user_id:string|null};

function compareReservations(left:Reservation,right:Reservation) {
  return Date.parse(left.starts_at)-Date.parse(right.starts_at)
    || (left.starts_at_submillisecond??0)-(right.starts_at_submillisecond??0)
    || Number(!left.user_id)-Number(!right.user_id)
    || left.id.localeCompare(right.id,'en');
}

export async function loadReservations(expectedAccount?:string) {
  return (await loadCursorList<Reservation>('reservations','Reservierungen',{include:'movement-history'},'id',undefined,expectedAccount)).sort(compareReservations);
}
