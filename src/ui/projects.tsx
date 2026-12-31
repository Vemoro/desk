import { Field } from './field';
import { Activity, useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, calendarDate, downloadBlob, euros, isOpenProject, money, name, projectStages, type Row } from './client';
import { csvFile, csvText } from './csv';
import { CalculationAmount, calculationTotals } from './calculation-money';
import { CalculationLineEditor, calculationLineKinds } from './calculation-line-editor';
import { ConfirmDialog, Expand, Form, options, Panel, Pill, Table, type Confirmation, type Run } from './widgets';
import { ProjectHistory } from './project-history';
import { ProjectReferenceForm } from './project-reference-form';
import { ProjectStageActions } from './project-stage-actions';
import { OfferExport } from './offer-export';
import { CalculationCopy } from './calculation-copy';
import { CalculationLoadNotice,type CalculationSession } from './calculation-read';
import { Communication } from './communication';
import { ProjectKanban } from './project-kanban';
import { projectHash, projectViews, type KanbanCardLink, type ProjectView } from './project-views';
import { OpenEquipmentReturns } from './project-open-returns';
import { Controlling } from './project-controlling';
import type { ScopedRead } from './scoped-read';
import { useLocalDay } from './local-day';
import { ListEmpty, PageHeading, openListForm } from './list-page';
import type { ReservationLookup } from './linked-reservation';
import { ProjectReservations } from './project-reservations';
import { contactChoices } from './object-choice';
import { WorkStatus } from './work-status';
import { ProjectCreation } from './project-creation';
import { ProjectEditForm } from './project-edit-form';
import type { ProjectFieldWriter } from './project-field-write';

export type Data = Record<'contacts'|'projects'|'tasks'|'users'|'reservations'|'locations'|'items',Row[]>;
type Flags = { haben:boolean; zammad:boolean };

type ProjectFilters = { query:string; stage:string; due:string; contactId:string; sort:'standard'|'due' };
export const defaultProjectFilters:ProjectFilters = {query:'',stage:'all',due:'all',contactId:'',sort:'standard'};
const projectListHeaders=['Projekt','Kontakt','Status','Termin'];

function downloadProjects(projects:Row[],contacts:Row[]) {
  const lines=projects.map(project=>[
    project.name,name(contacts,project.contact_id),projectStages[project.stage],project.due?.slice(0,10)??'',
  ].map(csvText).join(';'));
  downloadBlob('projekte.csv',csvFile([projectListHeaders.join(';'),...lines]));
}

