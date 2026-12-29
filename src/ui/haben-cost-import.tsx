import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import type { HabenCostLine, HabenCostPreview, HabenCostPreviewInput } from '../server/haben-cost-preview-contract';
import { api, calendarDate, euros } from './client';
import { Field } from './field';
import type { ObjectOption } from './object-choice';
import { FormDialog, noWrite, Table, type Run } from './widgets';

import './haben-cost-import.css';

const endpoint='integrations/haben/costs';

export function HabenCostImport({projects,run}:{projects:ObjectOption[];run:Run}) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  return <div>
    <button type="button" className="primary" onClick={event=>setTrigger(event.currentTarget)}>Haben-Ist-Kosten abrufen</button>
    {trigger && <HabenCostDialog trigger={trigger} dismiss={()=>setTrigger(undefined)} projects={projects} run={run}/>}
  </div>;
}

function HabenCostDialog({trigger,dismiss,projects,run}:{
  trigger:HTMLButtonElement; dismiss:()=>void; projects:ObjectOption[]; run:Run;
}) {
  const [range,setRange]=useState<HabenCostPreviewInput>({from:'',to:''});
  const [preview,setPreview]=useState<HabenCostPreview>();
  const [error,setError]=useState('');
  const [pending,setPending]=useState<'preview'|'confirm'>();
  const heading=useRef<HTMLHeadingElement>(null);
  const errorMessage=useRef<HTMLParagraphElement>(null);

  useEffect(()=>{
    if(preview) heading.current?.focus();
  },[preview]);

  useEffect(()=>{
    if(error && !pending) errorMessage.current?.focus();
  },[error,pending]);

  function changeDate(field:keyof HabenCostPreviewInput,value:string) {
    setRange(previous=>({...previous,[field]:value}));
    setPreview(undefined);
    setError('');
  }

  async function inspect() {
    setPreview(undefined);
    setError('');
    if(range.from>range.to) {
      setError('Das Enddatum muss am oder nach dem Startdatum liegen.');
      return false;
    }
    setPending('preview');
    try {
      await run(async isCurrent=>{
        const result=await api<HabenCostPreview>(endpoint+'/preview','POST',range);
        if(isCurrent()) setPreview(result);
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(problem) {
      setError(problem instanceof Error ? problem.message : 'Die Vorschau konnte nicht geladen werden.');
    } finally {
      setPending(undefined);
    }
    return false;
  }

  async function confirm(revision:string) {
    setPending('confirm');
    try {
      return await run(()=>api(endpoint+'/confirm','POST',{...range,revision}),'Haben-Ist-Kosten übernommen.',
        {reportInlineError:true});
    } catch(problem) {
      setPreview(undefined);
      const message=problem instanceof Error ? problem.message : 'Die Übernahme konnte nicht bestätigt werden.';
      setError(message+' Lade die Vorschau erneut, um den aktuellen Stand zu prüfen.');
      return false;
    } finally {
      setPending(undefined);
    }
  }

  const revision=preview && !preview.blockedReason && preview.rows.length ? preview.revision : null;
  return <FormDialog title="Haben-Ist-Kosten abrufen" trigger={trigger} dismiss={dismiss}>{save=><>
    <form className="form-grid haben-cost-dates" onSubmit={event=>{event.preventDefault();void save(inspect);}}>
      <Field label="Buchungsdatum von">{props=><input {...props} type="date" required disabled={Boolean(pending)}
        value={range.from} onChange={event=>changeDate('from',event.currentTarget.value)}/>}</Field>
      <Field label="Buchungsdatum bis">{props=><input {...props} type="date" required disabled={Boolean(pending)}
        value={range.to} onChange={event=>changeDate('to',event.currentTarget.value)}/>}</Field>
      <button type="submit" disabled={Boolean(pending)}>{pending==='preview'?'Vorschau wird geladen …':'Vorschau laden'}</button>
    </form>
    {error && <p ref={errorMessage} tabIndex={-1} className="inline-error" role="alert">{error}</p>}
    {preview && <HabenPreview preview={preview} projects={projects} heading={heading}/>}
    {revision && <div className="actions haben-cost-confirm">
      <button type="button" className="primary" disabled={Boolean(pending)} onClick={()=>void save(()=>confirm(revision))}>
        {pending==='confirm'?'Wird übernommen …':'Geprüfte Zeilen übernehmen'}
      </button>
    </div>}
  </>}</FormDialog>;
}

function HabenPreview({preview,projects,heading}:{
  preview:HabenCostPreview; projects:ObjectOption[]; heading:RefObject<HTMLHeadingElement|null>;
}) {
  const labels=new Map(projects.map(project=>[project.value,project.label]));
  return <section className="haben-cost-preview">
    <h3 ref={heading} tabIndex={-1}>Vorschau der Buchungszeilen</h3>
    <p className="subtle">{preview.rows.length} {preview.rows.length===1?'Zeile':'Zeilen'} · Kostenstelle {preview.dimension.toUpperCase()} · {new URL(preview.origin).host}</p>
    {preview.blockedReason && <p className="inline-error" role="alert">{preview.blockedReason}</p>}
    {preview.rows.length>0 && <Table numeric={[3]} headers={['Buchungsdatum','Buchung','Kostenstelle','Betrag','Projektvorschlag']}
      rows={preview.rows.map(row=>({key:row.id,cells:[
        calendarDate(row.bookingDate),
        <PreviewBooking row={row}/>,
        row.costCenters[preview.dimension] || '–',euros(row.amount),
        row.suggestedProjectId ? labels.get(row.suggestedProjectId) ?? 'Projekt nicht verfügbar' : 'Ohne Zuordnung',
      ]}))}/>}
  </section>;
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