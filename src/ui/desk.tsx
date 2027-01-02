import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultProjectFilters, Project, Projects } from './projects';
import { PasskeySettings } from './passkeys';
import { AccountPassword } from './account-password';
import { defaultMovementFilters, useWarehouseJournal, Warehouse } from './warehouse';
import { useWarehouseStock } from './warehouse-stock-read';
import { useDeskData } from './desk-data';
import { DeskReadPaused, useScopedRead } from './scoped-read';
import { useProjectCalculation } from './calculation-read';
import { loadActualCosts, loadUnassignedCosts } from './named-list-data';
import { finishBrowserOidc } from './browser-session';
import { DeskSessionDialog,useDeskSessionVerification,type SetVerification,type Verification } from './desk-session-verification';
import { Contacts,useHabenContactImport } from './contacts';
import { BuildInfo, Dashboard, DeskLoading, DeskLogin } from './desk-home';
import { Costs, Settings } from './desk-admin';
import { useHabenCheck } from './haben-check';
import { WeeklyPlanning } from './weekly-planning';
import { ConfirmationRequests } from './widgets';
import { ReservationStatusProvider } from './project-reservations';
import { PageHeading } from './list-page';
import { Icon } from './icons';
import { Navigation, sections, type Section } from './navigation';
import { settingsArea } from './settings-navigation';
import { useDeskLocation } from './desk-location';
import { readDisplayPreference, saveDisplayPreference } from './display-preferences';
import type { RequestContactSwitch } from './contact-draft-navigation';
import { ReservationLookupNotice, useReservationLookup } from './linked-reservation';
import type { SearchTarget } from './global-search';

export function Desk() {
  const [verification,setVerification]=useState<Verification>();
  useEffect(finishBrowserOidc,[]);
  return <DeskReadPaused value={Boolean(verification)}>
    <DeskView verification={verification} setVerification={setVerification}/>
  </DeskReadPaused>;
}