export function Projects({calculationAccess,accountId,data,run,select,filters,onFilter,openContacts}:{calculationAccess:CalculationSession;accountId:string;data:Data;run:Run;select:(id:string)=>void;openContacts:()=>void;
  filters:ProjectFilters;onFilter:(filters:ProjectFilters)=>void;
}) {
  const search=useRef<HTMLInputElement>(null);
  const creation=useRef<HTMLDetailsElement>(null);
  const searchHelpId=useId();
  const today=useLocalDay();
  const {filtered,contacts,selectedContact,projects,contactOptionLabel}=filteredProjects(data,filters,today);
  const canCreate=data.contacts.length>0;
  const actionLabel=canCreate?'Neues Projekt':'Zu den Kontakten';
  const openCreation=canCreate?()=>openListForm(creation):openContacts;
  return <>
    <PageHeading title="Projekte" action={<button type="button" className="primary" onClick={openCreation}>{actionLabel}</button>}/>
    <Panel title="Projekte">
      <div className="panel-body">
        <div className="project-filters">
          <div className="project-search-field">
            <Field label="Projekte suchen">{props=><input {...props} ref={search} type="search" value={filters.query} aria-describedby={searchHelpId}
              onChange={(event)=>onFilter({...filters,query:event.target.value})}/>}</Field>
            <small id={searchHelpId} className="subtle">Name, Kontakt, Referenz oder Kostenstelle</small>
          </div>
          <Field label="Status">{props=><select {...props} value={filters.stage} onChange={(event)=>onFilter({...filters,stage:event.target.value})}>
            <option value="all">Alle</option><option value="open">Offen</option>
            {Object.entries(projectStages).map(([stage,label])=><option key={stage} value={stage}>{label}</option>)}
          </select>}</Field>
          <Field label="Fälligkeit">{props=><select {...props} value={filters.due} onChange={(event)=>onFilter({...filters,due:event.target.value})}>
            <option value="all">Alle</option><option value="overdue">Überfällig</option>
            <option value="today">Heute</option><option value="next7">Nächste 7 Tage</option><option value="missing">Ohne Termin</option>
          </select>}</Field>
          <Field label="Kontakt" className="project-contact-filter">{props=><><select {...props} value={filters.contactId} onChange={(event)=>onFilter({...filters,contactId:event.target.value})}>
            <option value="">Alle Kontakte</option>
            {contacts.map(contact=><option key={contact.id} value={contact.id}>
              {contactOptionLabel(contact)}
            </option>)}
          </select>{selectedContact && <small className="project-contact-selection" aria-hidden="true">
            {contactOptionLabel(selectedContact)}
          </small>}</>}</Field>
          <Field label="Projekte sortieren" className="project-sort-field">{props=><select {...props} value={filters.sort}
            onChange={(event)=>onFilter({...filters,sort:event.target.value==='due'?'due':'standard'})}>
            <option value="standard">Standard</option>
            <option value="due">Frühester Termin zuerst</option>
          </select>}</Field>
        </div>
        <div className="actions">
          <span className="subtle" role="status">{projects.length===1?'1 Projekt gefunden.':`${projects.length} Projekte gefunden.`}</span>
          <button type="button" disabled={!filtered} onClick={()=>{
            onFilter({...defaultProjectFilters,sort:filters.sort});
            search.current?.focus();
          }}>Filter zurücksetzen</button>
          <button type="button" disabled={!projects.length} onClick={()=>downloadProjects(projects,data.contacts)}>CSV herunterladen</button>
        </div>
        {canCreate && <ProjectCreation accountId={accountId} contacts={data.contacts} details={creation} run={run} select={select} sources={{projects:data.projects,tasks:data.tasks,access:calculationAccess}}/>}
      </div>
      {!projects.length ? filtered ? <ListEmpty>Keine Projekte entsprechen den Filtern.</ListEmpty>
        : <ListEmpty action={<button type="button" onClick={openCreation}>{actionLabel}</button>}>
          {canCreate?'Hier erscheinen deine Projekte.':'Lege zuerst einen Kontakt an, um ein Projekt zu erstellen.'}
        </ListEmpty>
      : <Table headers={projectListHeaders} rows={projects
        .map((project)=>({key:project.id,cells:[<button className="text-button" onClick={()=>select(project.id)}>{project.name}</button>,
          name(data.contacts,project.contact_id),<ProjectListStatus project={project} today={today}/>,calendarDate(project.due)]}))}/>}
    </Panel>
  </>;
}

function isProjectOverdue(project:Row,today:string) {
  const due=project.due?.slice(0,10);
  return Boolean(due && due<today && isOpenProject(project.stage));
}

function ProjectListStatus({project,today}:{project:Row;today:string}) {
  const overdue=isProjectOverdue(project,today);
  return <WorkStatus label={projectStages[project.stage]} detail={overdue?'Überfällig':undefined}
    role={overdue?'attention':project.stage==='confirmed'?'active':'neutral'}/>;
}

