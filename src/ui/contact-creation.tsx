import { useEffect, useRef, useState, type RefObject } from 'react';
import { ApiError, api, type Row } from './client';
import { ConfirmDialog, Expand, Form, hasPendingWrite, noWrite, type Confirmation, type Run } from './widgets';

type ContactFields=Record<string,string>;
type DuplicateWarning={name:string; contacts:Row[]; send:()=>Promise<void>};

export function contactFields(record?:Row) {
  return [{name:'name',label:'Name',value:record?.name,required:true},{name:'email',label:'E-Mail',value:record?.email},
    {name:'phone',label:'Telefon',value:record?.phone,type:'tel'},{name:'notes',label:'Notiz',value:record?.notes,type:'textarea'}];
}

function normalizeContact(fields:ContactFields) {
  return {...fields,name:fields.name.trim(),email:fields.email.trim()};
}

type ContactCreationProps={
  accountId:string; contacts:Row[]; details:RefObject<HTMLDetailsElement|null>;
  run:Run; openContact:(id:string)=>void; onCreated:(id:string)=>void;
};

export function ContactCreation({accountId,contacts,details,run,openContact,onCreated}:ContactCreationProps) {
  const scope=`contacts:${accountId}:create`;
  const [duplicates,setDuplicates]=useState<DuplicateWarning>();
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const warning=useRef<HTMLElement>(null);
  const saveButton=useRef<HTMLButtonElement>(null);

  useEffect(()=>{
    if(details.current && hasPendingWrite(scope)) details.current.open=true;
  },[details,scope]);
  useEffect(()=>{if(duplicates) warning.current?.focus();},[duplicates]);

  function deferSubmit(fields:ContactFields,send:()=>Promise<void>) {
    const input=normalizeContact(fields);
    const name=input.name.toLowerCase();
    const email=input.email.toLowerCase();
    const matches=contacts.filter(row=>row.name.trim().toLowerCase()===name ||
      (email && (row.email ?? '').trim().toLowerCase()===email));
    const unique=[...new Map(matches.map(row=>[row.id,row])).values()];
    setDuplicates(unique.length ? {name:input.name,contacts:unique,send} : undefined);
    return unique.length>0;
  }

  async function saveContact(input:ContactFields,key?:string) {
    let expired:ApiError|undefined;
    const saved=await run(async(isCurrent)=>{
      const contact=await api<Row>('contacts','POST',input,key,accountId).catch(error=>{
        if(error instanceof ApiError && error.status===401) expired=error;
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      });
      if(isCurrent()) onCreated(contact.id);
    },'Kontakt angelegt.',{reportInlineError:true});
    if(expired) throw expired;
    return saved;
  }

  return <Expand title="Kontakt anlegen" detailsRef={details}>
    <div onInput={()=>setDuplicates(undefined)}>
      <Form caption="Kontakt speichern" fields={contactFields()} submit={saveContact} prepare={normalizeContact}
        retryScope={scope} retryNote="Ein neuer Vorgang kann einen weiteren Kontakt anlegen."
        deferSubmit={deferSubmit} rejectionStatuses={[400,401,403,409]} submitButtonRef={saveButton} revealError/>
    </div>
    {duplicates&&<section ref={warning} tabIndex={-1} className="notice duplicate-contacts" aria-label="Mögliche Dubletten">
      <h3>Mögliche Dubletten</h3>
      <p>Desk hat Kontakte mit gleichem Namen oder gleicher E-Mail-Adresse gefunden.</p>
      <ul>{duplicates.contacts.map(row=><li key={row.id}>
        <button type="button" className="text-button" onClick={()=>openContact(row.id)}>
          {row.email?`${row.name} · ${row.email}`:row.name}
        </button>
      </li>)}</ul>
      <button type="button" onClick={event=>setConfirmation({
        actionKey:scope,title:'Neuen Kontakt anlegen',
        description:`„${duplicates.name}“ wird als zusätzlicher Kontakt gespeichert.`,
        actionLabel:'Kontakt anlegen',trigger:event.currentTarget,
        submit:async()=>noWrite,
      })}>Trotzdem anlegen</button>
    </section>}
    {confirmation&&<ConfirmDialog confirmation={confirmation} run={run} fallbackFocus={saveButton}
      dismiss={confirmed=>{
        setConfirmation(undefined);
        if(confirmed && duplicates) {
          setDuplicates(undefined);
          queueMicrotask(()=>void duplicates.send());
        }
      }}/>}
  </Expand>;
}
