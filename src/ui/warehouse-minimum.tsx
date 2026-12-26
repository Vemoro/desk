import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { stockMinimumConflictResponse, stockMinimumQuantity, type StockMinimumState } from '../server/stock-minimum-contracts';
import { api, ApiError, type Row } from './client';
import { Field } from './field';
import { articleChoices, ObjectChoice, type ObjectOption } from './object-choice';
import { FormDialog, options, Pill, type Run } from './widgets';

const maximumMinimum=1_000_000;
const minimumDialogTitle='Mindestbestand bearbeiten';

type DialogSave=(action:()=>Promise<boolean>)=>Promise<boolean>;
type MinimumProblem={field:'item'|'location'|'minimum'|'form';message:string}|{field:'conflict';current:StockMinimumState};
type MinimumRead={path:string;attempt:number;record?:StockMinimumState;error?:string};

export function PhysicalStock({row}:{row:Row}) {
  return <>{row.physical}{row.minimum!=null && <>
    <small>Mindestbestand: {row.minimum}</small>
    {row.below_minimum && <Pill label="Unter Mindestbestand"/>}
  </>}</>;
}

export function WarehouseMinimum({items,locations,run,accountId}:{items:Row[];locations:Row[];run:Run;accountId:string}) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  const articles=articleChoices(items.filter(item=>item.inventory_number==null));
  if((!articles.length || !locations.length) && !trigger) return null;

  return <>
    <button type="button" onClick={event=>setTrigger(event.currentTarget)}>{minimumDialogTitle}</button>
    {trigger && <FormDialog title={minimumDialogTitle} trigger={trigger} dismiss={()=>setTrigger(undefined)}>
      {save=><MinimumForm articles={articles} locations={locations} run={run} accountId={accountId} save={save}/>}
    </FormDialog>}
  </>;
}

function useMinimumRecord(path:string) {
  const [loaded,setLoaded]=useState<MinimumRead>();
  const [draft,setValue]=useState<string>();
  const [attempt,setAttempt]=useState(0);
  const current=loaded?.path===path && loaded.attempt===attempt ? loaded : undefined;
  const value=draft??current?.record?.minimum?.toString()??'';

  useEffect(()=>{
    if(!path) return;
    let active=true;
    api<StockMinimumState>(path).then(record=>{
      if(active) setLoaded({path,attempt,record});
    }).catch(()=>{
      if(active) setLoaded({path,attempt,error:'Der Mindestbestand konnte nicht geladen werden.'});
    });
    return ()=>{active=false;};
  },[path,attempt]);

  function reset() {
    setValue(undefined);
    setAttempt(current=>current+1);
  }

  function acceptRecord(record:StockMinimumState) {
    setValue(value);
    setLoaded({path,attempt,record});
  }

  return {record:current?.record,loadError:current?.error,value,setValue,reset,acceptRecord};
}

