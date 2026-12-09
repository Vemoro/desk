import { Field } from './field';
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { api, calendarDate, downloadBlob, isOpenProject, projectStages, type Row } from './client';
import { csvFile, csvText } from './csv';
import type { Data } from './projects';
import { ListEmpty, PageHeading, openListForm } from './list-page';
import { ConfirmDialog, Expand, Form, noWrite, Panel, Pill, Table, type Confirmation, type Run } from './widgets';

function focusContactDetail(panel:HTMLElement|null) {
  panel?.focus({preventScroll:true});
  panel?.querySelector(':scope > header')?.scrollIntoView({block:'nearest'});
}

export function Contacts({data,dataVersion,run,haben,selected,selectContact,openProject}:{data:Data;dataVersion:number;run:Run;haben:boolean;selected:string;
  selectContact:(id:string)=>void;openProject:(id:string)=>void}) {
  const [search,setSearch]=useState('');
  const [comparisons,setComparisons]=useState(()=>new Map<string,any>());
  const [duplicates,setDuplicates]=useState<{input:Record<string,string>;contacts:Row[]}>();
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const contactPanel=useRef<HTMLElement>(null);
  const contactSearch=useRef<HTMLInputElement>(null);
  const creation=useRef<HTMLDetailsElement>(null);
  const contactDetail=useRef<HTMLElement>(null);
  const duplicateWarning=useRef<HTMLElement>(null);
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
  useEffect(()=>{if(duplicates) duplicateWarning.current?.focus();},[duplicates]);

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

  async function saveContact(input:Record<string,string>,isCurrent:()=>boolean) {
    const result=await api('contacts','POST',input);
    if(!isCurrent() || !isOpen.current) return;
    selectContact(result.id);
  }

  async function createContact(fields:Record<string,string>) {
    const input={...fields,name:fields.name.trim(),email:fields.email.trim()};
    const contactName=input.name.toLowerCase();
    const email=input.email.toLowerCase();
    const matches=data.contacts.filter((row)=>row.name.trim().toLowerCase()===contactName
      || (email && (row.email ?? '').trim().toLowerCase()===email));
    const contacts=[...new Map(matches.map((row)=>[row.id,row])).values()];
    if(contacts.length){
      setDuplicates({input,contacts});
      return;
    }
    setDuplicates(undefined);
    await run(isCurrent=>saveContact(input,isCurrent),'Kontakt angelegt.');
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
        <Expand title="Kontakt anlegen" detailsRef={creation}>
          <div onInput={()=>setDuplicates(undefined)}>
            <Form caption="Kontakt speichern" fields={fields()} submit={createContact}/>
          </div>
          {duplicates&&<Duplicates warningRef={duplicateWarning} duplicates={duplicates} openContact={openContact}
            setConfirmation={setConfirmation} saveContact={saveContact}/>}
        </Expand></div>
      <ContactResults visible={visible} search={search} openContact={openContact} openCreation={openCreation}
        resetSearch={()=>{setSearch('');contactSearch.current?.focus();}}/>
    </Panel>
    {contact&&<div id="desk-contact-detail"><ContactDetail contact={contact} dataVersion={dataVersion} projects={projects} run={run} haben={haben}
      comparison={comparison} sync={sync} detailRef={contactDetail} openProject={openProject}/></div>}
    {confirmation&&<ConfirmDialog confirmation={confirmation} run={run} dismiss={(confirmed)=>{
      setConfirmation(undefined);
      if(confirmed) setDuplicates(undefined);
    }} fallbackFocus={contactPanel}/>}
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

function fields(record?:Row) {
  return [{name:'name',label:'Name',value:record?.name,required:true},{name:'email',label:'E-Mail',value:record?.email},
    {name:'phone',label:'Telefon',value:record?.phone,type:'tel'},{name:'notes',label:'Notiz',value:record?.notes,type:'textarea'}];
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
    if(saving || dataVersion<saved.version || !form || fields(contact).every(({name,value})=>value===saved.contact[name])) return;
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

  return <Form key={saved.revision} caption="Änderungen speichern" fields={fields(saved.contact)} submit={save}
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

function Duplicates({warningRef,duplicates,openContact,setConfirmation,saveContact}:{
  warningRef:RefObject<HTMLElement|null>; duplicates:{input:Record<string,string>;contacts:Row[]};
  openContact:(id:string)=>void; setConfirmation:(value:Confirmation)=>void; saveContact:(input:Record<string,string>,isCurrent:()=>boolean)=>Promise<void>;
}) {
  return <section ref={warningRef} tabIndex={-1} className="notice duplicate-contacts" aria-label="Mögliche Dubletten">
            <h3>Mögliche Dubletten</h3>
            <p>Desk hat Kontakte mit gleichem Namen oder gleicher E-Mail-Adresse gefunden.</p>
            <ul>{duplicates.contacts.map((row)=><li key={row.id}>
              <button type="button" className="text-button" onClick={()=>openContact(row.id)}>
                {row.email?`${row.name} · ${row.email}`:row.name}
              </button>
            </li>)}</ul>
            <button type="button" onClick={(event)=>setConfirmation({
              actionKey:`contact-create:${JSON.stringify(duplicates.input)}`,
              title:'Neuen Kontakt anlegen',
              description:`„${duplicates.input.name}“ wird als zusätzlicher Kontakt gespeichert.`,
              actionLabel:'Kontakt anlegen',
              trigger:event.currentTarget,
              submit:isCurrent=>saveContact(duplicates.input,isCurrent),
              feedback:'Kontakt angelegt.',
            })}>Trotzdem anlegen</button>
          </section>;
}
