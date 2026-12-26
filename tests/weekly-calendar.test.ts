import { expect,test } from 'bun:test';
import { ownFirmBookings,weeklyCalendar } from '../src/ui/weekly-calendar';
import type { PlanningBooking } from '../src/server/contracts';

const accountId='00d223fb-6bd5-4e8d-a5a2-fc2365576d77';
const id='bbdf8f88-8418-4483-8660-e20dae606a0d';
const clock=new Date('2028-07-14T09:10:11.123Z');
const booking:PlanningBooking={
  id,project_id:'fb7ec1d2-b2d0-4b79-98c2-18294c4eee39',project_name:'Muster Büroinstallation',
  resource_id:accountId,resource_name:'Mira Muster',resource_kind:'person',
  inventory_number:null,location_id:null,location_name:null,quantity:1,status:'firm',
  starts_at:'2028-07-16T21:15:00.000000Z',ends_at:'2028-07-17T05:30:00.000000Z',
};

test('Nur eigene feste Personalbuchungen kommen für den Kalender infrage',()=>{
  const data:PlanningBooking[]=[
    booking,
    {...booking,resource_id:'f83cfbb2-45e8-422a-aa85-f18c389f0532'},
    {...booking,resource_kind:'item'},
    {...booking,status:'tentative'},
  ];
  expect(ownFirmBookings(data,accountId)).toEqual([booking]);
  expect(ownFirmBookings(data,'938b8e4a-28b3-4f79-b27b-8dfd9e40ac1f')).toEqual([]);
});

test('Kalender verwendet vollständige UTC-Zeitpunkte und eine stabile Reservierungs-ID',()=>{
  const calendar=weeklyCalendar([booking],clock);
  expect(calendar).toContain('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n');
  expect(calendar).toMatch(/\r\nPRODID:[^\r\n]+\r\n/);
  expect(calendar).toContain('DTSTAMP:20280714T091011Z\r\n');
  expect(calendar).toContain('DTSTART:20280716T211500Z\r\nDTEND:20280717T053000Z\r\n');
  expect(calendar).toContain('UID:'+id+'\r\n');
  expect(calendar).toContain('SUMMARY:Muster Büroinstallation\r\n');
  expect(calendar.endsWith('END:VEVENT\r\nEND:VCALENDAR\r\n')).toBe(true);
  expect(calendar).not.toContain(accountId);
  expect(calendar).not.toMatch(/(?:METHOD|ATTENDEE|ORGANIZER|URL|LOCATION):|Mira Muster/);
  const next=weeklyCalendar([{...booking,starts_at:'2028-07-17T00:00:00Z'}],new Date('2028-07-15T00:00:00Z'));
  expect(next).toContain('UID:'+id+'\r\n');
});

test('Kalender rundet alle sechs Nachkommastellen nach außen und erhält die Zeitumstellung in UTC',()=>{
  const events=[
    {...booking,starts_at:'2028-10-29T00:15:59.999001Z',ends_at:'2028-10-29T00:16:00.000001Z'},
    {...booking,id:'7b076d18-76e5-4af1-97ae-43f131cecf7f',starts_at:'2028-10-29T01:15:00.000000Z',ends_at:'2028-10-29T01:30:00.000000Z'},
    {...booking,id:'0c85e6e2-a070-4257-9c70-7ae2989cea86',starts_at:'2028-10-29T03:00:00.000001Z',ends_at:'2028-10-29T03:00:00.000002Z'},
  ];
  const calendar=weeklyCalendar(events,clock);
  expect(calendar).toContain('DTSTART:20281029T001559Z\r\nDTEND:20281029T001601Z\r\n');
  expect(calendar).toContain('DTSTART:20281029T011500Z\r\nDTEND:20281029T013000Z\r\n');
  expect(calendar).toContain('DTSTART:20281029T030000Z\r\nDTEND:20281029T030001Z\r\n');
});

test('Kalender faltet UTF-8 und hält Freitext innerhalb einer Kalender-Eigenschaft',()=>{
  const title='Büro, Verkauf; West\\Nord\r\nATTENDEE:mailto:muster@example.test\rHaus\nWest\u0007flügel '+'𝄞Ü'.repeat(30);
  const calendar=weeklyCalendar([{...booking,project_name:title}],clock);
  const lines=calendar.split('\r\n');
  expect(lines.every(line=>Buffer.byteLength(line,'utf8')<=75)).toBe(true);
  expect(lines.filter(line=>line.startsWith(' ')).length).toBeGreaterThan(1);
  const unfolded=calendar.replace(/\r\n /g,'');
  expect(unfolded).toContain('SUMMARY:Büro\\, Verkauf\\; West\\\\Nord\\nATTENDEE:mailto:muster@example.test\\nHaus\\nWest�flügel '+'𝄞Ü'.repeat(30)+'\r\n');
  expect(unfolded).not.toContain('\r\nATTENDEE:');
});

test('Ein Einsatz außerhalb des Kalenderformats verhindert den gesamten Dateiexport',()=>{
  const outOfRange={...booking,id:'08dc743a-8199-4332-92e1-4f8e98ecd236',
    starts_at:'9999-12-31T23:59:30.000000Z',ends_at:'9999-12-31T23:59:59.999999Z'};
  expect(()=>weeklyCalendar([booking,outOfRange],clock)).toThrow('Kalenderformat');
  expect(()=>weeklyCalendar([{...booking,starts_at:'2028-07-17T09:30:00.000002Z',
    ends_at:'2028-07-17T09:30:00.000001Z'}],clock)).toThrow('Kalenderformat');
});
