import { phoneMatcher } from './contact-search';
import { Field } from './field';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { ApiError, api, calendarDate, downloadBlob, isOpenProject, projectStages, type Row } from './client';
import { csvFile, csvText } from './csv';
import type { Data } from './projects';
import { ListEmpty, PageHeading, openListForm } from './list-page';
import { Expand, Form, noWrite, Panel, Pill, Table, type Run } from './widgets';
import { ContactCreation } from './contact-creation';
import { ContactEditForm } from './contact-edit';
import { ContactProjectCreation,type CreatedContactProject,type OpenContactProject } from './project-creation';
import type { RequestContactSwitch } from './contact-draft-navigation';
import type { HabenContactRequest, HabenContactResult } from '../server/contracts';

type ProjectRelation='all'|'none'|'open'|'closed';

function focusContactDetail(panel:HTMLElement|null) {
  panel?.focus({preventScroll:true});
  panel?.querySelector(':scope > header')?.scrollIntoView({block:'nearest'});
}

export function Contacts({accountId,data,dataVersion,run,haben,habenImport,selected,draftNavigation,requestContactSwitch,selectContact,openProject}:{accountId:string;data:Data;dataVersion:number;run:Run;haben:boolean;habenImport:ReturnType<typeof useHabenContactImport>;selected:string;
  draftNavigation:RefObject<RequestContactSwitch|null>;
  requestContactSwitch:RequestContactSwitch;
  selectContact:(id:string)=>void;openProject:(id:string)=>void}) {
  const [search,setSearch]=useState('');
  const [relation,setRelation]=useState<ProjectRelation>('all');
  const [comparisons,setComparisons]=useState(()=>new Map<string,HabenContactResult>());
  const contactPanel=useRef<HTMLElement>(null);
  const contactSearch=useRef<HTMLInputElement>(null);
  const projectRelation=useRef<HTMLSelectElement>(null);
  const creation=useRef<HTMLDetailsElement>(null);
  const contactDetail=useRef<HTMLElement>(null);
  const isOpen=useRef(false);
  const comparisonRequests=useRef(new Map<string,number>());
  const contact=data.contacts.find((row)=>row.id===selected);
  const comparison=comparisons.get(selected);
  const projects=contact ? data.projects.filter((project)=>project.contact_id===contact.id) : [];
  useEffect(()=>{
    isOpen.current=true;
    return ()=>{isOpen.current=false;};
  },[]);
  useEffect(()=>{if(contact?.id) focusContactDetail(contactDetail.current);},[contact?.id]);

  function openContact(id:string) {
    setComparisons(previous=>{
      if(!previous.has(id)) return previous;
      const next=new Map(previous);
      next.delete(id);
      return next;
    });
    if(id===selected) focusContactDetail(contactDetail.current);
    else selectContact(id);
  }

  function chooseContact(row:Row,trigger:HTMLButtonElement) {
    const open=()=>openContact(row.id);
    if(row.id!==selected && requestContactSwitch({name:row.name,open,trigger})) return;
    open();
  }

  function chooseProject(project:CreatedContactProject,trigger:HTMLButtonElement) {
    const open=()=>openProject(project.id);
    if(!requestContactSwitch({name:project.name,open,trigger})) open();
  }

  async function sync(input:HabenContactRequest) {
    if(!contact)return;
    const contactId=contact.id;
    const requests=comparisonRequests.current;
    const request=(requests.get(contactId)??0)+1;
    requests.set(contactId,request);
    return run(async(isCurrent)=>{
      const result=await api<HabenContactResult>(`contacts/${contactId}/haben`,'POST',input);
      if(result.action==='error')throw new Error(result.message);
      if(isCurrent() && isOpen.current && requests.get(contactId)===request) {
        setComparisons(previous=>new Map(previous).set(contactId,result));
      }
      if(result.action==='conflict') return noWrite;
    });
  }

  const visible=filterContacts(data.contacts,data.projects,search,relation);
  const openCreation=()=>openListForm(creation);
  function resetFilters() {
    setSearch('');
    setRelation('all');
    (search.trim()?contactSearch:projectRelation).current?.focus();
  }

  return <>
    <PageHeading title="Kontakte" action={<button type="button" className="primary" onClick={openCreation}>Neuer Kontakt</button>}/>
    <Panel title="Interessenten und Kontakte" focusRef={contactPanel} action={<ContactListActions visible={visible} importHaben={haben?habenImport.start:undefined} importing={habenImport.pending}/>}>
      <div className="panel-body"><div className="form-grid">
        <Field label="Kontakte suchen" className="filter">{props=><input {...props} ref={contactSearch}
          type="search" value={search} onChange={event=>setSearch(event.currentTarget.value)}/>}</Field>
        <Field label="Projektbezug" className="filter">{props=><select {...props} ref={projectRelation}
          value={relation} onChange={event=>setRelation(event.currentTarget.value as ProjectRelation)}>
          <option value="all">Alle Kontakte</option>
          <option value="none">Ohne Projekt</option>
          <option value="open">Mit offenem Projekt</option>
          <option value="closed">Nur beendete Projekte</option>
        </select>}</Field>
      </div>
        <ContactCreation key={accountId} accountId={accountId} contacts={data.contacts} details={creation}
          run={run} openContact={openContact} onCreated={id=>{if(isOpen.current) selectContact(id);}}/></div>
      <ContactResults visible={visible} hasContacts={data.contacts.length>0} relationFiltered={relation!=='all'}
        openContact={chooseContact} openCreation={openCreation} resetFilters={resetFilters}/>
    </Panel>
    {contact&&<div id="desk-contact-detail"><ContactDetail accountId={accountId} contact={contact} dataVersion={dataVersion} projects={projects} run={run} haben={haben}
      comparison={comparison} sync={sync} detailRef={contactDetail} draftNavigation={draftNavigation} openProject={chooseProject}/></div>}
  </>;
}

