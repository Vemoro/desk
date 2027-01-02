import { Field } from './field';
import { CostImport } from './cost-import';
import { ListPages, useListPages } from './list-pages';
import { ListEmpty } from './list-page';
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import { api, ApiError, euros, type Row } from './client';
import type { Data } from './projects';
import type { ScopedRead } from './scoped-read';
import { CostLoadNotice } from './cost-load-notice';
import { Expand, Form, ConfirmDialog, noWrite, Panel, Pill, Table, type Confirmation, type Run } from './widgets';
import { SettingsLayout, type SettingsArea } from './settings-navigation';
import { projectChoices } from './object-choice';
import { ManualCostForm } from './manual-cost-form';
import { assignmentLabel, CostAssignmentReview, CostProjectChoice, useCostAssignmentFocus, useCostAssignments } from './cost-assignments';

import { CostReference, costSourceLabel } from './haben-cost-details';
import { HabenCostImport } from './haben-cost-import';
import { HabenCostGroupDialog, type OpenCostGroup } from './haben-cost-group';

export function Costs({data,costLoad,run,habenCosts,accountId}:{data:Data;costLoad:ScopedRead<Row[]>;run:Run;habenCosts:boolean;accountId:string}) {
  const [query,setQuery]=useState('');
  const [savingAssignments,setSavingAssignments]=useState(0);
  const [costGroup,setCostGroup]=useState<OpenCostGroup>();
  const [source,setSource]=useState('');
  const [assignment,setAssignment]=useState('');
  const searchInput=useRef<HTMLInputElement>(null);
  const assignmentFilter=useRef<HTMLSelectElement>(null);
  const assignmentFocus=useCostAssignmentFocus(assignmentFilter);
  const {stateFor,record,dismiss,conflicts,hasConflict}=useCostAssignments();
  const term=query.trim().toLowerCase();
  const costs=costLoad.value ?? [];
  const stale=costLoad.status!=='ready';
  const sources=Array.from(new Set(costs.map(row=>row.source))).sort();
  const visibleCosts=costs.filter(row=>
    (!term || [row.reference,row.name].some(value=>value.toLowerCase().includes(term)))
    && (!source || row.source===source)
    && (!assignment || Boolean(stateFor(row).project_id)===(assignment==='assigned')));
  const filterActive=Boolean(term || source || assignment);
  const {rows:pageCosts,...pages}=useListPages(visibleCosts);

  function resetFilters() {
    setQuery('');
    setSource('');
    setAssignment('');
    pages.setPage(0);
    searchInput.current?.focus();
  }

  const choices=projectChoices(data.projects,data.contacts);

  return <Panel title="Belege und Zuordnung" action={costLoad.status==='ready' && <span className="subtle" role="status">
    {visibleCosts.length} von {costs.length} {costs.length===1?'Beleg':'Belegen'}
  </span>}><div className={habenCosts?'panel-body compact-actions haben-cost-actions':'panel-body compact-actions'}>
    {habenCosts && <HabenCostImport projects={choices} run={run}/>}
    <CostImport run={run}/>
    <ManualCostForm projects={choices} run={run}/>
  </div><div className="panel-body form-grid">
    <Field label="Belege suchen">{props=><input {...props} type="search" ref={searchInput} value={query} onChange={event=>{setQuery(event.currentTarget.value);pages.setPage(0);}}/>}</Field>
    <Field label="Quelle filtern">{props=><select {...props} value={source} onChange={event=>{setSource(event.currentTarget.value);pages.setPage(0);}}>
      <option value="">Alle Quellen</option>
      {sources.map(value=><option key={value} value={value}>{costSourceLabel(value)}</option>)}
    </select>}</Field>
    <Field label="Zuordnung filtern">{props=><select {...props} ref={assignmentFilter} value={assignment} onChange={event=>{setAssignment(event.currentTarget.value);pages.setPage(0);}}>
      <option value="">Alle Belege</option><option value="assigned">Zugeordnet</option><option value="unassigned">Ohne Zuordnung</option>
    </select>}</Field>
    <button type="button" disabled={!query&&!source&&!assignment} onClick={resetFilters}>Filter zurücksetzen</button>
  </div><CostLoadNotice {...costLoad} showingPrevious={costLoad.value!==undefined}/>
  {costLoad.value!==undefined && <>{conflicts.map(update=>{
    const row=costs.find(cost=>cost.id===update.row.id)??update.row;
    return <div key={row.id} className="panel-body">
      <CostAssignmentReview update={update} row={row} state={stateFor(row)} choices={choices} run={run} blocked={stale}
        onUpdate={next=>{
          record(next);
          if(!next.conflict && next.restoreFocus) assignmentFilter.current?.focus();
        }} onDismiss={()=>{dismiss(row.id);assignmentFilter.current?.focus();}}/>
    </div>;
  })}
  <ListPages {...pages} label="Belegseiten" countLabel="Belege" fallback={assignmentFilter} savingLabel={savingAssignments>0?'Zuordnung wird gespeichert':undefined} loading={stale}/>
  {pageCosts.length ? <Table numeric={[3]} headers={['Beleg','Bezeichnung','Quelle','Netto','Kostenstelle','Projektzuordnung']} rows={pageCosts.map(row=>({key:row.id,cells:[
    <CostReference row={row} run={run}/>,row.name,costSourceLabel(row.source),euros(row.cents),
    <span className="cost-center-value">{row.cost_center?.trim() ? row.cost_center : '–'}</span>,
    row.haben_linked ? <div className="cost-group-control">
      <span>{assignmentLabel(stateFor(row),choices)}</span>
      <button type="button" disabled={stale} onClick={event=>setCostGroup({id:row.id,trigger:event.currentTarget})}>Gemeinsam zuordnen</button>
    </div> : hasConflict(row.id) ? assignmentLabel(stateFor(row),choices) : <CostProjectChoice row={row} state={stateFor(row)} choices={choices} run={run} blocked={stale} onUpdate={record}
      onSavingChange={saving=>setSavingAssignments(count=>count+(saving?1:-1))}
      {...assignmentFocus}/>,
  ]}))}/> : !stale && <ListEmpty>{filterActive?'Keine Belege für diese Filter.':'Hier erscheinen importierte oder einzeln erfasste Belege.'}</ListEmpty>}</>}
    {costGroup && <HabenCostGroupDialog open={costGroup} projects={choices} run={run}
      accountId={accountId} dismiss={()=>setCostGroup(undefined)} fallback={assignmentFilter} assignmentFilter={assignment}/>}
  </Panel>;
}

