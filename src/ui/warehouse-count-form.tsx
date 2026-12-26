import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { physicalStockLimit } from '../physical-stock';
import { stockCountAmount, stockCountReason, type StockCountState } from '../server/stock-count-contracts';
import { isNoteText, normalizeNotes, notesLimit } from '../text-notes';
import { name } from './client';
import { Field } from './field';
import { CountPairFields, countDifference, countPath, countQuantity, emptyCountPair,
  type CountPair, type CountPairFieldsProps } from './warehouse-count-fields';
import { useCountRead } from './warehouse-count-read';
import { useCountWrite, type CountDialogSave, type CountDraft } from './warehouse-count-write';
import { ConfirmationFrame, type Run } from './widgets';


const emptyDraft={...emptyCountPair,counted:'',reason:''};
type CountInputs=typeof emptyDraft;
type CountErrors=Partial<Record<keyof CountInputs,string>>;

export function CountForm({articles,locations,run,accountId,save}:CountPairFieldsProps & {
  run:Run;accountId:string;save:CountDialogSave;
}) {
  const [draft,setDraft]=useState<CountInputs>(emptyDraft);
  const [revision,setRevision]=useState(0);
  const [reviewed,setReviewed]=useState<StockCountState>();
  const [conflict,setConflict]=useState<StockCountState>();
  const [preview,setPreview]=useState<CountDraft>();
  const [errors,setErrors]=useState<CountErrors>({});
  const [message,setMessage]=useState('');
  const form=useRef<HTMLFormElement>(null);
  const openPreview=useRef<HTMLButtonElement>(null);
  const accept=useRef<HTMLButtonElement>(null);
  const retry=useRef<HTMLButtonElement>(null);
  const {attempt,busy,send}=useCountWrite(accountId,run,save,(result,original)=>{
    if(result.kind==='saved') return;
    if(result.kind==='pending') {
      setMessage(result.message);
      return;
    }
    setDraft({item:original.item,location:original.location,counted:String(original.counted),reason:original.reason});
    setReviewed(original.record);
    setConflict(result.kind==='conflict'?result.record:undefined);
    setMessage(result.kind==='rejected'?result.message:'');
  });
  const path=countPath(draft);
  const loaded=useCountRead<StockCountState>(attempt?'':path,revision);
  const record=reviewed??loaded?.data;

  useEffect(()=>{
    if(busy) return;
    if(conflict) accept.current?.focus();
    else if(attempt && message) retry.current?.focus();
  },[attempt,busy,conflict,message]);

  function select(pair:CountPair) {
    setDraft({...emptyDraft,...pair});
    setRevision(current=>current+1);
    setReviewed(undefined);
    setConflict(undefined);
    setMessage('');
    setErrors({});
  }

  function previewCount(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(attempt || busy || conflict) return;
    const problems=checkCount(draft,articles,locations);
    setErrors(problems);
    const first=Object.keys(problems)[0];
    if(first) {
      focusField(first);
    } else if(record) {
      setMessage('');
      setPreview({...draft,record,counted:Number(draft.counted),reason:normalizeNotes(draft.reason)});
    }
  }

  function focusField(field:string) {
    const control=form.current?.elements.namedItem(field);
    if(control instanceof HTMLElement) control.focus();
  }

  if(attempt) return <PendingCount draft={attempt} articles={articles} locations={locations}
    message={message} busy={busy} retry={retry} onRetry={()=>send(attempt)}/>;

  return <>
    <form ref={form} className="form-grid" onSubmit={previewCount} noValidate>
      <CountPairFields articles={articles} locations={locations} pair={draft} required onChange={select} errors={errors}/>
      {record && <p role="status">Physischer Buchbestand: <strong>{countQuantity(record.physical)}</strong></p>}
      {path && !record && <CountLoading failed={loaded?.failed}
        retry={()=>setRevision(current=>current+1)}/>}
      <CountInputs draft={draft} disabled={!record} errors={errors} onChange={(field,value)=>{
        setDraft(current=>({...current,[field]:value}));
        setErrors(current=>({...current,[field]:undefined}));
      }}/>
      {conflict && <div>
        <p className="inline-error" role="alert">Für diesen Artikel und Lagerort wurde inzwischen eine Bewegung oder Zählung erfasst. Aktueller physischer Buchbestand: {countQuantity(conflict.physical)}.</p>
        <button type="button" ref={accept} onClick={()=>{
          setReviewed(conflict);
          setConflict(undefined);
          focusField('counted');
        }}>Aktuellen Buchstand übernehmen</button>
      </div>}
      {message && <p className="inline-error" role="alert">{message}</p>}
      <div className="form-action"><button ref={openPreview} className="primary" disabled={Boolean(conflict || (path && !record))}>
        Abweichung prüfen
      </button></div>
    </form>
    {preview && <CountPreview draft={preview} articles={articles} locations={locations} onClose={confirmed=>{
      setPreview(undefined);
      if(confirmed) send(preview);
      else openPreview.current?.focus();
    }}/>}
  </>;
}