type HabenImportState={session:number;pending:boolean;notice?:{message:string;partial:boolean}};

export function useHabenContactImport(run:Run,session:number) {
  const [state,setState]=useState<HabenImportState>();
  const current=state?.session===session ? state : undefined;
  async function start() {
    if(current?.pending) return;
    setState({session,pending:true});
    try {
      await run(async isCurrent=>{
        try {
          await api('haben/contacts/import','POST',{});
        } catch(error) {
          if(!(error instanceof ApiError) || (error.status!==409 && error.status!==502) || error.code!=='haben_contact_import_incomplete') throw error;
          if(isCurrent()) setState({session,pending:true,notice:{message:error.message,partial:true}});
          if(!(error.data as {imported?:number}|undefined)?.imported) return noWrite;
          return;
        }
        if(isCurrent()) setState({session,pending:true,notice:{message:'Haben-Kontakte importiert.',partial:false}});
      });
    } finally {
      setState(previous=>previous?.session===session ? {...previous,pending:false} : previous);
    }
  }
  return {pending:current?.pending ?? false,notice:current?.notice,start};
}

function ContactListActions({visible,importHaben,importing}:{visible:Row[];importHaben?:()=>void;importing:boolean}) {
  function download() {
    const lines=visible.map(row=>[csvText(row.name),csvText(row.email??''),csvText(row.phone??'')].join(';'));
    downloadBlob('kontakte.csv',csvFile(['Name;E-Mail;Telefon',...lines]));
  }
  return <div className="actions">
    <button type="button" disabled={!visible.length} onClick={download}>Sichtbare Kontakte als CSV herunterladen</button>
    {importHaben&&<button type="button" aria-disabled={importing} onClick={importHaben}>Aus Haben importieren</button>}
  </div>;
}