type SettingsHeading=RefObject<HTMLHeadingElement|null>;

export function Settings({data,run,flags,accountId,area,habenCheck}:{
  data:Data; run:Run; flags:{haben:boolean;zammad:boolean}; accountId:string; area?:SettingsArea; habenCheck:HabenCheck;
}) {
  const heading=useRef<HTMLHeadingElement>(null);
  const [issued,setIssued]=useState<{id:string;token:string}|null>(null);
  const [tokenRevision,setTokenRevision]=useState(0);
  const [creatingToken,setCreatingToken]=useState(false);
  function refreshTokens() {
    setTokenRevision(current=>current+1);
  }
  async function createToken(input:Record<string,string>) {
    setCreatingToken(true);
    try {
      return await run(async(isCurrent)=>{
        const result=await api<{id:string;token:string}>('tokens','POST',input);
        if(isCurrent()) setIssued(result);
      },'API-Token erzeugt.');
    } finally {
      setCreatingToken(false);
    }
  }
  return <SettingsLayout area={area} heading={heading}>
    {(area===undefined || area==='team') && <TeamSettings users={data.users} run={run} accountId={accountId}
      heading={heading} accountBlocked={refreshTokens}/>}
    {area==='api' && <ApiAccess run={run} heading={heading} issued={issued?.token} creating={creatingToken}
      createToken={createToken} tokenRevision={tokenRevision} tokenRevoked={id=>{
        setIssued(current=>current?.id===id ? null : current);
        refreshTokens();
      }}/>}
    <div hidden={area!=='integrations'}>
      <Integrations flags={flags} run={run} habenCheck={habenCheck} heading={area==='integrations'?heading:undefined}/>
    </div>
  </SettingsLayout>;
}