function filteredProjects(data:Data,filters:ProjectFilters,today:string) {
  const query=filters.query.trim().toLowerCase();
  const filtered=filters.query!=='' || filters.stage!=='all' || filters.due!=='all' || filters.contactId!=='';
  const contactLabelCounts=new Map<string,number>();
  const contacts=data.contacts.map(contact=>{
    const label=[contact.name,contact.email].filter(Boolean).join(' · ').replace(/[\t\n\f\r ]+/g,' ').trim();
    contactLabelCounts.set(label,(contactLabelCounts.get(label)??0)+1);
    return {id:contact.id,label,phone:contact.phone};
  });
  function contactOptionLabel({label,phone}:typeof contacts[number]) {
    return phone && (contactLabelCounts.get(label)??0)>1 ? `${label} · ${phone}` : label;
  }
  const selectedContact=contacts.find(contact=>contact.id===filters.contactId);
  const upcomingEnd=new Date(today+'T00:00:00Z');
  upcomingEnd.setUTCDate(upcomingEnd.getUTCDate()+7);
  const lastUpcomingDay=upcomingEnd.toISOString().slice(0,10);
  const projects=data.projects.filter((project)=>{
    if(filters.contactId && project.contact_id!==filters.contactId) return false;
    const matchesSearch=`${project.name} ${name(data.contacts,project.contact_id)}`.toLowerCase().includes(query)
      || [project.offer_ref,project.invoice_ref,project.cost_center].some(value=>value?.toLowerCase().includes(query));
    const active=isOpenProject(project.stage);
    const matchesStage=filters.stage==='all' || (filters.stage==='open'?active:project.stage===filters.stage);
    const dueDate=project.due?.slice(0,10);
    const matchesDue=filters.due==='all'
      || (filters.due==='overdue' && isProjectOverdue(project,today))
      || (filters.due==='today' && dueDate===today)
      || (filters.due==='next7' && Boolean(dueDate && dueDate>today && dueDate<=lastUpcomingDay))
      || (filters.due==='missing' && !dueDate);
    return matchesSearch && matchesStage && matchesDue;
  });
  if(filters.sort==='due') {
    projects.sort((left,right)=>{
      const leftDue=left.due?.slice(0,10);
      const rightDue=right.due?.slice(0,10);
      if(!leftDue) return rightDue?1:0;
      if(!rightDue) return -1;
      return leftDue.localeCompare(rightDue);
    });
  }
  return {filtered,contacts,selectedContact,projects,contactOptionLabel};
}

export function Project({project,data,dataVersion,costLoad,lineLoad,calculationAccess,run,runCalculation,writeFields,flags,accountId,back,tab,cardLink,reservationLookup}:{
  project:Row;data:Data;dataVersion:number;costLoad:ScopedRead<Row[]>;lineLoad:ScopedRead<Row[]>;calculationAccess:CalculationSession;run:Run;runCalculation:Run;writeFields:ProjectFieldWriter;flags:Flags;accountId:string;back:()=>void;
  tab:ProjectView;cardLink?:KanbanCardLink;reservationLookup?:ReservationLookup;
}) {
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{title.current?.focus();},[]);
  return <>
    <div className="breadcrumb"><button className="text-button" onClick={back}>Projekte</button><span>/</span>{project.name}</div>
    <div className="project-head"><div><h1 ref={title} tabIndex={-1}>{project.name}</h1><div className="subtle">{name(data.contacts,project.contact_id)} · Termin {calendarDate(project.due)}</div></div><Pill label={projectStages[project.stage]} tone="accent"/></div>
    <nav className="tabs" aria-label="Projektansichten">{(Object.keys(projectViews) as ProjectView[]).map((key)=>
      <a key={key} href={projectHash(project.id,key)} aria-current={tab===key?'page':undefined}>{projectViews[key]}</a>
    )}</nav>
    <Overview key={accountId} visible={tab==='overview'} project={project} data={data} run={run}
      writeFields={writeFields} haben={flags.haben}/>
    {tab==='tasks' && <ProjectKanban projectId={project.id} accountId={accountId} tasks={data.tasks} projects={data.projects} contacts={data.contacts} dataVersion={dataVersion}
      users={data.users} run={run} cardLink={cardLink}/>}
    {tab==='planning' && <Planning project={project} data={data} lineLoad={lineLoad} calculationAccess={calculationAccess} run={run} runCalculation={runCalculation} accountId={accountId} lookup={reservationLookup}/>}
    {tab==='finance' && <Controlling project={project} lineLoad={lineLoad} costLoad={costLoad} run={run}/>}
    {tab==='communication' && <Communication project={project} zammad={flags.zammad} run={run} writeFields={writeFields}/>}
    {tab==='history' && <ProjectHistory key={project.id} projectId={project.id}/>}
  </>;
}

