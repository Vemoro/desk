import { useEffect, useEffectEvent, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode, type Ref, type RefObject } from 'react';
import { ApiError } from './client';
import { Field, fieldError, invalidFormFields } from './field';
import { ObjectChoice, type ObjectOption } from './object-choice';

type FormFieldDefinition = {
  name:string; label:string; type?:string; placeholder?:string; value?:string|number;
  required?:boolean; choices?:{value:string;label:string}[]; min?:number; max?:number; autoComplete?:string; onChange?:(value:string)=>void; describedBy?:string;
  minLength?:number; maxLength?:number; hint?:string; validate?:(value:string)=>string|undefined;
  searchChoices?:ObjectOption[]; emptyChoiceLabel?:string;
};

type Fields = Record<string,string>;
type Attempt = {key:string; values:Fields; prepared?:Fields};
type ClearedAttempt = {storageKey:string; key:string; confirmed?:Fields};
type FormControl = HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
const attemptCleared='desk-write-attempt-cleared';
const activeWrites=new Map<string,Promise<string>>();

function isFields(value:unknown): value is Fields {
  return Boolean(value && typeof value==='object' && !Array.isArray(value) &&
    Object.values(value).every(field=>typeof field==='string'));
}

function storedAttempt(storageKey:string): Attempt | undefined {
  try {
    const value=JSON.parse(sessionStorage.getItem(storageKey) ?? 'null');
    if(typeof value?.key==='string' && isFields(value.values) &&
      (value.prepared===undefined || isFields(value.prepared))) return value;
  } catch {}
}

export function hasPendingWrite(scope:string) {
  return Boolean(storedAttempt(`desk-pending-write:${scope}`));
}

function FormField({field,disabled,error,recheck,choiceValue,setChoice}:{
  field:FormFieldDefinition; disabled:boolean; error?:string;
  recheck:(control:FormControl,selected?:string)=>void;choiceValue?:string;setChoice:(value:string)=>void;
}) {
  const inputRef=useRef<HTMLInputElement>(null);
  const recheckBounds=useEffectEvent(()=>{
    if(inputRef.current) recheck(inputRef.current);
  });
  useEffect(()=>{
    if(field.type==='number') recheckBounds();
  },[field.type,field.min,field.max]);

  if(field.searchChoices) return <ObjectChoice label={field.label} name={field.name} value={choiceValue??''}
    required={field.required} disabled={disabled} choices={field.searchChoices} error={error} hint={field.hint}
    emptyLabel={field.emptyChoiceLabel} describedBy={field.describedBy} onChoose={(value,input)=>{setChoice(value);recheck(input,value);}}/>;
  return <Field label={field.label} describedBy={field.describedBy} hint={field.hint} error={error} className={field.type==='textarea'?'wide':undefined}>
    {labels=>{
      const common={...labels,name:field.name,disabled,required:field.required};
      const value=field.onChange ? {value:field.value??''} : {defaultValue:field.value};
      const onChange=(event:ChangeEvent<FormControl>)=>{
        field.onChange?.(event.currentTarget.value);
        recheck(event.currentTarget);
      };
      if(field.choices) return <select {...common} {...value} onChange={onChange}>
        <option value="">Auswählen</option>
        {field.choices.map(choice=><option value={choice.value} key={choice.value}>{choice.label}</option>)}
      </select>;
      if(field.type==='textarea') return <textarea {...common} {...value}
        minLength={field.minLength} maxLength={field.maxLength} placeholder={field.placeholder} onChange={onChange}/>;
      return <input {...common} {...value} ref={inputRef} type={field.type ?? 'text'} placeholder={field.placeholder}
        min={field.min} max={field.max} minLength={field.minLength} maxLength={field.maxLength}
        autoComplete={field.autoComplete} onChange={onChange}/>;
    }}
  </Field>;
}

