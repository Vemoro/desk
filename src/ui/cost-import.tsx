import { useEffect, useRef, useState, type FormEvent } from 'react';
import { costBatchLimit, costImportConflictResponse } from '../server/contracts';
import { api, ApiError, euros } from './client';
import { parseCostCsv, type CostPreviewRow } from './cost-csv';
import { checkedCostEntries, CostImportReviewNotice, initialCostImportReview, loadCostImportPreview,
  recheckedCostImportReview, type CostImportPreview, type CostImportReview } from './cost-import-review';
import { Field } from './field';
import { Expand, Table, type Run } from './widgets';

function useCostImport(run:Run) {
  const [csv,setCsv]=useState('');
  const [preview,setPreview]=useState<CostImportPreview>();
  const [review,setReview]=useState<CostImportReview>();
  const [error,setError]=useState('');
  const [pending,setPending]=useState<'checking'|'importing'>();
  const busy=useRef(false);
  const input=useRef<HTMLTextAreaElement>(null);
  const heading=useRef<HTMLHeadingElement>(null);
  const reviewHeading=useRef<HTMLHeadingElement>(null);
  const focusPreview=useRef(false);
  const validCount=preview?.rows.filter(row=>row.entry).length??0;
  const overLimit=validCount>costBatchLimit;

  useEffect(()=>{
    if(!preview || !focusPreview.current) return;
    focusPreview.current=false;
    (review ? reviewHeading : heading).current?.focus();
  },[preview,review]);

  function clearPreview() {
    setPreview(undefined);
    setReview(undefined);
    setError('');
  }

  async function inspect(trigger:HTMLElement) {
    if(busy.current) return;
    let rows:CostPreviewRow[];
    try { rows=review && preview ? preview.rows : parseCostCsv(csv); }
    catch(problem) {
      clearPreview();
      setError(problem instanceof Error ? problem.message : 'CSV konnte nicht gelesen werden.');
      input.current?.focus();
      return;
    }
    if(review) setError('');
    else clearPreview();
    busy.current=true;
    setPending('checking');
    try {
      const current=await loadCostImportPreview(rows);
      focusPreview.current=trigger.contains(document.activeElement);
      setPreview(current);
      if(review && preview) {
        setReview(recheckedCostImportReview(preview,current,review));
        void run(async()=>{},undefined,{kind:'read'});
      }
    } catch {
      setError('Belege und Projekte konnten für die Vorschau nicht geladen werden. Prüfe die CSV erneut.');
      if(trigger.contains(document.activeElement)) input.current?.focus();
    } finally {
      busy.current=false;
      setPending(undefined);
    }
  }

  async function confirmImport(trigger:HTMLButtonElement) {
    if(busy.current || !preview || !validCount || overLimit || review?.needsCheck) return;
    busy.current=true;
    setPending('importing');
    setError('');
    try {
      const entries=checkedCostEntries(preview);
      if(await run(()=>api('costs/import/checked','POST',{entries}),'Kosten übernommen.',{reportInlineError:true})){
        setCsv('');
        clearPreview();
        if(document.activeElement===trigger) input.current?.focus();
      }
    } catch(problem) {
      const conflict=costImportConflictResponse.safeParse(problem instanceof ApiError && problem.status===409?problem.data:undefined);
      if(conflict.success) {
        focusPreview.current=document.activeElement===trigger;
        setReview(initialCostImportReview(preview,conflict.data));
        void run(async()=>{},undefined,{kind:'read'});
      } else {
        setError(problem instanceof Error?problem.message:'Kosten konnten nicht übernommen werden.');
        if(document.activeElement===trigger) input.current?.focus();
      }
    } finally {
      busy.current=false;
      setPending(undefined);
    }
  }

  return {csv,setCsv,preview,review,error,pending,input,heading,reviewHeading,validCount,overLimit,clearPreview,inspect,confirmImport};
}

