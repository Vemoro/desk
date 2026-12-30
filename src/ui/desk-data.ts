import { useEffect, useRef, useState, type RefObject } from 'react';
import { api, ApiError, type Row } from './client';
import { observeBrowserSessionChanges, recordBrowserSessionChange } from './browser-session';
import { loadCursorList } from './cursor-list-data';
import { loadCalculationLines, loadNamedList } from './named-list-data';
import { loadReservations } from './reservation-list-data';
import type { Data } from './projects';
import type { Person } from './navigation';
import { applyConfirmedProjectFields, projectFieldWriter } from './project-field-write';
import { noWrite, type Run } from './widgets';

const collections = ['contacts','projects','tasks','users','lines','reservations','locations','items','movements','stock'] as const;
const initialData=Object.fromEntries(collections.map((key)=>[key,[]])) as unknown as Data;

function loadCollection(collection:typeof collections[number]) {
  if(collection==='lines') return loadCalculationLines();
  if(collection==='reservations') return loadReservations();
  if(collection==='movements') return loadCursorList<Row>('movements','Lagerbewegungen',undefined,'server');
  if(collection==='tasks') return api<Row[]>('tasks/kanban');
  if(collection==='users' || collection==='stock') return api<Row[]>(collection);
  return loadNamedList(collection);
}

async function loadDeskCollections() {
  const [integrations,...result]=await Promise.all([api('integrations'),...collections.map(loadCollection)]);
  const data=Object.fromEntries(collections.map((key,index)=>[key,result[index]])) as unknown as Data;
  return {data,integrations};
}

export function useDeskData(resetUi:()=>void) {
  const [person,setPerson]=useState<Person|null>();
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
  const confirmationRequests=useRef(new Map<string,Promise<boolean>>());
  const projectFieldRequests=useRef(new Map<string,Promise<void>>());

  async function load(session:number) {
    if(session!==sessionVersion.current) return false;
    const request=++loadVersion.current;
    setSnapshot(previous=>({...previous,requestedRead:request}));
    const saved=savedVersion.current;
    const isCurrent=()=>session===sessionVersion.current && request===loadVersion.current && saved===savedVersion.current;
    try {
      const {data,integrations}=await loadDeskCollections();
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
    if(expectedSession!==sessionVersion.current) return;
    sessionVersion.current++;
    confirmationRequests.current=new Map();
    projectFieldRequests.current=new Map();
    visibleProjects.current=[];
    displayedSavedVersion.current=savedVersion.current;
    setPerson(null);
    setSnapshot({data:initialData,version:savedVersion.current,requestedRead:0,appliedRead:0,failedRead:0});
    resetUi();
    setFlags({haben:false,habenCosts:false,zammad:false});
    setRefreshRequired(false);
    setRefreshing(false);
  }

  async function refreshSavedData(session:number,purpose:'after-save'|'reservation'='after-save') {
    const version=savedVersion.current;
    try {
      return await load(session);
    } catch(error) {
      if(session!==sessionVersion.current || version!==savedVersion.current) return false;
      if(error instanceof ApiError && error.status===401) {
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
  const {signIn,logout,restore}=deskAuthentication({sessionVersion,signInPending,logoutPending,load,endSession,setPerson,setNotice});
  useEffect(()=>{void restore(); return observeBrowserSessionChanges(()=>endSession());},[]);
  return {person,data:snapshot.data,dataVersion:snapshot.version,costRevision:snapshot.requestedRead,appliedRead:snapshot.appliedRead,failedRead:snapshot.failedRead,session:sessionVersion.current,flags,notice,setNotice,refreshRequired,refreshing,
    confirmationRequests,signIn,logout,endSession,retryRefresh:deskRefresh(sessionVersion,setRefreshing,refreshSavedData),loadLinkedReservation:()=>refreshSavedData(sessionVersion.current,'reservation'),run,writeFieldsForProject};
}

type LoadDeskData = (session:number)=>Promise<boolean>;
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
      if(error instanceof ApiError && error.status===401) endSession();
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

function deskAuthentication({sessionVersion,signInPending,logoutPending,load,endSession,setPerson,setNotice}:{
  sessionVersion:RefObject<number>; signInPending:RefObject<boolean>; logoutPending:RefObject<boolean>;
  load:LoadDeskData; endSession:()=>void; setPerson:(person:Person)=>void; setNotice:(notice:DeskNotice)=>void;
}) {
  async function signIn(authenticate:()=>Promise<unknown>) {
    if(logoutPending.current) throw new Error('Die Abmeldung läuft noch. Versuche es gleich erneut.');
    if(signInPending.current) throw new Error('Eine Anmeldung läuft bereits.');
    signInPending.current=true;
    const session=sessionVersion.current;
    try {
      await authenticate();
      recordBrowserSessionChange();
      if(session!==sessionVersion.current) return;
      const current=await api<Person>('me');
      if(await load(session)) {
        setPerson(current);
        setNotice({message:'',error:false});
      }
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
    try {const current=await api<Person>('me'); if(await load(session)) setPerson(current);}
    catch(error) {
      if(session!==sessionVersion.current) return;
      endSession();
      if(!(error instanceof ApiError) || error.status!==401) setNotice({message:'Desk-Daten konnten nicht geladen werden.',error:true});
    }
  }

  return {signIn,logout,restore};
}
