import { useId, useState } from 'react';
import type { HabenCostLine, HabenCostPreview } from '../server/haben-cost-preview-contract';
import { calendarDate, euros } from './client';
import type { ObjectOption } from './object-choice';
import { Table } from './widgets';

export function HabenPreviewRows({rows,dimension,projects}:Pick<HabenCostPreview,'rows'|'dimension'> & {
  projects:ObjectOption[];
}) {
  const labels=new Map(projects.map(project=>[project.value,project.label]));
  return rows.length>0 && <Table numeric={[3]} headers={['Buchungsdatum','Buchung','Kostenstelle','Betrag','Projektvorschlag']}
    rows={rows.map(row=>({key:row.id,cells:[
      calendarDate(row.bookingDate),
      <PreviewBooking row={row}/>,
      row.costCenters[dimension] || '–',euros(row.amount),
      row.suggestedProjectId ? labels.get(row.suggestedProjectId) ?? 'Projekt nicht verfügbar' : 'Ohne Zuordnung',
    ]}))}/>;
}

function PreviewBooking({row}:{row:HabenCostLine}) {
  const [expanded,setExpanded]=useState(false);
  const target=useId();
  const bookingType=row.reversesEntryId?'Gegenbuchung':row.replacesDocumentId?'Ersatzbuchung':'Aufwand';
  return <>
    <span>{bookingType}</span><br/>
    <button type="button" className="text-button" aria-expanded={expanded} aria-controls={target}
      onClick={()=>setExpanded(value=>!value)}>Zeile {row.id.slice(0,8)}</button>
    <div id={target} hidden={!expanded} className="cost-center-value">
      <div>Zeilen-ID {row.id}</div>
      <div>Buchungsvorgang {row.entryId}</div>
      {row.documentId && <div>Beleg-ID {row.documentId}</div>}
      {row.reversesEntryId && <div>Gegenbuchung zu {row.reversesEntryId}</div>}
      {row.replacesDocumentId && <div>Ersetzt Beleg {row.replacesDocumentId}</div>}
    </div>
  </>;
}