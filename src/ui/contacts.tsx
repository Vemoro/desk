import { Field } from './field';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { api, calendarDate, downloadBlob, isOpenProject, projectStages, type Row } from './client';
import { csvFile, csvText } from './csv';
import type { Data } from './projects';
import { ListEmpty, PageHeading, openListForm } from './list-page';
import { Expand, Form, noWrite, Panel, Pill, Table, type Run } from './widgets';
import { ContactCreation, contactFields } from './contact-creation';

function focusContactDetail(panel:HTMLElement|null) {
  panel?.focus({preventScroll:true});
  panel?.querySelector(':scope > header')?.scrollIntoView({block:'nearest'});
}

export function Contacts({accountId,data,dataVersion,run,haben,selected,selectContact,openProject}:{accountId:string;data:Data;dataVersion:number;run:Run;haben:boolean;selected:string;
  selectContact:(id:string)=>void;openProject:(id:string)=>void}) {
  const [search,setSearch]=useState('');
  const [comparisons,setComparisons]=useState(()=>new Map<string,any>());
  const contactPanel=useRef<HTMLElement>(null);
  const contactSearch=useRef<HTMLInputElement>(null);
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

  async function sync(input:unknown) {
    if(!contact)return;
    const contactId=contact.id;
    const requests=comparisonRequests.current;
    const request=(requests.get(contactId)??0)+1;
    requests.set(contactId,request);
    return run(async(isCurrent)=>{
      const result=await api(`contacts/${contactId}/haben`,'POST',input);
      if(result.action==='error')throw new Error(result.message);
      if(isCurrent() && isOpen.current && requests.get(contactId)===request) {
        setComparisons(previous=>new Map(previous).set(contactId,result));
      }
      if(result.action==='conflict') return noWrite;
    });
  }

  const visible=filterContacts(data.contacts,search);
  const openCreation=()=>openListForm(creation);
  return <>
    <PageHeading title="Kontakte" action={<button type="button" className="primary" onClick={openCreation}>Neuer Kontakt</button>}/>
    <Panel title="Interessenten und Kontakte" focusRef={contactPanel} action={<ContactListActions visible={visible} importHaben={haben?()=>run(()=>api('haben/contacts/import','POST',{}),'Haben-Kontakte importiert.'):undefined}/>}>
      <div className="panel-body"><Field label="Kontakte suchen" className="filter">{props=><input {...props} ref={contactSearch} type="search" value={search} onChange={(event)=>setSearch(event.target.value)}/>}</Field>
        <ContactCreation key={accountId} accountId={accountId} contacts={data.contacts} details={creation} fallbackFocus={contactPanel}
          run={run} openContact={openContact} onCreated={id=>{if(isOpen.current) selectContact(id);}}/></div>
      <ContactResults visible={visible} search={search} openContact={openContact} openCreation={openCreation}
        resetSearch={()=>{setSearch('');contactSearch.current?.focus();}}/>
    </Panel>
    {contact&&<div id="desk-contact-detail"><ContactDetail contact={contact} dataVersion={dataVersion} projects={projects} run={run} haben={haben}
      comparison={comparison} sync={sync} detailRef={contactDetail} openProject={openProject}/></div>}
  </>;
}

function ContactListActions({visible,importHaben}:{visible:Row[];importHaben?:()=>void}) {
  function download() {
    const lines=visible.map(row=>[csvText(row.name),csvText(row.email??''),csvText(row.phone??'')].join(';'));
    downloadBlob('kontakte.csv',csvFile(['Name;E-Mail;Telefon',...lines]));
  }
  return <div className="actions">
    <button type="button" disabled={!visible.length} onClick={download}>Sichtbare Kontakte als CSV herunterladen</button>
    {importHaben&&<button type="button" onClick={importHaben}>Aus Haben importieren</button>}
  </div>;
}

function filterContacts(contacts:Row[],search:string) {
  const query=search.trim().toLowerCase();
  const phoneDigits=/^[\d\s+()-]+$/.test(query) ? query.replace(/\D/g,'') : '';
  return contacts.filter(row=>`${row.name} ${row.email}`.toLowerCase().includes(query)
    || (phoneDigits!=='' && (row.phone ?? '').replace(/\D/g,'').includes(phoneDigits)));
}

function ContactResults({visible,search,openContact,openCreation,resetSearch}:{
  visible:Row[];search:string;openContact:(id:string)=>void;openCreation:()=>void;resetSearch:()=>void;
}) {
  if(visible.length) return <Table headers={['Name','E-Mail','Telefon']} rows={visible.map(row=>({key:row.id,cells:[
    <button type="button" className="text-button" onClick={()=>openContact(row.id)}>{row.name}</button>,row.email||'–',row.phone||'–',
  ]}))}/>;
  if(search.trim()) return <ListEmpty action={<button type="button" onClick={resetSearch}>Suche leeren</button>}>
    Keine Kontakte entsprechen der Suche.
  </ListEmpty>;
  return <ListEmpty action={<button type="button" onClick={openCreation}>Neuer Kontakt</button>}>
    Hier erscheinen deine Interessenten und Kontakte.
  </ListEmpty>;
}