function DeskView({verification,setVerification}:{verification?:Verification;setVerification:SetVerification}) {
  const [projectFilters,setProjectFilters]=useState(defaultProjectFilters);
  const [movementFilters,setMovementFilters]=useState(defaultMovementFilters);
  const [planningWeek,setPlanningWeek]=useState<string>();
  const [planningSearch,setPlanningSearch]=useState('');
  const [theme,setTheme]=useDeskTheme();
  const contactDraft=useRef<RequestContactSwitch>(null);
  const closeSearch=useRef<()=>void>(null);
  const {person,data,dataVersion,requestedRead,appliedRead,failedRead,session,flags,notice,setNotice,refreshRequired,refreshing,confirmationRequests,signIn,logout,endSession,startupRetry,retryRefresh,loadLinkedReservation,run,writeFieldsForProject}=useDeskData(()=>{
    setProjectFilters(defaultProjectFilters);
    setMovementFilters(defaultMovementFilters);
    setPlanningWeek(undefined);
    setPlanningSearch('');
  });
  const habenImport=useHabenContactImport(run,session);
  const habenChecks={contact:useHabenCheck(run,session,'contact'),costs:useHabenCheck(run,session,'costs')};
  const {section,detailId,view,cardLink,reservationLink,warehouseLink,warehouseOnlyEnded,planningReturn,navigate,searchNavigate}=useDeskLocation(setNotice,closeSearch);
  const projectId=section==='projects'?detailId:'';
  const project=data.projects.find((row)=>row.id===projectId);
  const {costLoad,costCount}=useDeskCosts(view==='finance' ? project?.id : undefined,section,person ? session : undefined,requestedRead,endSession);
  const calculationAccess={session,endSession};
  const {lineLoad,runCalculation}=useProjectCalculation(project?.id,person ? calculationAccess : undefined,view==='planning' || view==='finance',run);
  const journal=useWarehouseJournal(run,person ? session : undefined,section==='warehouse',endSession);
  const stock=useWarehouseStock(person ? session : undefined,section==='warehouse',
    {appliedRead,requestedRead,failedRead,refreshRequired},endSession);
  const lookup=useReservationLookup(reservationLink,person ? session : undefined,
    Boolean(project && reservationLink && data.reservations.some(row=>row.id===reservationLink.id && row.project_id===project.id)),
    appliedRead,failedRead,loadLinkedReservation);
  const preparationLookup=useReservationLookup(warehouseLink,person ? session : undefined,
    data.reservations.some(row=>row.id===warehouseLink?.id && row.project_id===warehouseLink.projectId),appliedRead,failedRead,loadLinkedReservation,true);

  useDeskSessionVerification(person,session,endSession,setNotice,setVerification);

  const requestContactSwitch:RequestContactSwitch=destination=>
    contactDraft.current?.({...destination,closeSearch:()=>closeSearch.current?.()}) ?? false;

  function openSearchResult(target:SearchTarget,trigger:HTMLButtonElement|null) {
    if(section==='contacts' && target.section==='contacts' && target.id && target.id!==detailId) {
      const contact=data.contacts.find(({id})=>id===target.id);
      if(contact && requestContactSwitch({name:contact.name,open:()=>searchNavigate(target),trigger})) return;
    }
    searchNavigate(target);
  }

  const alert=<DeskNotice message={notice.message} error={notice.error}/>;
  const themeButton=<button className="theme" onClick={()=>setTheme(theme==='light'?'dark':'light')} aria-label={theme==='light'?'Dunkles Design':'Helles Design'}><Icon name={theme==='light'?'moon':'sun'}/></button>;

  if(startupRetry || person===undefined) return <DeskLoading startup={startupRetry} alert={alert} themeButton={themeButton} logout={logout}/>;
  if(!person) return <DeskLogin alert={alert} themeButton={themeButton} signIn={signIn}/>;

  return <ConfirmationRequests value={confirmationRequests.current}><ReservationStatusProvider key={session}><div className="frame" inert={Boolean(verification)}>
    <SkipLink/>
    <Navigation person={person} section={section} themeButton={themeButton} onNavigate={navigate} onLogout={logout}
      projects={data.projects} contacts={data.contacts} stale={refreshRequired} onSearch={openSearchResult} closeSearch={closeSearch}/>
    <main id="desk-main" tabIndex={-1} className="main">
      {section!=='projects' && section!=='contacts' && section!=='warehouse' && <PageHeading title={sections[section][0]}/>}
      <DeskNotices alert={verification ? null : alert} habenImport={habenImport.notice}/>
      {refreshRequired && <RefreshNotice refreshing={refreshing} onRefresh={retryRefresh}/>}
      {section==='dashboard' && <Dashboard data={data} costCount={costCount} accountId={person.id}
        select={(id)=>navigate('projects',id)} open={()=>navigate('projects')}/>}
      {section==='projects' && projectId && !project && (lookup
        ? <ReservationLookupNotice lookup={lookup} missingProject/>
        : <p className="notice" role="status">Dieses Projekt ist nicht verfügbar.</p>)}
      {section==='projects' && (project?<Project key={project.id} tab={view} cardLink={cardLink} reservationLookup={lookup} project={project} data={data} dataVersion={dataVersion} costLoad={costLoad}
        calculationAccess={calculationAccess} lineLoad={lineLoad} run={run} runCalculation={runCalculation} writeFields={writeFieldsForProject(project.id)} flags={flags} accountId={person.id} back={()=>navigate('projects')}/>
        :<Projects accountId={person.id} calculationAccess={calculationAccess} data={data} run={run} filters={projectFilters} onFilter={setProjectFilters}
          select={(id)=>navigate('projects',id)} openContacts={()=>{
            navigate('contacts');
            document.getElementById('desk-main')?.focus({preventScroll:true});
            window.scrollTo(0,0);
          }}/>)}
      {section==='planning' && <WeeklyPlanning accountId={person.id} selectedWeek={planningWeek} onWeek={setPlanningWeek}
        search={planningSearch} onSearch={setPlanningSearch} returnLink={planningReturn} onSessionExpired={()=>{
        endSession();
        setNotice({message:'Bitte erneut anmelden, um die Wochenplanung zu öffnen.',error:false});
      }} openProject={id=>{
        navigate('projects',id);
        if(!data.projects.some(plan=>plan.id===id)) void run(async()=>{},undefined,{kind:'read'});
      }}/>}
      {section==='contacts' && <Contacts accountId={person.id} data={data} dataVersion={dataVersion} run={run} haben={flags.haben} habenImport={habenImport} selected={detailId} draftNavigation={contactDraft}
        requestContactSwitch={requestContactSwitch} selectContact={id=>navigate('contacts',id)} openProject={id=>navigate('projects',id)}/>}
      {section==='warehouse' && <Warehouse initiallyOnlyEnded={warehouseOnlyEnded} data={data} accountId={person.id} preparationLookup={preparationLookup}
        filters={movementFilters} onFilter={setMovementFilters} {...journal} {...stock}/>}
      {section==='costs' && <Costs data={data} costLoad={costLoad} run={run} accountId={person.id} habenCosts={person.role==='admin' && flags.habenCosts}/>}
      {section==='account' && <><AccountPassword/><PasskeySettings run={run}/><BuildInfo/></>}
      {section==='settings' && (person.role==='admin' ?
        <Settings data={data} run={run} flags={flags} accountId={person.id} area={settingsArea(detailId)} habenCheck={habenChecks.contact} habenCostsCheck={habenChecks.costs}/> :
        <p className="notice" role="status">Die Einstellungen sind der Administration vorbehalten.</p>)}
    </main>
  </div>{verification && <DeskSessionDialog verification={verification} logout={logout} alert={notice.error ? alert : undefined}/>}</ReservationStatusProvider></ConfirmationRequests>;
}