function filterContacts(contacts:Row[],projects:Row[],search:string,relation:ProjectRelation) {
  const query=search.trim().toLowerCase();
  const matchesPhone=phoneMatcher(query);
  const matches=contacts.filter(row=>`${row.name} ${row.email}`.toLowerCase().includes(query)
    || matchesPhone(row.phone));
  if(relation==='all') return matches;

  const linked=new Set(projects.map(project=>project.contact_id));
  if(relation==='none') return matches.filter(row=>!linked.has(row.id));

  const open=new Set(projects.filter(project=>isOpenProject(project.stage)).map(project=>project.contact_id));
  if(relation==='open') return matches.filter(row=>open.has(row.id));
  return matches.filter(row=>linked.has(row.id)&&!open.has(row.id));
}

function ContactResults({visible,hasContacts,relationFiltered,openContact,openCreation,resetFilters}:{
  visible:Row[];hasContacts:boolean;relationFiltered:boolean;openContact:(contact:Row,trigger:HTMLButtonElement)=>void;
  openCreation:()=>void;resetFilters:()=>void;
}) {
  if(visible.length) return <Table headers={['Name','E-Mail','Telefon']} rows={visible.map(row=>({key:row.id,cells:[
    <button type="button" className="text-button" onClick={event=>openContact(row,event.currentTarget)}>{row.name}</button>,row.email||'–',row.phone||'–',
  ]}))}/>;
  if(hasContacts) return <ListEmpty action={<button type="button" onClick={resetFilters}>
    {relationFiltered?'Filter zurücksetzen':'Suche leeren'}
  </button>}>
    {relationFiltered?'Keine Kontakte entsprechen den gewählten Filtern.':'Keine Kontakte entsprechen der Suche.'}
  </ListEmpty>;
  return <ListEmpty action={<button type="button" onClick={openCreation}>Neuer Kontakt</button>}>
    Hier erscheinen deine Interessenten und Kontakte.
  </ListEmpty>;
}

function ContactDetail({accountId,contact,dataVersion,projects,run,haben,comparison,sync,detailRef,draftNavigation,openProject}:{
  accountId:string; contact:Row; dataVersion:number; projects:Row[]; run:Run; haben:boolean; comparison?:HabenContactResult;
  sync:(input:HabenContactRequest)=>Promise<boolean|undefined>; detailRef:RefObject<HTMLElement|null>;
  draftNavigation:RefObject<RequestContactSwitch|null>; openProject:OpenContactProject;
}) {
  const [createdProjects,setCreatedProjects]=useState(()=>new Map<string,CreatedContactProject>());
  return <Panel title={contact.name} focusRef={detailRef}><div className="panel-body">
      <ContactEditForm key={contact.id} contact={contact} dataVersion={dataVersion} run={run} draftNavigation={draftNavigation}/>
      {haben&&<Expand title="Haben-Kontakt">
        <Form key={contact.id} caption="Abgleichen" fields={[{name:'link_id',label:'Vorhandene Haben-Kontakt-ID',value:contact.haben_id ?? ''}]}
          submit={({link_id})=>sync(link_id?{link_id}:{})}/>
        {comparison?.action==='conflict' && <ContactComparison comparison={comparison} sync={sync}/>}
        {comparison&&comparison.action!=='conflict'&&<p role="status">Abgleich abgeschlossen.</p>}
      </Expand>}
    </div>
      <ContactProjects key={contact.id} accountId={accountId} contact={contact} projects={projects} run={run} openProject={openProject}
        created={createdProjects.get(contact.id)} onCreated={project=>setCreatedProjects(previous=>new Map(previous).set(contact.id,project))}/>
    </Panel>;
}