function useFormAttempt(storageKey:string|undefined,fields:FormFieldDefinition[],saveChoice:(name:string,value:string)=>void,
  onObservedSave?: (values:Fields)=>void) {
  const [pending,setPending]=useState(false);
  const formRef=useRef<HTMLFormElement>(null);
  const attempt=useRef<Attempt|undefined>(undefined);
  const observedSave=useEffectEvent((values:Fields)=>onObservedSave?.(values));

  const restoreFields=useEffectEvent((values:Fields)=>{
    for(const [name,value] of Object.entries(values)){
      const definition=fields.find((field)=>field.name===name);
      if(definition?.searchChoices) {
        saveChoice(name,value);
        continue;
      }
      const onChange=definition?.onChange;
      if(onChange){
        onChange(value);
        continue;
      }
      const field=formRef.current?.elements.namedItem(name);
      if(field instanceof HTMLInputElement || field instanceof HTMLSelectElement || field instanceof HTMLTextAreaElement){
        field.value=value;
      }
    }
  });

  useEffect(()=>{
    attempt.current=storageKey ? storedAttempt(storageKey) : undefined;
    setPending(Boolean(attempt.current));
    if(attempt.current) restoreFields(attempt.current.values);
    if(!storageKey) return;
    function reflectClearedAttempt(event:Event){
      const cleared=(event as CustomEvent<ClearedAttempt>).detail;
      if(cleared.storageKey!==storageKey || cleared.key!==attempt.current?.key) return;
      attempt.current=undefined;
      setPending(false);
      if(cleared.confirmed) observedSave(cleared.confirmed);
    }
    window.addEventListener(attemptCleared,reflectClearedAttempt);
    return ()=>window.removeEventListener(attemptCleared,reflectClearedAttempt);
  },[storageKey]);

  function clearAttempt(key:string,confirmed?:Fields){
    // Leave the notification for other mounted forms observing this attempt.
    if(attempt.current?.key===key) {
      attempt.current=undefined;
      setPending(false);
    }
    if(storageKey && storedAttempt(storageKey)?.key===key){
      try {
        sessionStorage.removeItem(storageKey);
        window.dispatchEvent(new CustomEvent<ClearedAttempt>(attemptCleared,{detail:{storageKey,key,confirmed}}));
      } catch {}
    }
  }


  const pendingValues=pending ? (attempt.current?.prepared ?? attempt.current?.values) : undefined;
  return {pending,pendingValues,setPending,formRef,attempt,clearAttempt};
}

export function formValues(form:HTMLFormElement) {
  const values=Object.fromEntries(Array.from(new FormData(form),([key,value])=>[key,String(value)]));
  for(const input of form.querySelectorAll<HTMLInputElement>('input[data-choice-value]')) {
    if(input.name && Object.hasOwn(values,input.name)) values[input.name]=input.dataset.choiceValue??'';
  }
  return values;
}

function validateFormControl(control:FormControl,definition:FormFieldDefinition|undefined,selected?:string) {
  if(!definition?.searchChoices) return fieldError(control) ?? definition?.validate?.(control.value);
  if(control.disabled) return undefined;
  const value=selected??control.dataset.choiceValue??'';
  if(definition.required && !value) return 'Wähle einen Eintrag.';
  return definition.validate?.(value);
}

function useFormErrorReveal(enabled:boolean,error:string,busy:boolean) {
  const errorRef=useRef<HTMLParagraphElement>(null);
  const actionRef=useRef<HTMLDivElement>(null);
  const retryRef=useRef<HTMLButtonElement>(null);
  const focusedSubmit=useRef<HTMLButtonElement|null>(null);
  useEffect(()=>{
    if(!enabled || !error || busy) return;
    const alert=errorRef.current;
    const focused=document.activeElement;
    if(focused && focused!==document.body && !alert?.closest('form')?.contains(focused)) return;
    if(retryRef.current) {
      retryRef.current.focus();
      return;
    }
    actionRef.current?.scrollIntoView({block:'nearest'});
    alert?.scrollIntoView({block:'nearest'});
    if(focused===document.body) focusedSubmit.current?.focus({preventScroll:true});
  },[busy,enabled,error]);

  function rememberSubmitFocus() {
    if(!enabled) return;
    const focused=document.activeElement;
    focusedSubmit.current=focused instanceof HTMLButtonElement && actionRef.current?.contains(focused) ? focused : null;
  }
  return {errorRef,actionRef,retryRef,rememberSubmitFocus};
}

