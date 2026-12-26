import { useEffect,useRef,useState,type RefObject } from 'react';
import { api,type Row } from './client';
import { contactChoices } from './object-choice';
import { Expand,Form,hasPendingWrite,type Run } from './widgets';

export function ProjectCreation({accountId,contacts=[],contact,details,run,select}:{
  accountId:string; contacts?:Row[]; contact?:Row; details:RefObject<HTMLDetailsElement|null>;
  run:Run; select:(id:string,name:string)=>void;
}) {
  const selectedContact=contact && contactChoices([contact])[0];
  const retryScope=`projects:${accountId}:create` + (contact?':'+contact.id:'');
  useEffect(()=>{
    if(details.current && hasPendingWrite(retryScope)) details.current.open=true;
  },[details,retryScope]);

  return <Expand title={contact?'Neues Projekt':'Projekt anlegen'} detailsRef={details}>
    {selectedContact && <p className="subtle">Interessent <strong>{[selectedContact.label,selectedContact.detail].filter(Boolean).join(' · ')}</strong></p>}
    <Form caption="Projekt speichern" retryScope={retryScope} retryNote="Ein neuer Vorgang kann ein weiteres Projekt anlegen."
      rejectionStatuses={[400,403,409]} revealError fields={[
      {name:'name',label:'Projektname',required:true},
      ...(contact?[]:[{name:'contact_id',label:'Interessent',searchChoices:contactChoices(contacts),required:true}]),
      {name:'due',label:'Termin',type:'date'},
      {name:'notes',label:'Notiz',type:'textarea'},
    ]} submit={(fields,key)=>run(async(isCurrent)=>{
      const project=await api<Row>('projects','POST',{...fields,contact_id:contact?.id??fields.contact_id,due:fields.due||null},key,accountId).catch(error=>{
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      });
      if(isCurrent()) select(project.id,project.name);
    },contact?undefined:'Projekt angelegt.',{reportInlineError:true})}/>
    {contact && <button type="button" onClick={()=>closeProjectForm(details.current,true)}>Schließen</button>}
  </Expand>;
}

function closeProjectForm(details:HTMLDetailsElement|null,restoreFocus:boolean) {
  if(!details) return;
  details.open=false;
  if(restoreFocus) details.querySelector('summary')?.focus();
}

export function ContactProjectCreation({accountId,contact,run,openProject}:{
  accountId:string; contact:Row; run:Run; openProject:(id:string)=>void;
}) {
  const details=useRef<HTMLDetailsElement>(null);
  const result=useRef<HTMLButtonElement>(null);
  const focusResult=useRef(false);
  const [created,setCreated]=useState<{id:string;name:string}>();

  useEffect(()=>{
    if(created && focusResult.current) result.current?.focus();
  },[created]);

  function projectSaved(id:string,name:string) {
    const form=details.current;
    if(!form?.isConnected) return;
    focusResult.current=form.open && (form.contains(document.activeElement) || document.activeElement===document.body);
    closeProjectForm(form,false);
    setCreated({id,name});
  }

  return <>
    <ProjectCreation accountId={accountId} contact={contact} details={details} run={run} select={projectSaved}/>
    {created && <div className="notice actions">
      <span role="status">Projekt angelegt. {created.name}</span>
      <button ref={result} type="button" onClick={()=>openProject(created.id)}>Neues Projekt öffnen</button>
    </div>}
  </>;
}