function ContactComparison({comparison,sync}:{
  comparison:Extract<HabenContactResult,{action:'conflict'}>;
  sync:(input:HabenContactRequest)=>Promise<boolean|undefined>;
}) {
  const status=useRef<HTMLParagraphElement>(null);
  const actions=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const active=document.activeElement;
    if(comparison.comparison_changed && (active===document.body || actions.current?.contains(active))) {
      status.current?.focus();
    }
  },[comparison]);
  const choose=(prefer:'desk'|'haben')=>sync({
    prefer,link_id:comparison.haben_id,expected_origin:comparison.origin,
    expected_comparison:{desk:comparison.desk,haben:comparison.haben},
  });
  return <div className="conflict">
    <p role="status" tabIndex={-1} ref={status}>{comparison.comparison_changed
      ? 'Die Kontaktdaten wurden inzwischen geändert. Prüfe den neuen Vergleich.'
      : 'Beide Stände unterscheiden sich. Welcher soll übernommen werden?'}</p>
    <p>Abgeglichen mit {comparison.origin}</p>
    <Table headers={['Quelle','Name','E-Mail','Telefon']} rows={[
      {key:'desk',cells:['Desk',comparison.desk.name,comparison.desk.email,comparison.desk.phone]},
      {key:'haben',cells:['Haben',comparison.haben.name,comparison.haben.email,comparison.haben.phone]},
    ]}/>
    <div className="actions" ref={actions} onKeyDown={event=>{
      if(event.repeat && (event.key==='Enter' || event.key===' ')) event.preventDefault();
    }}>
      <button type="button" onClick={event=>{if(event.detail<=1) void choose('desk');}}>Desk übernehmen</button>
      <button type="button" onClick={event=>{if(event.detail<=1) void choose('haben');}}>Haben übernehmen</button>
    </div>
  </div>;
}

function ContactProjects({accountId,contact,projects,run,openProject,created,onCreated}:{
  accountId:string; contact:Row; projects:Row[]; run:Run; openProject:OpenContactProject;
  created?:CreatedContactProject; onCreated:(project:CreatedContactProject)=>void;
}) {
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('all');
  const searchFilter=useRef<HTMLInputElement>(null);
  const statusFilter=useRef<HTMLSelectElement>(null);
  const term=search.trim().toLowerCase();
  const visible=projects.filter(project=>project.name.toLowerCase().includes(term)
    && (status==='all' || isOpenProject(project.stage)===(status==='open')));
  return <section className="contact-projects" aria-labelledby="contact-projects-title">
    <div className="panel-body">
      <h3 id="contact-projects-title">Zugehörige Projekte</h3>
      <ContactProjectCreation accountId={accountId} contact={contact} run={run} openProject={openProject}
        created={created} available={projects.some(project=>project.id===created?.id)} onCreated={onCreated}/>
      {projects.length>0&&<Field label="Projektnamen suchen" className="filter">{props=><input {...props} ref={searchFilter}
        type="search" value={search} onChange={event=>setSearch(event.currentTarget.value)}/>}</Field>}
      {projects.length>0&&<Field label="Projektstatus filtern" className="filter">{props=><select {...props} ref={statusFilter} value={status}
        onChange={event=>setStatus(event.currentTarget.value)}>
        <option value="all">Alle</option><option value="open">Offen</option><option value="closed">Beendet</option>
      </select>}</Field>}
      {!projects.length&&<p className="subtle">Diesem Kontakt sind noch keine Projekte zugeordnet.</p>}
    </div>
    {projects.length>0&&!visible.length&&<ListEmpty action={<button type="button" onClick={()=>{
      setSearch('');
      setStatus('all');
      (term?searchFilter:statusFilter).current?.focus();
    }}>Filter zurücksetzen</button>}>
      {term?'Keine Projekte für diese Suche.':status==='open'?'Keine offenen Projekte.':'Keine beendeten Projekte.'}
    </ListEmpty>}
    {visible.length>0&&<Table headers={['Projekt','Status','Termin']} rows={visible.map(project=>({key:project.id,cells:[
      <button type="button" className="text-button" onClick={event=>openProject({id:project.id,name:project.name},event.currentTarget)}>{project.name}</button>,
      <Pill label={projectStages[project.stage]} tone={project.stage==='confirmed'?'accent':'neutral'}/>,
      calendarDate(project.due),
    ]}))}/>}
  </section>;
}