function useObservedFormWrite(storageKey:string|undefined,submitting:RefObject<boolean>,
  setBusy:(busy:boolean)=>void,setError:(error:string)=>void) {
  useEffect(()=>{
    const active=storageKey ? activeWrites.get(storageKey) : undefined;
    if(!active) return;
    let observing=true;
    submitting.current=true;
    setBusy(true);
    void active.then(problem=>{
      if(!observing) return;
      submitting.current=false;
      setBusy(false);
      setError(problem);
    });
    return ()=>{observing=false;};
  },[storageKey,submitting,setBusy,setError]);
}

function PendingWriteActions({busy,note,retryRef,retry,discard}:{
  busy:boolean;note?:string;retryRef:Ref<HTMLButtonElement>;retry:()=>void;discard:()=>void;
}) {
  return <div className="wide">
    <p role="status">{busy?'Der Vorgang läuft bereits.':<>Der letzte Vorgang kann bereits gespeichert sein. Sende dieselben Angaben erneut, um ihn zu prüfen.{note && <> {note}</>}</>}</p>
    <div className="actions">
      <button type="button" ref={retryRef} disabled={busy} onClick={retry}>Letzten Vorgang erneut senden</button>
      <button type="button" disabled={busy} onClick={discard}>Neuen Vorgang beginnen</button>
    </div>
  </div>;
}

function useConfirmedFormWrite(confirmed:Fields|undefined,locked:boolean,notify:((values:Fields)=>void)|undefined,clear:()=>void) {
  const report=useEffectEvent((values:Fields)=>{
    notify?.(values);
    clear();
  });
  useEffect(()=>{
    if(confirmed && !locked) report(confirmed);
  },[confirmed,locked]);
}

