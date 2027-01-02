import { useEffect, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from 'react';
import { api, ApiError, type Row } from './client';
import { accountChangedCode } from '../write-headers';
import { observeBrowserSessionChanges, recordBrowserSessionChange } from './browser-session';
import { loadNamedList } from './named-list-data';
import { loadReservations } from './reservation-list-data';
import type { Data } from './projects';
import type { Person } from './navigation';
import { applyConfirmedProjectFields, projectFieldWriter } from './project-field-write';
import { noWrite, type Run } from './widgets';

const collections = ['contacts','projects','tasks','users','reservations','locations','items'] as const;
const initialData=Object.fromEntries(collections.map((key)=>[key,[]])) as unknown as Data;

function loadCollection(collection:typeof collections[number],expectedAccount?:string) {
  if(collection==='reservations') return loadReservations(expectedAccount);
  if(collection==='tasks' || collection==='users') return api<Row[]>(
    collection==='tasks' ? 'tasks/kanban' : collection,'GET',undefined,undefined,expectedAccount);
  return loadNamedList(collection,expectedAccount);
}

async function loadDeskCollections(expectedAccount?:string) {
  const [integrations,...result]=await Promise.all([
    api('integrations','GET',undefined,undefined,expectedAccount),
    ...collections.map(collection=>loadCollection(collection,expectedAccount)),
  ]);
  const data=Object.fromEntries(collections.map((key,index)=>[key,result[index]])) as unknown as Data;
  return {data,integrations};
}

export function useDeskData(resetUi:()=>void) {
  const [person,setPerson]=useState<Person|null>();
  const [startup,setStartup]=useState<StartupFailure>();
  const [snapshot,setSnapshot]=useState({data:initialData,version:0,requestedRead:0,appliedRead:0,failedRead:0});
  const visibleProjects=useRef<Row[]>([]);
  const [flags,setFlags]=useState({haben:false,habenCosts:false,zammad:false});
  const [notice,setNotice]=useState({message:'',error:false});
  const [refreshRequired,setRefreshRequired]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const savedVersion=useRef(0);
  const displayedSavedVersion=useRef(0);
  const loadVersion=useRef(0);
  const sessionVersion=useRef(0);
  const signInPending=useRef(false);
  const logoutPending=useRef(false);
  const startupPending=useRef<number|undefined>(undefined);
  const confirmationRequests=useRef(new Map<string,Promise<boolean>>());
  const projectFieldRequests=useRef(new Map<string,Promise<void>>());

  async function load(session:number,startupContext?:StartupContext) {
    if(session!==sessionVersion.current) return false;
    const request=++loadVersion.current;
    setSnapshot(previous=>({...previous,requestedRead:request}));
    const saved=savedVersion.current;
    const isCurrent=()=>session===sessionVersion.current && request===loadVersion.current && saved===savedVersion.current && (startupContext?.canApply() ?? true);
    try {
      const accountId=startupContext?.accountId ?? person?.id;
      const {data,integrations}=await loadDeskCollections(accountId);
      if(accountId && isCurrent()) await api<Person>('me','GET',undefined,undefined,accountId);
      if(!isCurrent()) return false;
      setFlags(integrations);
      visibleProjects.current=data.projects;
      setSnapshot({data,version:saved,requestedRead:request,appliedRead:request,failedRead:0});
      displayedSavedVersion.current=saved;
      setRefreshRequired(false);
      return true;
    } catch(error) {
      if(!isCurrent()) return false;
      setSnapshot(previous=>({...previous,failedRead:request}));
      throw error;
    }
  }

  function endSession(expectedSession=sessionVersion.current) {
    if(expectedSession!==sessionVersion.current) return false;
    sessionVersion.current++;
    confirmationRequests.current=new Map();
    projectFieldRequests.current=new Map();
    visibleProjects.current=[];
    displayedSavedVersion.current=savedVersion.current;
    setPerson(null);
    setStartup(undefined);
    setSnapshot({data:initialData,version:savedVersion.current,requestedRead:0,appliedRead:0,failedRead:0});
    resetUi();
    setFlags({haben:false,habenCosts:false,zammad:false});
    setRefreshRequired(false);
    setRefreshing(false);
    return true;
  }

  async function refreshSavedData(session:number,purpose:'after-save'|'reservation'='after-save') {
    const version=savedVersion.current;
    try {
      return await load(session);
    } catch(error) {
      if(session!==sessionVersion.current || version!==savedVersion.current) return false;
      if(error instanceof ApiError && (error.status===401 || error.code===accountChangedCode)) {
        endSession();
        const message=purpose==='reservation' ? 'Bitte erneut anmelden, um die Reservierung zu öffnen.'
          : 'Die Änderung wurde gespeichert. Bitte erneut anmelden, um die Ansicht zu aktualisieren.';
        setNotice({message,error:false});
      } else if(purpose==='after-save' || displayedSavedVersion.current!==version) {
        setRefreshRequired(true);
      }
      return false;
    }
  }

  const run=deskAction({sessionVersion,savedVersion,displayedSavedVersion,load,refreshSavedData,endSession,setNotice});

  const writeFieldsForProject=(projectId:string)=>projectFieldWriter(projectId,run,projectFieldRequests.current,
    ()=>visibleProjects.current.find(project=>project.id===projectId),(before,confirmed)=>{
      const projects=applyConfirmedProjectFields(visibleProjects.current,projectId,before,confirmed);
      if(projects===visibleProjects.current) return;
      visibleProjects.current=projects;
      setSnapshot(previous=>({...previous,data:{...previous.data,projects}}));
    },
  );
  const {signIn,logout,restore,retryStartup}=deskAuthentication({
    sessionVersion,signInPending,logoutPending,startupPending,startup,setStartup,load,endSession,setPerson,setNotice,
  });
  useEffect(()=>{void restore();},[]);
  const startupRetry=startup?.session===sessionVersion.current ? {pending:startup.pending,retry:retryStartup} : undefined;
  return {person,data:snapshot.data,dataVersion:snapshot.version,requestedRead:snapshot.requestedRead,appliedRead:snapshot.appliedRead,failedRead:snapshot.failedRead,session:sessionVersion.current,flags,notice,setNotice,refreshRequired,refreshing,
    confirmationRequests,signIn,logout,endSession,startupRetry,retryRefresh:deskRefresh(sessionVersion,setRefreshing,refreshSavedData),loadLinkedReservation:()=>refreshSavedData(sessionVersion.current,'reservation'),run,writeFieldsForProject};
}

type LoadDeskData = (session:number)=>Promise<boolean>;
type StartupFailure = {person:Person;session:number;pending:boolean};
type StartupContext = {accountId:string;canApply:()=>boolean};
type DeskNotice = {message:string;error:boolean};

function deskAction({sessionVersion,savedVersion,displayedSavedVersion,load,refreshSavedData,endSession,setNotice}:{
  sessionVersion:RefObject<number>; savedVersion:RefObject<number>; displayedSavedVersion:RefObject<number>;
  load:LoadDeskData; refreshSavedData:LoadDeskData; endSession:()=>void; setNotice:(notice:DeskNotice)=>void;
}):Run {
  return async(operation,feedback,{kind='write',reportWriteRejection,reportInlineError,onSaved}={})=>{
    const session=sessionVersion.current;
    const isCurrent=()=>session===sessionVersion.current;
    setNotice({message:'',error:false});
    try {
      const result=await operation(isCurrent);
      if(!isCurrent()) return false;
      if(result===noWrite) return true;
      if(kind==='read') {
        const refreshed=displayedSavedVersion.current===savedVersion.current
          ? await load(session)
          : await refreshSavedData(session);
        if(!refreshed) return true;
      }
    } catch(error) {
      if(!isCurrent()) return false;
      if(reportWriteRejection && error instanceof ApiError && [400,409].includes(error.status)) throw error;
      if(error instanceof ApiError && (error.status===401 || error.code===accountChangedCode)) endSession();
      else if(reportInlineError) throw error;
      setNotice({message:error instanceof Error?error.message:'Die Aktion ist fehlgeschlagen.',error:true});
      return false;
    }
    if(kind==='write') {
      savedVersion.current++;
      onSaved?.(savedVersion.current);
      if(!await refreshSavedData(session)) return true;
    }
    if(feedback && isCurrent())setNotice({message:feedback,error:false});
    return true;
  };
}

function deskRefresh(sessionVersion:RefObject<number>,setRefreshing:(refreshing:boolean)=>void,refreshSavedData:LoadDeskData) {
  return async function retryRefresh() {
    const session=sessionVersion.current;
    setRefreshing(true);
    try { await refreshSavedData(session); }
    finally { if(session===sessionVersion.current) setRefreshing(false); }
  }
}

type DeskAuthenticationOptions = {
  sessionVersion:RefObject<number>; signInPending:RefObject<boolean>; logoutPending:RefObject<boolean>;
  startupPending:RefObject<number|undefined>; startup?:StartupFailure;
  setStartup:Dispatch<SetStateAction<StartupFailure|undefined>>;
  load:(session:number,context:StartupContext)=>Promise<boolean>; endSession:()=>void;
  setPerson:(person:Person)=>void; setNotice:(notice:DeskNotice)=>void;
};

function deskStartupLoad({sessionVersion,logoutPending,load,endSession,setPerson,setNotice,setStartup}:DeskAuthenticationOptions) {
  return async function loadInitialData(person:Person,session:number,checkAccount=false) {
    const canApply=()=>session===sessionVersion.current && !logoutPending.current;
    function accountChanged() {
      if(!canApply()) return;
      endSession();
      setNotice({message:'Das angemeldete Konto hat gewechselt. Melde dich erneut an.',error:true});
    }
    const stopObserving=observeBrowserSessionChanges(accountChanged);
    try {
      if(!canApply()) return;
      if(checkAccount) await api<Person>('me','GET',undefined,undefined,person.id);
      if(!await load(session,{accountId:person.id,canApply}) || !canApply()) return;
      setPerson(person);
      setStartup(undefined);
      setNotice({message:'',error:false});
    } catch(error) {
      if(!canApply()) return;
      if(error instanceof ApiError && error.status===401) {
        endSession();
        setNotice({message:'Bitte erneut anmelden, um Desk-Daten zu laden.',error:false});
      } else if(error instanceof ApiError && error.code===accountChangedCode) accountChanged();
      else setStartup({person,session,pending:false});
    } finally {
      stopObserving();
    }
  };
}

function deskAuthentication(options:DeskAuthenticationOptions) {
  const {sessionVersion,signInPending,logoutPending,startupPending,startup,setStartup,endSession,setNotice}=options;
  const loadInitialData=deskStartupLoad(options);

  async function retryStartup() {
    const session=sessionVersion.current;
    if(!startup || startup.session!==session || startupPending.current===session || logoutPending.current) return;
    startupPending.current=session;
    setStartup({...startup,pending:true});
    try { await loadInitialData(startup.person,session,true); }
    finally {
      if(startupPending.current===session) startupPending.current=undefined;
      setStartup(previous=>previous?.session===session ? {...previous,pending:false} : previous);
    }
  }

  async function signIn(authenticate:()=>Promise<unknown>) {
    if(logoutPending.current) throw new Error('Die Abmeldung läuft noch. Versuche es gleich erneut.');
    if(signInPending.current) throw new Error('Eine Anmeldung läuft bereits.');
    signInPending.current=true;
    const session=sessionVersion.current;
    try {
      await authenticate();
      recordBrowserSessionChange();
      if(session!==sessionVersion.current) return;
      await loadInitialData(await api<Person>('me'),session);
    } finally {
      signInPending.current=false;
    }
  }

  async function logout() {
    if(logoutPending.current) return;
    logoutPending.current=true;
    const session=sessionVersion.current;
    try {
      await api('logout','POST');
      recordBrowserSessionChange();
      if(session!==sessionVersion.current) return;
      endSession();
      setNotice({message:'',error:false});
    } catch {
      if(session===sessionVersion.current) setNotice({message:'Abmelden fehlgeschlagen.',error:true});
    } finally {
      logoutPending.current=false;
    }
  }
  async function restore() {
    const session=sessionVersion.current;
    try { await loadInitialData(await api<Person>('me'),session); }
    catch(error) {
      if(session!==sessionVersion.current) return;
      endSession();
      if(!(error instanceof ApiError) || error.status!==401) setNotice({message:'Desk-Daten konnten nicht geladen werden.',error:true});
    }
  }

  return {signIn,logout,restore,retryStartup};
}
