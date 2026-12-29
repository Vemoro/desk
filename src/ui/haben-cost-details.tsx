import { useEffect, useState } from 'react';
import type { HabenCostLine } from '../server/haben-cost-preview-contract';
import { api, calendarDate, euros, type Row } from './client';
import { FormDialog, noWrite, Table, type Run } from './widgets';

const sourceLabels=new Map([['manual','Manuell'],['haben-export','Haben-Export'],['haben-api','Haben-Aufwand'],['demo','Demo']]);

export function costSourceLabel(source:string) {
  return sourceLabels.get(source)??'„'+source+'“';
}

export function CostReference({row,run}:{row:Row;run:Run}) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  if(row.source!=='haben-api') return row.reference;
  return <>
    <button className="text-button" type="button" onClick={event=>setTrigger(event.currentTarget)}
      title={row.reference}>Buchungsdetails</button>
    {trigger && <HabenCostDetails id={row.id} run={run} trigger={trigger} dismiss={()=>setTrigger(undefined)}/>}
  </>;
}

function HabenCostDetails({id,run,trigger,dismiss}:{
  id:string; run:Run; trigger:HTMLButtonElement; dismiss:()=>void;
}) {
  const [line,setLine]=useState<HabenCostLine>();
  const [error,setError]=useState('');

  useEffect(()=>{
    let active=true;
    void run(async isCurrent=>{
      const result=await api<HabenCostLine>('integrations/haben/costs/'+encodeURIComponent(id));
      if(active && isCurrent()) setLine(result);
      return noWrite;
    },undefined,{kind:'read',reportInlineError:true}).catch(()=>{
      if(active) setError('Die Buchungsdetails konnten nicht geladen werden. Öffne sie erneut.');
    });
    return ()=>{active=false;};
  },[id]);

  const fields: [string,string|null][] = line ? [
    ['Buchungsdatum',calendarDate(line.bookingDate)],['Gebuchter Betrag',euros(line.amount)],
    ['KOST1',line.costCenters.kost1],['KOST2',line.costCenters.kost2],
    ['Zeilen-ID',line.id],['Buchungsvorgang',line.entryId],['Beleg-ID',line.documentId],
    ['Gegenbuchung zu',line.reversesEntryId],['Ersetzt Beleg',line.replacesDocumentId],
  ] : [];
  return <FormDialog title="Haben-Buchungsdetails" trigger={trigger} dismiss={dismiss}>{()=><>
    {error && <p role="alert" className="inline-error">{error}</p>}
    {!line && !error && <p role="status">Buchungsdetails werden geladen …</p>}
    {line && <Table headers={['Merkmal','Wert']} rows={fields.map(([label,value])=>({
      key:label,cells:[label,<span className="cost-center-value">{value || '–'}</span>],
    }))}/>}
  </>}</FormDialog>;
}