function CountInputs({draft,disabled,errors,onChange}:{draft:CountInputs;disabled:boolean;errors:CountErrors;
  onChange:(field:'counted'|'reason',value:string)=>void;
}) {
  return <>
    <Field label="Gezählte Menge" hint="Ganze Einheiten von 0 bis 2.147.483.647." error={errors.counted}>{props=><input {...props}
      name="counted" type="number" inputMode="numeric" min={0} max={physicalStockLimit} step={1} required disabled={disabled}
      value={draft.counted} onChange={event=>onChange('counted',event.currentTarget.value)}/>}</Field>
    <Field label="Begründung" error={errors.reason}>{props=><textarea {...props} name="reason" required
      maxLength={notesLimit} disabled={disabled} value={draft.reason} onChange={event=>onChange('reason',event.currentTarget.value)}/>}</Field>
  </>;
}

function checkCount(draft:CountInputs,articles:CountPairFieldsProps['articles'],locations:CountPairFieldsProps['locations']) {
  const errors:CountErrors={};
  if(!articles.some(article=>article.value===draft.item)) errors.item='Wähle einen Artikel ohne Inventarnummer.';
  if(!locations.some(location=>location.id===draft.location)) errors.location='Wähle einen Lagerort.';
  if(errors.item || errors.location) return errors;
  if(!draft.counted || !stockCountAmount.safeParse(Number(draft.counted)).success) {
    errors.counted='Gib eine ganze Zahl von 0 bis 2.147.483.647 ein.';
  }
  const reason=normalizeNotes(draft.reason);
  if(!reason) errors.reason='Gib eine Begründung ein.';
  else if(!isNoteText(reason)) errors.reason='Die Begründung enthält ein ungültiges Zeichen.';
  else if(!stockCountReason.safeParse(reason).success) errors.reason='Gib höchstens 5.000 Zeichen ein.';
  return errors;
}

function CountLoading({failed,retry}:{failed?:boolean;retry:()=>void}) {
  return failed ? <div>
    <p className="inline-error" role="alert">Der Buchbestand konnte nicht geladen werden.</p>
    <button type="button" onClick={retry}>Erneut laden</button>
  </div> : <p className="subtle" role="status">Buchbestand wird geladen …</p>;
}

function countContext(draft:CountDraft,articles:CountPairFieldsProps['articles'],locations:CountPairFieldsProps['locations']) {
  const article=articles.find(option=>option.value===draft.item);
  const itemLabel=article ? [article.label,article.detail].filter(Boolean).join(' · ') : draft.item;
  return `Artikel: ${itemLabel}. Lagerort: ${name(locations,draft.location)}.`;
}

function countValues(draft:CountDraft) {
  return `Physischer Buchbestand: ${countQuantity(draft.record.physical)}. Gezählte Menge: ${countQuantity(draft.counted)}. Abweichung: ${countDifference(draft.record.physical,draft.counted)}.`;
}

function PendingCount({draft,articles,locations,message,busy,retry,onRetry}:{draft:CountDraft;message:string;busy:boolean;
  retry:RefObject<HTMLButtonElement|null>;onRetry:()=>void;
} & CountPairFieldsProps) {
  return <div className="form-grid">
    <div>
      <p>{countContext(draft,articles,locations)}</p>
      <p>{countValues(draft)}</p>
      <p className="delivery-reference">Begründung: {draft.reason}</p>
    </div>
    {message && <p className="inline-error" role="alert">{message}</p>}
    <p role="status">{busy?'Zählung wird gespeichert …':
      'Die Zählung kann bereits gespeichert sein. Sende denselben Vorgang erneut, um die Bestätigung zu prüfen.'}</p>
    <div className="form-action"><button type="button" className="primary" ref={retry} disabled={busy}
      onClick={onRetry}>Zählung erneut senden</button></div>
  </div>;
}

function CountPreview({draft,articles,locations,onClose}:{draft:CountDraft;onClose:(confirmed:boolean)=>void} & CountPairFieldsProps) {
  const dialog=useRef<HTMLDialogElement>(null);
  const cancel=useRef<HTMLButtonElement>(null);
  function close(confirmed:boolean) {
    dialog.current?.close();
    onClose(confirmed);
  }
  return createPortal(<ConfirmationFrame dialogRef={dialog} cancelRef={cancel}
    title="Zählung bestätigen" description={countContext(draft,articles,locations)}
    detail={`${countValues(draft)} Begründung: ${draft.reason}`}
    cancelLabel="Zurück zur Eingabe" actionLabel="Zählung speichern" cancel={()=>close(false)} confirm={()=>close(true)}/>,
    document.body);
}