function DeskNotice({message,error}:{message?:string;error?:boolean}) {
  if(!message) return null;
  return <div className={`notice ${error?'error':''}`} role={error?'alert':'status'}>{message}</div>;
}

function DeskNotices({alert,habenImport}:{alert:React.ReactNode;habenImport?:{message:string;partial:boolean}}) {
  return <>{alert}<DeskNotice message={habenImport?.message} error={habenImport?.partial}/></>;
}

function useDeskCosts(projectId:string|undefined,section:Section,session:number|undefined,revision:number,endSession:(session:number)=>void) {
  const loadCosts=useCallback((signal:AbortSignal)=>loadActualCosts(signal,projectId),[projectId]);
  const costLoad=useScopedRead(loadCosts,session,section==='costs'?'costs':projectId,revision,endSession);
  const costCount=useScopedRead(loadUnassignedCosts,session,section==='dashboard'?'dashboard':undefined,revision,endSession);
  return {costLoad,costCount};
}

function useDeskTheme() {
  const [theme,setTheme]=useState<'light'|'dark'>('light');
  useEffect(()=>{
    if(readDisplayPreference('desk-theme')==='dark') setTheme('dark');
  },[]);
  useEffect(()=>{document.documentElement.dataset.theme=theme;},[theme]);

  function changeTheme(value:'light'|'dark') {
    setTheme(value);
    saveDisplayPreference('desk-theme',value);
  }
  return [theme,changeTheme] as const;
}

function SkipLink() {
  return <a href="#desk-main" className="skip" onClick={(event)=>{
      event.preventDefault();
      document.getElementById('desk-main')?.focus();
    }}>Zum Inhalt</a>;
}

function RefreshNotice({refreshing,onRefresh}:{refreshing:boolean;onRefresh:()=>Promise<void|boolean>}) {
  return <div className="notice actions">
    <p role="status">Die Änderung wurde gespeichert. Die Ansicht konnte nicht aktualisiert werden.</p>
    <button type="button" disabled={refreshing} onClick={()=>void onRefresh()}>
      {refreshing?'Ansicht wird aktualisiert …':'Ansicht aktualisieren'}
    </button>
  </div>;
}