function ApiAccess({run,heading,issued,creating,createToken,tokenRevision,tokenRevoked}:{
  run:Run; heading:SettingsHeading; issued?:string; creating:boolean; tokenRevision:number;
  createToken:(input:Record<string,string>)=>Promise<boolean>; tokenRevoked:(id:string)=>void;
}) {
  const [tokenList,setTokenList]=useState<{status:'loading'|'failed'}|{status:'loaded';tokens:Row[]}>({status:'loading'});
  const [revocation,setRevocation]=useState<Confirmation>();
  const tokenRequest=useRef(0);
  const tokenPanel=useRef<HTMLElement>(null);
  const retryTokenButton=useRef<HTMLButtonElement>(null);
  const returnTokenFocus=useRef(false);
  async function refresh(){
    const request=++tokenRequest.current;
    setTokenList({status:'loading'});
    try {
      const tokens=await api<Row[]>('tokens');
      if(request===tokenRequest.current) setTokenList({status:'loaded',tokens});
    } catch {
      if(request===tokenRequest.current) setTokenList({status:'failed'});
    }
  }
  useEffect(()=>{
    void refresh();
    return ()=>{tokenRequest.current++;};
  },[issued,tokenRevision]);
  useEffect(()=>{
    if(tokenList.status==='loading' || !returnTokenFocus.current) return;
    returnTokenFocus.current=false;
    if(document.activeElement===document.body) {
      (tokenList.status==='failed'?retryTokenButton.current:tokenPanel.current)?.focus();
    }
  },[tokenList.status]);
  return <>
    <Panel title="API-Zugriff" headingRef={heading} focusRef={tokenPanel}
      action={<a href="/api/v1/openapi.json" target="_blank" rel="noreferrer">OpenAPI</a>}><div className="panel-body">
      <Expand title="API-Token erzeugen"><Form caption="Token erzeugen" disabled={creating} fields={[
        {name:'label',label:'Name',required:true},{name:'scope',label:'Berechtigung',choices:[{value:'read',label:'Lesen'},{value:'write',label:'Lesen und schreiben'}],required:true},
      ]} submit={createToken}/></Expand>
      {issued&&<Field label="Token jetzt kopieren">{props=><input {...props} value={issued} readOnly onFocus={(e)=>e.target.select()}/>}</Field>}
    </div>
    {tokenList.status==='loading'&&<p className="empty" role="status">API-Token werden geladen …</p>}
    {tokenList.status==='failed'&&<div className="panel-body">
      <p className="inline-error" role="alert">Die API-Token konnten nicht geladen werden.</p>
      <button type="button" ref={retryTokenButton} onClick={(event)=>{
        returnTokenFocus.current=document.activeElement===event.currentTarget;
        void refresh();
      }}>Erneut laden</button>
    </div>}
    {tokenList.status==='loaded'&&(tokenList.tokens.length
      ? <Table headers={['Name','Berechtigung','Aktion']} rows={tokenList.tokens.map((row)=>({key:row.id,cells:[row.label,row.scope==='read'?'Lesen':'Lesen und schreiben',
        <button type="button" className="danger" onClick={event=>setRevocation({
          actionKey:"token-revoke:"+row.id,title:"API-Token widerrufen",actionLabel:"Token widerrufen",danger:true,
          description:"Der Token „"+row.label+"“ wird ungültig. Anbindungen mit diesem Token brauchen einen neuen Token.",
          trigger:event.currentTarget,
          submit:async isCurrent=>{
            await api("tokens/"+row.id,"DELETE");
            if(isCurrent()) tokenRevoked(row.id);
          },feedback:"Token widerrufen.",
        })}>Widerrufen</button>,
      ]}))}/>
      : <p className="empty" role="status">Keine API-Token erstellt.</p>)}
    </Panel>
    {revocation && <ConfirmDialog confirmation={revocation} run={run} dismiss={()=>setRevocation(undefined)} fallbackFocus={tokenPanel}/>}
  </>;
}

type HabenCheckNotice={message:string;error:boolean};
type HabenCheck={pending:boolean;notice?:HabenCheckNotice;start:()=>Promise<void>};