function Overview({project,data,run,writeFields,haben,visible}:{
  project:Row;data:Data;run:Run;writeFields:ProjectFieldWriter;haben:boolean;visible:boolean;
}) {
  const contact=data.contacts.find((row)=>row.id===project.contact_id);
  const stageHeading=useRef<HTMLHeadingElement>(null);
  return <Activity mode={visible?'visible':'hidden'}><div className="two-col">
    <Panel title="Projektdaten"><div className="panel-body">
      <p className="subtle">{contact
        ? <>Zugeordneter Kontakt <a href={'#contacts/'+contact.id}>{contact.name}</a></>
        : 'Kontakt nicht verfügbar'}</p>
      <ProjectEditForm group="details" caption="Projektdaten speichern" write={writeFields} originalFields={{contact_id:project.contact_id}} fields={[
        { name:'name',label:'Projektname',value:project.name,required:true },
        { name:'contact_id',label:'Kontakt',searchChoices:contactChoices(data.contacts),value:contact?.id,required:true },
        { name:'due',label:'Termin',type:'date',value:project.due?.slice(0,10) },
        { name:'cost_center',label:'Kostenstelle',value:project.cost_center },
        { name:'notes',label:'Projektnotiz',type:'textarea',value:project.notes },
      ]}/>
    </div></Panel>
    {visible&&<Panel title="Auftrag und Abrechnung" headingRef={stageHeading}><div className="panel-body">
      <OpenEquipmentReturns projectId={project.id} items={data.items} reservations={data.reservations}/>
      <ProjectReferenceForm project={project} write={writeFields}/>
      <ProjectStageActions project={project} run={run} fallbackFocus={stageHeading}
        openTaskCount={data.tasks.filter(task=>task.project_id===project.id && task.status!=='done').length}/>
      {haben && <Expand title="Haben-Angebot">
        {project.haben_offer && <p><a href={project.haben_offer.url} target="_blank" rel="noreferrer">Angebot öffnen</a> · {project.haben_offer.status}</p>}
        <Form caption="Angebot abgleichen" revealError
          fields={[{name:'id',label:'Haben-Angebots-ID',value:project.haben_offer_id ?? ''}]}
          submit={({id})=>run(()=>api(`projects/${project.id}/haben-offer`,'POST',id?{id}:{}),
            'Angebot abgeglichen.',{reportInlineError:true})}/>
      </Expand>}
    </div></Panel>}
  </div></Activity>;
}

type ProjectPlanningProps={project:Row;data:Data;lineLoad:ScopedRead<Row[]>;calculationAccess:CalculationSession;run:Run;runCalculation:Run;accountId:string;lookup?:ReservationLookup};

function Planning(props:ProjectPlanningProps) {
  return <><ProjectReservations {...props}/><ProjectCalculation {...props}/></>;
}

function CalculationTotals({lines}:{lines:Row[]}) {
  const {buy,sell}=calculationTotals(lines);
  return <div className="metrics calculation-totals" role="group" aria-label="Kalkulationssummen">
    <div className="metric"><span>Einkauf netto</span><strong><CalculationAmount cents={buy}/></strong></div>
    <div className="metric"><span>Verkauf netto</span><strong><CalculationAmount cents={sell}/></strong></div>
  </div>;
}