export function CostImport({run}:{run:Run}) {
  const {csv,setCsv,preview,review,error,pending,input,heading,reviewHeading,validCount,overLimit,
    clearPreview,inspect,confirmImport}=useCostImport(run);
  function submitPreview(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void inspect(event.currentTarget);
  }
  const actions=<div className="actions">
    <button type="button" disabled={Boolean(pending)} onClick={()=>{clearPreview();input.current?.focus();}}>Abbrechen</button>
    {review?.needsCheck ? <button type="button" className="primary" aria-disabled={Boolean(pending)}
      onClick={event=>void inspect(event.currentTarget)}>{pending==='checking'?'CSV wird geprüft …':'CSV erneut prüfen'}</button> :
      <button type="button" className="primary" disabled={!validCount || overLimit} aria-disabled={Boolean(pending)}
        onClick={event=>void confirmImport(event.currentTarget)}>
        {pending==='importing'?'Wird übernommen …':validCount===1?'1 gültige Zeile übernehmen':validCount+' gültige Zeilen übernehmen'}
      </button>}
  </div>;

  return <div className={preview?'cost-import-wide':undefined}>
    <Expand title="Kosten aus CSV übernehmen">
      <form className="form-grid" onSubmit={submitPreview}>
        <Field label="CSV-Inhalt" className="wide" hint="Spalten: reference, name, amount und optional cost_center." error={error}>
          {props=><textarea {...props} ref={input} value={csv} required readOnly={Boolean(pending)} onChange={event=>{
            setCsv(event.target.value);
            clearPreview();
          }}/>}
        </Field>
        <div className="form-action"><button type="submit" aria-disabled={Boolean(pending)}>
          {pending==='checking'?'CSV wird geprüft …':'CSV prüfen'}
        </button></div>
      </form>
      {preview&&<section className="import-preview" aria-label="Importvorschau">
        <h3 ref={heading} tabIndex={-1}>Importvorschau</h3>
        <p role="status">{validCount} gültige und {preview.rows.length-validCount} fehlerhafte Zeilen</p>
        {overLimit&&<p className="inline-error" role="alert">Höchstens {costBatchLimit} gültige Zeilen pro Import übernehmen. Teile die CSV auf und prüfe sie erneut.</p>}
        {validCount>0&&<p className="subtle">Desk prüft die Belegdaten beim Übernehmen erneut und berücksichtigt die aktuelle Projektzuordnung.</p>}
        {review&&<CostImportReviewNotice review={review} titleRef={reviewHeading}/>}
        {review&&actions}
        <PreviewTable preview={preview} overLimit={overLimit}/>
        {!review&&actions}
      </section>}
    </Expand>
  </div>;
}

function PreviewTable({preview,overLimit}:{preview:CostImportPreview;overLimit:boolean}) {
  const projectById=new Map(preview.projects.map(project=>[project.id,project]));
  const projectByCenter=new Map(preview.projects.filter(project=>project.cost_center).map(project=>[project.cost_center,project]));
  return <Table numeric={[3]} headers={['Zeile','Beleg','Bezeichnung','Netto','Status','Voraussichtliches Projekt']} rows={preview.rows.map(row=>{
    const existing=preview.costs.get(row.reference);
    const center=row.entry?.cost_center;
    const matchedProject=center?projectByCenter.get(center):undefined;
    const assignmentBlocked=existing?.auto_assignment_blocked===true;
    const project=existing?.project_id?projectById.get(existing.project_id):assignmentBlocked?undefined:matchedProject;
    const centerHint=!center?'Kostenstelle fehlt.':!matchedProject?'Kostenstelle „'+center+'“ unbekannt.':undefined;
    return {key:String(row.line),cells:[
      row.line,row.reference||'–',row.name||'–',row.entry?euros(row.entry.cents):'–',
      row.entry?(overLimit?'Prüfung ausstehend':existing?'Aktualisierung':'Neu'):<><strong>Fehlerhaft</strong>{row.problems.map(problem=><small key={problem}>{problem}</small>)}</>,
      row.entry&&!overLimit?<>{project?.name ?? 'Ohne Zuordnung'}
        {assignmentBlocked&&<small>Zuordnung bewusst aufgehoben.</small>}
        {centerHint&&<small>{centerHint}</small>}
      </>:'–',
    ]};
  })}/>;
}