export function useHabenContactCheck(run:Run,session:number):HabenCheck {
  const inFlight=useRef<number|undefined>(undefined);
  const [state,setState]=useState<{session:number;pending:boolean;notice?:HabenCheckNotice}>();
  const current=state?.session===session ? state : undefined;
  function show(notice:HabenCheckNotice) {
    setState(previous=>previous?.session===session ? {...previous,notice} : previous);
  }
  async function start() {
    if(inFlight.current===session) return;
    inFlight.current=session;
    setState({session,pending:true});
    try {
      await run(async isCurrent=>{
        const {origin}=await api<{origin:string}>('integrations/haben/check','POST',{});
        if(isCurrent()) show({message:`Kontaktzugriff auf ${origin} bestätigt.`,error:false});
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(error) {
      show({message:error instanceof ApiError ? error.message : 'Desk ist nicht erreichbar. Starte die Prüfung erneut.',error:true});
    } finally {
      if(inFlight.current===session) inFlight.current=undefined;
      setState(previous=>previous?.session===session ? {...previous,pending:false} : previous);
    }
  }
  return {pending:current?.pending ?? false,notice:current?.notice,start};
}

function HabenContactCheck({check}:{check:HabenCheck}) {
  const noticeId=useId();
  return <div className="panel-body">
    <div className="form-action"><button type="button" className="primary" disabled={check.pending}
      onClick={()=>void check.start()} aria-describedby={check.notice?.error ? noticeId : undefined}>
      {check.pending ? 'Kontaktzugriff wird geprüft …' : 'Haben-Kontaktzugriff prüfen'}
    </button></div>
    {check.notice && <p id={noticeId} className={check.notice.error?'haben-check-notice inline-error':'haben-check-notice'}
      role={check.notice.error?'alert':'status'}>{check.notice.message}</p>}
  </div>;
}

function Integrations({flags,run,heading,habenCheck}:{flags:{haben:boolean;zammad:boolean};run:Run;heading?:SettingsHeading;habenCheck:HabenCheck}) {
  const [checkedTicket,setCheckedTicket]=useState<number>();
  return <Panel title="Integrationen" headingRef={heading}><div className="panel-body actions">
      <Pill label={flags.haben?'Haben konfiguriert':'Haben optional'} tone={flags.haben?'accent':'neutral'}/>
      <Pill label={flags.zammad?'Zammad eingerichtet':'Zammad optional'} tone={flags.zammad?'accent':'neutral'}/>
    </div><HabenContactCheck check={habenCheck}/><div className="panel-body">
      <Form caption="Zammad-Verbindung prüfen" busyCaption="Wird geprüft …" fields={[
        {name:'id',label:'Zammad-Ticket-ID',type:'number',min:1,max:2_147_483_647,required:true},
      ]} submit={({id})=>run(async(isCurrent)=>{
        const ticket=Number(id);
        setCheckedTicket(undefined);
        await api('integrations/zammad/check','POST',{id:ticket});
        if(isCurrent()) setCheckedTicket(ticket);
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true})}/>
      {checkedTicket!==undefined && <p role="status">Ticket {checkedTicket} und sein Verlauf sind erreichbar.</p>}
    </div></Panel>;
}

function TeamSettings({users,run,accountId,heading,accountBlocked}:{
  users:Row[];run:Run;accountId:string;heading:SettingsHeading;accountBlocked:()=>void;
}) {
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const teamPanel=useRef<HTMLElement>(null);

  function saveAccess(row:Row,blocked:boolean) {
    return api("users/"+row.id+"/access","PATCH",{blocked});
  }

  return <>
    <Panel title="Team" headingRef={heading} focusRef={teamPanel}><div className="panel-body"><Expand title="Konto anlegen"><Form caption="Konto speichern" fields={[
      {name:'name',label:'Name',required:true},{name:'email',label:'E-Mail',type:'email',required:true},
      {name:'password',label:'Passwort',hint:'Mindestens 12 Zeichen',minLength:12,maxLength:200,type:'password',required:true,autoComplete:'new-password'},
      {name:'role',label:'Rolle',choices:[{value:'member',label:'Mitarbeit'},{value:'admin',label:'Administration'}],required:true},
    ]} submit={(input)=>run(()=>api('users','POST',input),'Konto angelegt.')}/></Expand></div>
    <Table headers={['Name','Rolle','Zugang','Aktion']} rows={users.map((row)=>({key:row.id,cells:[
      row.name,row.role==='admin'?'Administration':'Mitarbeit',row.blocked?'Gesperrt':'Aktiv',
      <button type="button" className={row.blocked?undefined:"danger"} onClick={event=>{
        if(row.blocked) {
          void run(()=>saveAccess(row,false),"Konto freigegeben.");
          return;
        }
        setConfirmation({
          actionKey:"access-block:"+row.id,title:"Konto sperren",actionLabel:"Konto sperren",danger:true,
          description:"Desk widerruft die Sitzungen und API-Tokens für „"+row.name+"“. Projektzuordnungen bleiben erhalten."
            +(row.id===accountId?" Du wirst abgemeldet.":""),
          trigger:event.currentTarget,submit:async(isCurrent)=>{
            const result=await saveAccess(row,true);
            if(isCurrent()) accountBlocked();
            return result;
          },feedback:"Konto gesperrt.",
        });
      }}>{row.blocked?"Konto freigeben":"Konto sperren"}</button>,
    ]}))}/></Panel>
    {confirmation && <ConfirmDialog confirmation={confirmation} run={run} dismiss={()=>setConfirmation(undefined)} fallbackFocus={teamPanel}/>}
  </>;
}
