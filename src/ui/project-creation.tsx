import { useEffect,useRef,useState,type RefObject } from 'react';
import { api,ApiError,type Row } from './client';
import { contactChoices } from './object-choice';
import { preparationSourceErrors,ProjectPreparationOptions,readPreparation,useProjectPreparation,type PreparationSources } from './project-preparation';
import { Expand,Form,hasPendingWrite,type Run } from './widgets';

export function ProjectCreation({accountId,contacts=[],contact,details,run,select,confirmedId,sources}:{
  accountId:string; contacts?:Row[]; contact?:Row; details:RefObject<HTMLDetailsElement|null>;
  run:Run; select:(id:string,name:string)=>void; confirmedId?:string; sources?:PreparationSources;
}) {
  const selectedContact=contact && contactChoices([contact])[0];
  const [expanded,setExpanded]=useState(false);
  const retryScope=`projects:${accountId}:create` + (contact?':'+contact.id:'');
  const draft=useProjectPreparation(sources);
  useEffect(()=>{
    if(details.current && hasPendingWrite(retryScope)) details.current.open=true;
  },[details,retryScope]);

  async function submit({preparation:serialized,...fields}:Record<string,string>,key?:string) {
    const preparation=readPreparation(serialized);
    if(serialized && !preparation) throw new Error('Die gespeicherte Projektauswahl ist nicht lesbar.');
    let created:{project:Row;isCurrent:()=>boolean}|undefined;
    const saved=await run(async(isCurrent)=>{
      const request={...fields,contact_id:contact?.id??fields.contact_id,due:fields.due||null,preparation};
      const project=await api<Row>('projects','POST',request,key,accountId).catch(error=>{
        if(preparation && error instanceof ApiError && preparationSourceErrors.includes(error.code ?? '')) draft.invalidate(preparation);
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      });
      if(!isCurrent()) return;
      if(contact) created={project,isCurrent};
      else select(project.id,project.name);
    },contact?undefined:'Projekt angelegt.',{reportInlineError:true});
    if(saved && created?.isCurrent()) select(created.project.id,created.project.name);
    return saved;
  }

  return <Expand title={contact?'Neues Projekt':'Projekt anlegen'} detailsRef={details} onToggle={contact?setExpanded:undefined}>
    {(!contact || expanded) && <>
      {selectedContact && <p className="subtle">Interessent <strong>{[selectedContact.label,selectedContact.detail].filter(Boolean).join(' · ')}</strong></p>}
      <Form key={confirmedId} caption="Projekt speichern" retryScope={retryScope} retryNote="Ein neuer Vorgang kann ein weiteres Projekt anlegen."
        rejectionStatuses={[400,403,404,409,413]} definitiveRetryCodes={preparationSourceErrors} revealError
        submitBlockedBy={draft.refreshing || draft.stale || draft.missingCards || draft.missingLines || (draft.linesUnavailable && draft.lineIds.length>0) || (draft.source && !draft.count) ? draft.hintId : undefined}
        prepare={draft.source ? values=>({...values,preparation:JSON.stringify(draft.selected)}) : undefined} fields={[
        {name:'name',label:'Projektname',required:true},
        ...(contact?[]:[{name:'contact_id',label:'Interessent',searchChoices:contactChoices(contacts),required:true}]),
        {name:'due',label:'Termin',type:'date'},
        {name:'notes',label:'Notiz',type:'textarea'},
      ]} submit={submit}>
        {sources && (({locked,pendingValues})=><ProjectPreparationOptions draft={draft} projects={sources.projects}
          contacts={contacts} locked={locked} pending={readPreparation(pendingValues?.preparation)}/>)}
      </Form>
      {contact && <button type="button" onClick={()=>closeProjectForm(details.current,true)}>Schließen</button>}
    </>}
  </Expand>;
}

function closeProjectForm(details:HTMLDetailsElement|null,restoreFocus:boolean) {
  if(!details) return;
  details.open=false;
  if(restoreFocus) details.querySelector('summary')?.focus();
}

export type CreatedContactProject={id:string;name:string};
export type OpenContactProject=(project:CreatedContactProject,trigger:HTMLButtonElement)=>void;

export function ContactProjectCreation({accountId,contact,run,created,available,onCreated,openProject}:{
  accountId:string; contact:Row; run:Run; created?:CreatedContactProject; available:boolean;
  onCreated:(project:CreatedContactProject)=>void; openProject:OpenContactProject;
}) {
  const details=useRef<HTMLDetailsElement>(null);
  const result=useRef<HTMLButtonElement>(null);
  const [refreshing,setRefreshing]=useState(false);
  const previousCreated=useRef(created);

  useEffect(()=>{
    if(previousCreated.current===created) return;
    previousCreated.current=created;
    const form=details.current;
    if(!created || !form?.open) return;
    const focused=form.contains(document.activeElement) || document.activeElement===document.body;
    closeProjectForm(form,false);
    if(focused) result.current?.focus();
  },[created]);

  async function refreshProjects() {
    setRefreshing(true);
    try { await run(async()=>{},undefined,{kind:'read'}); }
    finally { setRefreshing(false); }
  }

  return <>
    <ProjectCreation accountId={accountId} contact={contact} details={details} run={run} confirmedId={created?.id}
      select={(id,name)=>onCreated({id,name})}/>
    {created && <div className="notice actions">
      <span role="status">Projekt angelegt. {created.name}</span>
      <button ref={result} type="button" aria-disabled={refreshing || undefined} aria-busy={refreshing || undefined} onClick={event=>{
        if(available) openProject(created,event.currentTarget);
        else if(!refreshing) void refreshProjects();
      }}>{available?'Neues Projekt öffnen':'Projektliste aktualisieren'}</button>
    </div>}
  </>;
}