function ContactEditForm({contact,dataVersion,run}:{contact:Row;dataVersion:number;run:Run}) {
  const [saved,setSaved]=useState({contact,version:dataVersion,revision:0});
  const [saving,setSaving]=useState(false);
  const button=useRef<HTMLButtonElement>(null);
  const initialValues=useRef<FormData>(null);
  const observedContact=useRef({contact,version:dataVersion});
  const restoreFocus=useRef<string|undefined>(undefined);

  useLayoutEffect(()=>{
    const form=button.current?.form;
    // The browser may normalize legacy values when it initializes the fields.
    if(form) initialValues.current=new FormData(form);
  },[saved]);

  useLayoutEffect(()=>{
    if(saving || restoreFocus.current===undefined) return;
    const field=restoreFocus.current;
    restoreFocus.current=undefined;
    if(document.activeElement!==document.body) return;
    const target=field?button.current?.form?.elements.namedItem(field):button.current;
    if(target instanceof HTMLElement) target.focus({preventScroll:true});
  },[saved,saving]);

  useLayoutEffect(()=>{
    if(observedContact.current.contact===contact && observedContact.current.version===dataVersion) return;
    observedContact.current={contact,version:dataVersion};
    const form=button.current?.form;
    if(saving || dataVersion<saved.version || !form || contactFields(contact).every(({name,value})=>value===saved.contact[name])) return;
    if([...new FormData(form)].some(([key,value])=>initialValues.current?.get(key)!==value)) return;
    rememberFocus();
    setSaved({contact,version:dataVersion,revision:saved.revision+1});
  },[contact,dataVersion,saved,saving]);

  function rememberFocus() {
    const active=document.activeElement;
    if(active===button.current) restoreFocus.current='';
    else if((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.form===button.current?.form) {
      restoreFocus.current=active.name;
    }
  }

  async function save(values:Record<string,string>) {
    const initial=initialValues.current;
    if(!initial) return;
    const changes=Object.fromEntries(Object.entries(values).filter(([key,value])=>initial.get(key)!==value));
    if(!Object.keys(changes).length) return;

    rememberFocus();
    setSaving(true);
    try {
      const write:{contact?:Row;version?:number}={};
      const confirmed=await run(async()=>{
        write.contact=await api<Row>(`contacts/${contact.id}`,'PATCH',changes);
      },'Kontakt gespeichert.',{reportInlineError:true,onSaved:version=>{write.version=version;}});
      if(confirmed && write.contact && write.version!==undefined) {
        const latest=observedContact.current;
        // A list reload started after the write may already contain later contact changes.
        const next=latest.version>=write.version?latest:{contact:write.contact,version:write.version};
        setSaved({...next,revision:saved.revision+1});
      }
    } finally {
      setSaving(false);
    }
  }

  return <Form key={saved.revision} caption="Änderungen speichern" fields={contactFields(saved.contact)} submit={save}
    disabled={saving} submitButtonRef={button}/>;
}

function ContactDetail({contact,dataVersion,projects,run,haben,comparison,sync,detailRef,openProject}:{
  contact:Row; dataVersion:number; projects:Row[]; run:Run; haben:boolean; comparison?:Row;
  sync:(input:unknown)=>Promise<boolean|undefined>; detailRef:RefObject<HTMLElement|null>; openProject:(id:string)=>void;
}) {
  return <Panel title={contact.name} focusRef={detailRef}><div className="panel-body">
      <ContactEditForm key={contact.id} contact={contact} dataVersion={dataVersion} run={run}/>
      {haben&&<Expand title="Haben-Kontakt">
        <Form key={contact.id} caption="Abgleichen" fields={[{name:'link_id',label:'Vorhandene Haben-Kontakt-ID',value:contact.haben_id ?? ''}]}
          submit={({link_id})=>sync(link_id?{link_id}:{})}/>
        {comparison?.action==='conflict' && <div className="conflict">
          <p>Beide Stände unterscheiden sich. Welcher soll übernommen werden?</p>
          {comparison.origin&&<p>Abgeglichen mit {comparison.origin}</p>}
          <Table headers={['Quelle','Name','E-Mail','Telefon']} rows={[
            {key:'desk',cells:['Desk',comparison.desk.name,comparison.desk.email,comparison.desk.phone]},
            {key:'haben',cells:['Haben',comparison.haben.name,comparison.haben.email,comparison.haben.phone]},
          ]}/>
          <div className="actions"><button onClick={()=>sync({prefer:'desk',link_id:comparison.haben_id,expected_origin:comparison.origin})}>Desk übernehmen</button>
            <button onClick={()=>sync({prefer:'haben',link_id:comparison.haben_id,expected_origin:comparison.origin})}>Haben übernehmen</button></div>
        </div>}
        {comparison&&comparison.action!=='conflict'&&<p role="status">Abgleich abgeschlossen.</p>}
      </Expand>}
    </div>
      <ContactProjects key={contact.id} projects={projects} openProject={openProject}/>
    </Panel>;
}

function ContactProjects({projects,openProject}:{projects:Row[];openProject:(id:string)=>void}) {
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
      <button type="button" className="text-button" onClick={()=>openProject(project.id)}>{project.name}</button>,
      <Pill label={projectStages[project.stage]} tone={project.stage==='confirmed'?'accent':'neutral'}/>,
      calendarDate(project.due),
    ]}))}/>}
  </section>;
}
