import type { PlanningBooking } from '../server/contracts';
import { microsecondsWithinMillisecond } from '../time';

type CalendarBooking=Pick<PlanningBooking,'id'|'starts_at'|'ends_at'|'project_name'>;
const encoder=new TextEncoder();
const formatError='Mindestens ein Einsatz liegt außerhalb des unterstützten Kalenderformats.';

export function ownFirmBookings(bookings:PlanningBooking[],accountId:string) {
  return bookings.filter(booking=>booking.resource_kind==='person' && booking.resource_id===accountId && booking.status==='firm');
}

function calendarDate(timestamp:number) {
  if(!Number.isFinite(timestamp)) throw new Error(formatError);
  const instant=new Date(timestamp);
  if(instant.getUTCFullYear()<1 || instant.getUTCFullYear()>9999) throw new Error(formatError);
  return instant.toISOString().replace(/[-:]|\.\d{3}/g,'');
}

function calendarRange(start:string,end:string) {
  const startsAt=Date.parse(start);
  const endsAt=Date.parse(end);
  const startFraction=microsecondsWithinMillisecond(start);
  const endFraction=microsecondsWithinMillisecond(end);
  if(startsAt>endsAt || (startsAt===endsAt && startFraction>=endFraction)) throw new Error(formatError);
  const startSecond=Math.floor(startsAt/1000)*1000;
  const endSecond=Math.floor(endsAt/1000)*1000;
  const extendEnd=endsAt%1000!==0 || endFraction!==0;
  return {start:calendarDate(startSecond),end:calendarDate(endSecond+(extendEnd?1000:0))};
}

function calendarText(value:string) {
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g,'�')
    .replace(/\\/g,'\\\\').replace(/\r\n|\r|\n/g,'\\n').replace(/[;,]/g,'\\$&');
}

function fold(line:string) {
  let folded='';
  let width=0;
  for(const character of line) {
    const bytes=encoder.encode(character).length;
    if(width+bytes>75) {
      folded+='\r\n ';
      width=1;
    }
    folded+=character;
    width+=bytes;
  }
  return folded;
}

function calendarEvent(booking:CalendarBooking,stamp:string) {
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(booking.id)) throw new Error(formatError);
  const {start,end}=calendarRange(booking.starts_at,booking.ends_at);
  return [
    'BEGIN:VEVENT',
    'UID:'+booking.id,
    'DTSTAMP:'+stamp,
    'DTSTART:'+start,
    'DTEND:'+end,
    fold('SUMMARY:'+calendarText(booking.project_name)),
    'END:VEVENT',
  ];
}

export function weeklyCalendar(bookings:readonly CalendarBooking[],generatedAt:Date) {
  const stamp=calendarDate(generatedAt.getTime());
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Vemoro//Desk//DE',
    ...bookings.flatMap(booking=>calendarEvent(booking,stamp)),
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}
