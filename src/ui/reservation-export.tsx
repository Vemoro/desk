import type { PlanningBooking } from '../server/contracts';
import { downloadBlob,inventoryName,name,reservationStages,type Row } from './client';
import { csvFile,csvText } from './csv';
import type { Data } from './projects';

function localTimestamp(value:string,submillisecond=0) {
  const instant=new Date(value);
  if(!Number.isFinite(instant.getTime())) return '';
  const offset=-instant.getTimezoneOffset();
  const absoluteOffset=Math.abs(offset);
  const hours=String(Math.floor(absoluteOffset/60)).padStart(2,'0');
  const minutes=String(absoluteOffset%60).padStart(2,'0');
  const local=new Date(instant.getTime()+offset*60_000).toISOString().split('.')[0];
  const rawFraction=/T\d{2}:\d{2}:\d{2}\.(\d+)/.exec(value)?.[1]??'';
  const precision=rawFraction.length<=3 && submillisecond
    ? rawFraction.padEnd(3,'0')+String(submillisecond).padStart(3,'0') : rawFraction;
  const fraction=precision.replace(/0+$/,'');
  return local+(fraction?'.'+fraction:'')+(offset<0?'-':'+')+hours+':'+minutes;
}

export function ReservationExport({rows,data}:{rows:Row[];data:Pick<Data,'users'|'items'|'locations'>}) {
  function download() {
    const lines=rows.map(row=>[
      csvText(row.user_id?name(data.users,row.user_id):inventoryName(data.items,row.item_id)),
      csvText(localTimestamp(row.starts_at,row.starts_at_submillisecond)),csvText(localTimestamp(row.ends_at,row.ends_at_submillisecond)),row.quantity,
      csvText(reservationStages[row.status]??'–'),csvText(row.location_id?name(data.locations,row.location_id):''),
    ].join(';'));
    downloadBlob('vormerkungen.csv',csvFile(['Ressource;Beginn;Ende;Menge;Status;Lagerort',...lines]));
  }

  return <button type="button" disabled={!rows.length} onClick={download}>Vormerkungen als CSV herunterladen</button>;
}

export function WeeklyBookingExport({bookings,week}:{bookings:PlanningBooking[];week:string}) {
  function download() {
    const lines=bookings.map(booking=>[
      csvText(booking.project_name),csvText(booking.resource_kind==='person'?'Personal':'Inventar'),
      csvText(booking.resource_name),csvText(booking.inventory_number??''),csvText(booking.location_name??''),
      csvText(localTimestamp(booking.starts_at)),csvText(localTimestamp(booking.ends_at)),booking.quantity,
      csvText(reservationStages[booking.status]??'–'),
    ].join(';'));
    const header='Projekt;Ressourcentyp;Ressource;Inventarnummer;Lagerort;Beginn;Ende;Menge;Status';
    downloadBlob(`wochenplanung-${week}.csv`,csvFile([header,...lines]));
  }

  return <button type="button" disabled={!bookings.length} onClick={download}>Wochenbuchungen als CSV herunterladen</button>;
}