function MinimumForm({articles,locations,run,accountId,save}:{articles:ObjectOption[];locations:Row[];run:Run;accountId:string;save:DialogSave}) {
  const [item,setItem]=useState('');
  const [location,setLocation]=useState('');
  const [saving,setSaving]=useState(false);
  const [problem,setProblem]=useState<MinimumProblem>();
  const form=useRef<HTMLFormElement>(null);
  const accept=useRef<HTMLButtonElement>(null);
  const path=item && location ? `stock/minimums/${encodeURIComponent(item)}/${encodeURIComponent(location)}` : '';
  const {record,acceptRecord,value,setValue,loadError,reset}=useMinimumRecord(path);
  const conflict=problem?.field==='conflict' ? problem.current : undefined;
  const errorFor=(field:'item'|'location'|'minimum')=>problem?.field===field?problem.message:undefined;

  useEffect(()=>{
    if(saving || !problem) return;
    if(problem.field==='conflict') accept.current?.focus();
    else if(problem.field!=='form') form.current?.querySelector<HTMLElement>(`[name=${problem.field}]`)?.focus();
  },[problem,saving]);

  function choose(setSelection:(value:string)=>void,value:string) {
    setSelection(value);
    reset();
    setProblem(undefined);
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(saving || conflict) return;
    if(!articles.some(article=>article.value===item)) {
      setProblem({field:'item',message:'Wähle einen vorhandenen Artikel ohne Inventarnummer.'});
      return;
    }
    if(!locations.some(row=>row.id===location)) {
      setProblem({field:'location',message:'Wähle einen vorhandenen Lagerort.'});
      return;
    }
    if(!record) return;
    const minimum=stockMinimumQuantity.safeParse(Number(value));
    if(!minimum.success) {
      setProblem({field:'minimum',message:'Gib eine ganze Zahl von 1 bis 1.000.000 ein.'});
      return;
    }
    await write(minimum.data);
  }

  async function write(minimum:number|null) {
    if(saving || conflict || !record) return;
    await save(async()=>{
      setSaving(true);
      setProblem(undefined);
      try {
        return await run(()=>api(path,'PATCH',{minimum,expected_revision:record.revision},undefined,accountId),
          minimum===null?'Mindestbestand entfernt.':'Mindestbestand gespeichert.',{reportInlineError:true});
      } catch(error) {
        setProblem(minimumProblem(error));
        return false;
      } finally {
        setSaving(false);
      }
    });
  }

  return <form ref={form} className="form-grid" onSubmit={submit} noValidate>
    <ObjectChoice label="Artikel" name="item" choices={articles} value={item} required disabled={saving}
      error={errorFor('item')} onChoose={next=>choose(setItem,next)}/>
    <Field label="Lagerort" error={errorFor('location')}>{props=><select {...props} name="location" required
      disabled={saving} value={location} onChange={event=>choose(setLocation,event.currentTarget.value)}>
      <option value="">Lagerort auswählen</option>
      {options(locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
    </select>}</Field>
    <Field label="Mindestbestand in Einheiten" hint="Ganze Einheiten von 1 bis 1.000.000. Maßgeblich ist der physische Bestand am Lagerort."
      error={errorFor('minimum')}>{props=><input {...props} name="minimum" type="number" inputMode="numeric" required
      min={1} max={maximumMinimum} step={1} disabled={saving || !record} value={value}
      onChange={event=>{setValue(event.currentTarget.value);if(!conflict) setProblem(undefined);}}/>}</Field>
    {path && !record && (loadError ? <div>
      <p className="inline-error" role="alert">{loadError}</p>
      <button type="button" onClick={reset}>Erneut laden</button>
    </div> : <p className="subtle" role="status">Mindestbestand wird geladen …</p>)}
    {conflict && <MinimumConflict current={conflict} accept={accept} onAccept={()=>{
      acceptRecord(conflict);
      setProblem(undefined);
      form.current?.querySelector<HTMLElement>('[name=minimum]')?.focus();
    }}/>}
    {problem?.field==='form' && <p className="inline-error" role="alert">{problem.message}</p>}
    <div className="actions form-action">
      {record?.minimum!=null && <button type="button" disabled={saving || Boolean(conflict)}
        onClick={()=>void write(null)}>Mindestbestand entfernen</button>}
      <button type="submit" className="primary" disabled={saving || Boolean(conflict || (path && !record))}>
        {saving?'Wird gespeichert …':'Mindestbestand speichern'}
      </button>
    </div>
  </form>;
}

function MinimumConflict({current,accept,onAccept}:{current:StockMinimumState;accept:RefObject<HTMLButtonElement|null>;onAccept:()=>void}) {
  return <div>
    <p className="inline-error" role="alert">Der Mindestbestand wurde inzwischen geändert. Aktueller Stand: {current.minimum??'kein Mindestbestand'}.</p>
    <button type="button" ref={accept} onClick={onAccept}>Aktuellen Stand übernehmen</button>
  </div>;
}

function minimumProblem(error:unknown):MinimumProblem {
  if(error instanceof ApiError && error.status===409 && error.code==='stock_minimum_conflict') {
    const conflict=stockMinimumConflictResponse.safeParse(error.data);
    if(conflict.success) return {field:'conflict',current:conflict.data.current};
  }
  return {field:'form',message:error instanceof Error?error.message:'Der Mindestbestand konnte nicht geändert werden.'};
}
