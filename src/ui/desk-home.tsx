import { Field } from './field';
import type { ReactNode } from 'react';
import { PasskeyLogin } from './passkeys';
import { OidcLogin } from './oidc-login';
import { useRef, useState } from 'react';
import { api, calendarDate, euros, isOpenProject, name, projectStages } from './client';
import type { Data } from './projects';
import type { ScopedRead } from './scoped-read';
import { Form, Panel, Pill, Table } from './widgets';
import { useLocalDayWithFocus } from './local-day';
import { DashboardTasks, dashboardOpenTasks } from './dashboard-tasks';
import { endedCheckoutsPath, useOpenCheckouts } from './warehouse-checkouts';

export function BuildInfo() {
  const [copyStatus,setCopyStatus]=useState('');
  const commit=__DESK_BUILD_COMMIT__ ? `Git-Commit ${__DESK_BUILD_COMMIT__}` : 'Stand unbekannt';
  const value=`Desk ${__DESK_VERSION__} · ${commit}`;

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopyStatus('Kopiert.');
    } catch {
      setCopyStatus('Angabe im Feld auswählen und kopieren.');
    }
  }

  return <Panel title="Desk-Version">
    <div className="panel-body">
      <Field label="Version und Git-Commit">{props=><textarea {...props} rows={2} readOnly value={value} onFocus={(event)=>event.currentTarget.select()}/>}</Field>
      <div className="actions">
        <button type="button" onClick={copy}>Kopieren</button>
        <SourceLink/>
        {copyStatus && <small role="status">{copyStatus}</small>}
      </div>
    </div>
  </Panel>;
}

function SourceLink() {
  return __DESK_SOURCE_URL__
    ? <a href={__DESK_SOURCE_URL__} target="_blank" rel="noreferrer">Desk-Quellcode</a>
    : null;
}

export function Dashboard({data,costCount,accountId,select,open}:{data:Data;costCount:ScopedRead<{count:number}>;accountId:string;select:(id:string)=>void;open:()=>void}) {
  const active=data.projects.filter(project=>isOpenProject(project.stage));
  const taskList=useRef<HTMLDivElement>(null);
  const periodField=useRef<HTMLSelectElement>(null);
  const today=useLocalDayWithFocus(taskList,periodField);
  const openTasks=dashboardOpenTasks(data.tasks,new Set(active.map(project=>project.id)));
  const overdueCount=openTasks.filter(({due})=>due && due<today).length;
  const {checkouts,now}=useOpenCheckouts(data.reservations);
  const endedCheckouts=checkouts.filter(({deadline})=>deadline<=now).length;
  const metrics=[
    ['Aktive Projekte',active.length],['Offene Aufgaben',data.tasks.filter((task)=>task.status!=='done').length],
    ['Überfällige Aufgaben',overdueCount],
    ['Feste Reservierungen',data.reservations.filter((entry)=>entry.status==='firm').length],
  ];
  return <>
    <div className="metrics dashboard-metrics">{metrics.map(([label,value])=><div className="metric" key={label}><span>{label}</span><strong>{value}</strong></div>)}
      <div className="metric"><span>Kosten ohne Zuordnung</span>
        {costCount.status==='ready' ? <strong>{costCount.value?.count}</strong>
          : costCount.status==='loading' ? <span role="status">Wird geladen …</span>
            : <><span role="status">Anzahl nicht verfügbar.</span>
              <button type="button" className="text-button" onClick={costCount.reload}>Kostenanzahl erneut laden</button></>}
      </div>
      <a className="metric dashboard-metric-link" href={`#warehouse/${endedCheckoutsPath}`}>
        <span>Offene Ausgaben ab Einsatzende</span><strong>{endedCheckouts}</strong>
      </a>
    </div>
    <Panel title="Aktive Projekte" action={<button className="primary" onClick={open}>Alle Projekte</button>}>
      <Table headers={['Projekt','Kontakt','Status','Termin']} rows={active.map((row)=>({key:row.id,cells:[
        <button className="text-button" onClick={()=>select(row.id)}>{row.name}</button>,name(data.contacts,row.contact_id),<Pill label={projectStages[row.stage]} tone="accent"/>,calendarDate(row.due),
      ]}))}/>
    </Panel>
    <DashboardTasks data={data} accountId={accountId} select={select} openTasks={openTasks}
      today={today} taskList={taskList} periodField={periodField}/>
  </>;
}


function DeskEntry({themeButton,children}:{themeButton:ReactNode;children:ReactNode}) {
  return <main className="login">
    <div className="login-box"><div className="login-brand"><img className="mark" src="/desk-bildmarke.svg" alt=""/><strong>Desk</strong>{themeButton}</div>
      {children}<SourceLink/>
    </div>
  </main>;
}

export function DeskLoading({startup,alert,themeButton,logout}:{
  startup?:{pending:boolean;retry:()=>Promise<void>};alert:ReactNode;themeButton:ReactNode;logout:()=>Promise<void>;
}) {
  if(!startup) return <main className="login"><p role="status">Desk wird geladen …</p></main>;
  return <DeskEntry themeButton={themeButton}>
    <h1>Desk-Daten laden</h1>
    <p className="notice error" role="alert">Desk-Daten konnten nicht geladen werden.</p>
    {alert}
    <div className="actions">
      <button type="button" className="primary" disabled={startup.pending} onClick={()=>void startup.retry()}>
        {startup.pending ? 'Desk-Daten werden geladen …' : 'Erneut laden'}
      </button>
      <button type="button" onClick={()=>void logout()}>Abmelden</button>
    </div>
  </DeskEntry>;
}

export function DeskLogin({alert,themeButton,signIn}:{alert:ReactNode;themeButton:ReactNode;signIn:(authenticate:()=>Promise<unknown>)=>Promise<void>}) {
  return <DeskEntry themeButton={themeButton}>
    <h1>Anmelden</h1>{alert}
    <Form caption="Anmelden" fields={[
      {name:'email',label:'E-Mail',type:'email',required:true,autoComplete:'username'},
      {name:'password',label:'Passwort',type:'password',required:true,autoComplete:'current-password'},
    ]} submit={(input)=>signIn(()=>api('login','POST',input))}/>
    <PasskeyLogin onSignIn={signIn}/>
    <OidcLogin/>
  </DeskEntry>;
}
