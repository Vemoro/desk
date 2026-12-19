import { useId, useLayoutEffect, useRef, useState, type Ref, type RefObject } from 'react';
import { contactFieldConflictResponse, contactFieldNames, type ContactFieldValues } from '../server/contracts';
import { api, ApiError, type Row } from './client';
import { contactFields } from './contact-creation';
import { useContactDraftNavigation, type RequestContactSwitch } from './contact-draft-navigation';
import { formValues } from './form';
import { Form, type Run } from './widgets';

type Snapshot={contact:Row;version:number};
type Baseline={raw:ContactFieldValues;visible:FormData;formatCorrections:Set<keyof ContactFieldValues>};

function contactPatch(values:Record<string,string>,baseline:Baseline) {
  const fields:ContactFieldValues={};
  const expected_fields:ContactFieldValues={};
  for(const name of contactFieldNames) {
    if(values[name]===baseline.visible.get(name) && !baseline.formatCorrections.has(name)) continue;
    fields[name]=values[name];
    expected_fields[name]=baseline.raw[name];
  }
  if(Object.keys(fields).length) return {...fields,expected_fields};
}

function adoptFields(form:HTMLFormElement,baseline:Baseline,current:ContactFieldValues) {
  const draft=new FormData(form);
  const reference=document.createElement('form');
  for(const name of contactFieldNames) {
    const raw=current[name];
    if(raw===undefined) continue;
    const field=form.elements.namedItem(name);
    if(!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
    const control=field.cloneNode() as typeof field;
    control.value=raw;
    reference.append(control);
    baseline.raw[name]=raw;
  }
  const formatted=new FormData(reference);
  for(const name of contactFieldNames) {
    const visible=formatted.get(name);
    if(visible===null) continue;
    const edited=draft.get(name)!==baseline.visible.get(name) || baseline.formatCorrections.has(name);
    // Keep an explicit correction when the adopted database value looks the same in this control.
    if(edited && visible!==baseline.raw[name]) baseline.formatCorrections.add(name);
    else baseline.formatCorrections.delete(name);
    baseline.visible.set(name,visible);
  }
}

async function writeContact(id:string,patch:NonNullable<ReturnType<typeof contactPatch>>,run:Run) {
  const write:{contact?:Row;version?:number}={};
  let isCurrent=()=>false;
  const confirmed=await run(async(current)=>{
    isCurrent=current;
    write.contact=await api<Row>(`contacts/${id}`,'PATCH',patch);
  },'Kontakt gespeichert.',{reportInlineError:true,onSaved:version=>{write.version=version;}});
  if(confirmed && isCurrent() && write.contact && write.version!==undefined) return {contact:write.contact,version:write.version};
}

export function ContactEditForm({contact,dataVersion,run,draftNavigation}:{contact:Row;dataVersion:number;run:Run;draftNavigation:Ref<RequestContactSwitch>}) {
  const [saved,setSaved]=useState({contact,version:dataVersion,revision:0});
  const [saving,setSaving]=useState(false);
  const [conflict,setConflict]=useState<ContactFieldValues>();
  const conflictId=useId();
  const button=useRef<HTMLButtonElement>(null);
  const accept=useRef<HTMLButtonElement>(null);
  const baseline=useRef<Baseline>(null);
  const observed=useRef<Snapshot>({contact,version:dataVersion});
  const restoreFocus=useRef<string|undefined>(undefined);
  const navigation=useContactDraftNavigation(draftNavigation,()=>{
    const form=button.current?.form;
    return Boolean(conflict || (form && baseline.current && contactPatch(formValues(form),baseline.current)));
  });

  useLayoutEffect(()=>{
    const form=button.current?.form;
    if(!form) return;
    // Keep the database value separate from the value normalized by the browser control.
    const raw=Object.fromEntries(contactFieldNames.map(name=>[name,saved.contact[name]??'']));
    baseline.current={raw,visible:new FormData(form),formatCorrections:new Set()};
  },[saved]);

  useLayoutEffect(()=>{
    if(saving) return;
    const target=restoreFocus.current;
    restoreFocus.current=undefined;
    const form=button.current?.form;
    if(conflict && (document.activeElement===document.body || form?.contains(document.activeElement))) {
      accept.current?.focus();
    } else if(target!==undefined && document.activeElement===document.body) {
      const field=target?form?.elements.namedItem(target):button.current;
      if(field instanceof HTMLElement) field.focus({preventScroll:true});
    }
  },[saved,saving,conflict]);

  useLayoutEffect(()=>{
    if(observed.current.contact===contact && observed.current.version===dataVersion) return;
    observed.current={contact,version:dataVersion};
    const form=button.current?.form;
    if(saving || conflict || dataVersion<saved.version || !form ||
      contactFieldNames.every(name=>contact[name]===saved.contact[name])) return;
    if(baseline.current?.formatCorrections.size || [...new FormData(form)].some(([key,value])=>baseline.current?.visible.get(key)!==value)) return;
    restoreFocus.current=focusedField(button.current);
    setSaved({contact,version:dataVersion,revision:saved.revision+1});
  },[contact,dataVersion,saved,saving,conflict]);

  async function save(values:Record<string,string>) {
    if(!baseline.current || conflict) return;
    const patch=contactPatch(values,baseline.current);
    if(!patch) return;
    restoreFocus.current=focusedField(button.current);
    navigation.beginSave();
    setSaving(true);
    let outcome:'saved'|'failed'|'cancelled'='failed';
    try {
      const result=await writeContact(contact.id,patch,run);
      if(result) {
        const next=observed.current.version>=result.version?observed.current:result;
        setSaved({...next,revision:saved.revision+1});
        outcome='saved';
      } else outcome='cancelled';
    } catch(error) {
      if(!(error instanceof ApiError) || error.status!==409) throw error;
      const parsed=contactFieldConflictResponse.safeParse(error.data);
      if(!parsed.success) throw error;
      setConflict(parsed.data.current_fields);
    } finally {
      setSaving(false);
      navigation.finishSave(outcome);
    }
  }

  function adopt() {
    const form=button.current?.form;
    if(!form || !baseline.current || !conflict) return;
    adoptFields(form,baseline.current,conflict);
    restoreFocus.current='';
    setConflict(undefined);
  }

  return <>{navigation.feedback}<Form key={saved.revision} caption="Änderungen speichern" fields={contactFields(saved.contact)} submit={save}
    disabled={saving} submitButtonRef={button} submitBlockedBy={conflict?conflictId:undefined}>
    {conflict && <ContactEditConflict id={conflictId} current={conflict} accept={accept} adopt={adopt}/>}
  </Form></>;
}

function focusedField(button:HTMLButtonElement|null) {
  const active=document.activeElement;
  if(active===button) return '';
  if((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.form===button?.form) {
    return active.name;
  }
}

function ContactEditConflict({id,current,accept,adopt}:{id:string;current:ContactFieldValues;accept:RefObject<HTMLButtonElement|null>;adopt:()=>void}) {
  return <>
    <div id={id} role="alert" className="inline-error wide contact-edit-conflict">
      <p>Kontaktfelder wurden inzwischen geändert. Dein Entwurf bleibt erhalten.</p>
      <dl>
        {contactFields().filter(({name})=>current[name]!==undefined).map(({name,label})=><div key={name}>
          <dt>{label}</dt><dd>{current[name] || 'Leer'}</dd>
        </div>)}
      </dl>
    </div>
    <div className="wide"><button ref={accept} type="button" aria-describedby={id} onClick={adopt}>Aktuelle Werte übernehmen</button></div>
  </>;
}