export function Form({fields,caption,submit,children,className='form-grid',retryScope,prepare,retryNote,busyCaption='Wird gespeichert …',disabled=false,submitButtonRef,submitBlockedBy,revealError=false,deferSubmit,onConfirmed,rejectionStatuses=[400,409],definitiveRetryCodes=[]}:{
  fields:FormFieldDefinition[]; caption:string; submit:(values:Fields,requestKey?:string)=>Promise<unknown>;
  children?:ReactNode|((state:{locked:boolean;pendingValues?:Fields})=>ReactNode); className?:string; retryScope?:string; prepare?:(values:Fields)=>Fields; retryNote?:string; busyCaption?:string; disabled?:boolean; submitBlockedBy?:string;
  submitButtonRef?:Ref<HTMLButtonElement>; revealError?:boolean;
  deferSubmit?:(values:Fields,send:()=>Promise<void>)=>boolean; onConfirmed?:(values:Fields)=>void; rejectionStatuses?:readonly number[];
  definitiveRetryCodes?:readonly string[];
}) {
  const [busy,setBusy]=useState(false);
  const [confirmed,setConfirmed]=useState<Fields>();
  const [error,setError]=useState('');
  const errorId=useId();
  const [fieldErrors,setFieldErrors]=useState<Record<string,string>>({});
  const [choices,setChoices]=useState<Fields>({});
  const submitting=useRef(false);
  const storageKey=retryScope && `desk-pending-write:${retryScope}`;
  const {errorRef,actionRef,retryRef,rememberSubmitFocus}=useFormErrorReveal(revealError,error,busy);

  function saveChoice(name:string,value:string) {
    setChoices(current=>({...current,[name]:value}));
  }
  const {pending,pendingValues,setPending,formRef,attempt,clearAttempt}=useFormAttempt(storageKey,fields,saveChoice,onConfirmed?setConfirmed:undefined);
  useObservedFormWrite(storageKey,submitting,setBusy,setError);
  const fieldsLocked=disabled || Boolean(storageKey && (busy || pending));

  useConfirmedFormWrite(confirmed,busy||fieldsLocked,onConfirmed,()=>setConfirmed(undefined));
  function validateField(control:FormControl,selected?:string) {
    return validateFormControl(control,fields.find(field=>field.name===control.name),selected);
  }

  async function onSubmit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(disabled || submitBlockedBy || submitting.current) return;
    const {errors,first}=invalidFormFields(event.currentTarget,validateField);
    setFieldErrors(errors);
    if(first) {
      setError('');
      first.focus();
      return;
    }
    const values=formValues(event.currentTarget);
    if(attempt.current && JSON.stringify(attempt.current.values)!==JSON.stringify(values)) {
      setError('Sende die bisherigen Angaben erneut oder beginne einen neuen Vorgang.');
      return;
    }
    if(!deferSubmit?.(values,()=>send(values))) await send(values);
  }

  async function send(values:Fields) {
    if(submitting.current || (storageKey && activeWrites.has(storageKey))) return;
    rememberSubmitFocus();
    setError('');
    submitting.current=true;
    setBusy(true);
    const active=write(values);
    if(storageKey) activeWrites.set(storageKey,active);
    const problem=await active;
    if(storageKey && activeWrites.get(storageKey)===active) activeWrites.delete(storageKey);
    submitting.current=false;
    setBusy(false);
    setError(problem);
  }

  async function write(values:Fields) {
    const retrying=Boolean(attempt.current);
    let key:string|undefined;
    try {
      if(storageKey && !attempt.current) {
        attempt.current={key:crypto.randomUUID(),values,prepared:prepare?.(values)};
        try { sessionStorage.setItem(storageKey,JSON.stringify(attempt.current)); } catch {}
      }
      key=attempt.current?.key;
      const result=await submit(attempt.current?.prepared ?? values,key);
      if(result===true) {
        if(key) clearAttempt(key,values);
        if(onConfirmed) setConfirmed(values);
      } else if(key) setPending(true);
      return '';
    }
    catch(error) {
      if(key && error instanceof ApiError && (retrying ? definitiveRetryCodes.includes(error.code ?? '') : rejectionStatuses.includes(error.status))) clearAttempt(key);
      else if(key) setPending(true);
      return error instanceof Error ? error.message : 'Die Eingabe konnte nicht gespeichert werden.';
    }
  }
  function recheck(control:FormControl,selected?:string) {
    if(!Object.hasOwn(fieldErrors,control.name)) return;
    const error=validateField(control,selected);
    setFieldErrors(current=>{
      const next={...current};
      if(error) next[control.name]=error;
      else delete next[control.name];
      return next;
    });
  }
  return <form ref={formRef} className={className} onSubmit={onSubmit} noValidate>
    {fields.map(field=><FormField key={field.name} field={field} disabled={fieldsLocked} error={fieldErrors[field.name]}
      recheck={recheck} choiceValue={choices[field.name]??String(field.value??'')} setChoice={value=>saveChoice(field.name,value)}/>)}
    {typeof children==='function' ? children({locked:fieldsLocked,pendingValues}) : children}
    {error && <p ref={errorRef} id={errorId} role="alert" className="inline-error wide">{error}</p>}
    {pending && <PendingWriteActions busy={busy} note={retryNote} retryRef={retryRef}
      retry={()=>{if(attempt.current) void send(attempt.current.values);}}
      discard={()=>{if(attempt.current) clearAttempt(attempt.current.key);setError('');}}/>}
    <div ref={actionRef} className="form-action"><button ref={submitButtonRef} className="primary" disabled={busy || fieldsLocked || Boolean(submitBlockedBy)} aria-describedby={[error?errorId:undefined,submitBlockedBy].filter(Boolean).join(' ') || undefined}>{busy?busyCaption:caption}</button></div>
  </form>;
}