function calculationRemoval(row:Row,trigger:HTMLButtonElement,accountId:string,reload:()=>void):Confirmation {
  const {kind,name,quantity,unit_cents}=row;
  return {
    actionKey:`lines:${row.id}`,
    title:'Kalkulationsposition entfernen',
    description:`„${name}“ wird aus der Kalkulation dieses Projekts entfernt.`,
    detail:`${kind==='buy'?'Einkauf':'Verkauf'} · Menge ${quantity} · ${euros(unit_cents)} je Einheit netto`,
    actionLabel:'Position entfernen',danger:true,trigger,
    submit:async()=>{
      try {
        await api(`lines/${row.id}/remove`,'POST',{expected_fields:{kind,name,quantity,unit_cents}},undefined,accountId);
      } catch(error) {
        if(error instanceof ApiError && (error.status===409 || error.status===404)) reload();
        throw error;
      }
    },
    feedback:'Position entfernt.',
  };
}

function ProjectCalculation({project,data,lineLoad,calculationAccess,run,runCalculation,accountId,lookup}:ProjectPlanningProps) {
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const link=lookup?.link;
  const [previousLink,setPreviousLink]=useState(link);
  if(previousLink!==link) {
    setPreviousLink(link);
    if(link) setConfirmation(undefined);
  }
  const calculationPanel=useRef<HTMLElement>(null);
  const removalNotice=useId();
  const lines=lineLoad.value;
  const contact=data.contacts.find((row)=>row.id===project.contact_id);
  const customer=contact && {name:contact.name,haben_id:contact.haben_id};
  return <>
    <Panel title="Kalkulation" focusRef={calculationPanel} action={<div className="actions">
      <CalculationCopy key={`${accountId}:${project.id}`} projectId={project.id} accountId={accountId}
        projects={data.projects} contacts={data.contacts} calculationAccess={calculationAccess} run={runCalculation}/>
      <OfferExport key={link?.id} project={project} customer={customer} run={run}/>
    </div>}>
      <div className="panel-body">
        <CalculationLoadNotice {...lineLoad}/>
        {lines && <CalculationTotals lines={lines}/>}
        <Expand title="Position anlegen"><Form caption="Position speichern" fields={[
        {name:'kind',label:'Art',choices:calculationLineKinds,required:true},
        {name:'name',label:'Position',required:true},{name:'quantity',label:'Menge',type:'number',min:1,value:1,required:true},
        {name:'unit',label:'Einzelpreis netto in Euro',required:true},
      ]} submit={(v)=>runCalculation(()=>api('lines','POST',{project_id:project.id,kind:v.kind,name:v.name,quantity:Number(v.quantity),unit_cents:money(v.unit)}),'Position angelegt.')}/></Expand></div>
      {lines && <Table numeric={[2,3,4]} headers={['Art','Position','Menge','Einzelpreis','Gesamt','Aktion']} rows={lines.map((row)=>({key:row.id,cells:[
        row.kind==='buy'?'Einkauf':'Verkauf',row.name,row.quantity,euros(row.unit_cents),euros(row.unit_cents*row.quantity),
        <Expand title="Position bearbeiten">
          <div className="actions">
            <button type="button" className="danger" disabled={lineLoad.status!=='ready'}
              aria-describedby={lineLoad.status!=='ready'?`${removalNotice}-${row.id}`:undefined}
              onClick={event=>setConfirmation(calculationRemoval(row,event.currentTarget,accountId,lineLoad.reload))}>Position entfernen</button>
            {lineLoad.status!=='ready' && <span id={`${removalNotice}-${row.id}`} className="subtle">Erst nach erfolgreichem Abruf verfügbar.</span>}
          </div>
          <CalculationLineEditor line={{id:row.id,kind:row.kind,name:row.name,quantity:row.quantity,unit_cents:row.unit_cents}}
            dataVersion={lineLoad.loadedRevision ?? 0} run={runCalculation} refresh={lineLoad.reload}/>
        </Expand>,
      ]}))}/>}</Panel>
    {confirmation&&<ConfirmDialog confirmation={confirmation} run={runCalculation} dismiss={()=>setConfirmation(undefined)} fallbackFocus={calculationPanel}/>}
  </>;
}
