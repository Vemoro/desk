import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { calendarDate, name } from './client';
import { Field } from './field';
import { projectTaskHash } from './project-views';
import type { Data } from './projects';
import { Panel, Pill, Table } from './widgets';

const assigneeChoices={all:'Alle',me:'Mir zugeordnet',unassigned:'Ohne Zuständigkeit'};
type Assignee=keyof typeof assigneeChoices;
const periodChoices={all:'Alle Termine',overdue:'Überfällig',today:'Heute',later:'Später',undated:'Ohne Termin'};
type Period=keyof typeof periodChoices;
const pageSize=10;

type OpenTask={task:Data['tasks'][number]; due:string|null};

export function dashboardOpenTasks(tasks:Data['tasks'],activeIds:Set<string>):OpenTask[] {
  return tasks.filter(task=>task.status!=='done' && activeIds.has(task.project_id))
    .map(task=>({task,due:task.due?.slice(0,10) || null}));
}

function matchesAssignee(assignee:string|null|undefined,filter:Assignee,accountId:string) {
  return filter==='all' || (filter==='me' ? assignee===accountId : assignee==null);
}

function matchesPeriod(due:string|null,today:string,period:Period) {
  if(period==='undated') return !due;
  if(!due) return false;
  switch(period) {
    case 'all': return true;
    case 'overdue': return due<today;
    case 'today': return due===today;
    case 'later': return due>today;
  }
}

function emptyTasks(assignee:Assignee,period:Period) {
  if(period==='undated') return assignee==='all'
    ? 'Keine offenen Aufgaben ohne Termin.' : 'Keine offenen Aufgaben ohne Termin für diese Zuständigkeit.';
  if(period!=='all') return assignee==='all'
    ? 'Keine offenen Aufgaben für diesen Zeitraum.' : 'Keine offenen Aufgaben für diese Filter.';
  return assignee==='all' ? 'Keine offenen Aufgaben mit Termin.' : 'Keine offenen Aufgaben mit Termin für diese Zuständigkeit.';
}

function taskRange(total:number,offset:number,visible:number) {
  const first=offset+1;
  const range=visible===1 ? String(first) : `${first}–${offset+visible}`;
  return `${range} von ${total} ${total===1?'Aufgabe':'Aufgaben'} angezeigt`;
}

type DashboardTasksProps={
  data:Data;
  accountId:string;
  select:(id:string)=>void;
  openTasks:OpenTask[];
  today:string;
  taskList:RefObject<HTMLDivElement|null>;
  periodField:RefObject<HTMLSelectElement|null>;
};

export function DashboardTasks({data,accountId,select,openTasks,today,taskList,periodField}:DashboardTasksProps) {
  const [assignee,setAssignee]=useState<Assignee>('all');
  const [period,setPeriod]=useState<Period>('all');
  const [page,setPage]=useState(0);
  const pager=useRef<HTMLElement>(null);
  const pagerLostFocus=useRef(false);
  const bindPager=useCallback((element:HTMLElement|null)=>{
    if(!element && pager.current?.contains(document.activeElement)) pagerLostFocus.current=true;
    pager.current=element;
  },[]);
  const matches=openTasks.filter(({task,due})=>matchesAssignee(task.assignee_id,assignee,accountId)
    && matchesPeriod(due,today,period))
    .sort((first,second)=>(first.due ?? '').localeCompare(second.due ?? '')
      || first.task.name.localeCompare(second.task.name,'de')
      || first.task.id.localeCompare(second.task.id));
  const lastPage=Math.max(0,Math.ceil(matches.length/pageSize)-1);
  const currentPage=Math.min(page,lastPage);
  if(currentPage!==page) setPage(currentPage);
  const offset=currentPage*pageSize;
  const visibleTasks=matches.slice(offset,offset+pageSize);

  useLayoutEffect(()=>{
    if(!pagerLostFocus.current) return;
    pagerLostFocus.current=false;
    if(document.activeElement===document.body) periodField.current?.focus();
  },[lastPage,periodField]);

  return <Panel title={period==='undated'?'Offene Aufgaben ohne Termin':'Fällige Aufgaben'} action={<div className="actions">
    <Field label="Aufgaben anzeigen">{props=><select {...props} value={assignee}
      onChange={event=>{setAssignee(event.currentTarget.value as Assignee);setPage(0);}}>
      {Object.entries(assigneeChoices).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>}</Field>
    <Field label="Aufgabentermine filtern">{props=><select {...props} ref={periodField} value={period}
      onChange={event=>{setPeriod(event.currentTarget.value as Period);setPage(0);}}>
      {Object.entries(periodChoices).map(([value,label])=><option key={value} value={value}>{label}</option>)}
    </select>}</Field>
  </div>}>
    <p className={matches.length ? 'panel-body subtle' : 'empty'} role="status">
      {matches.length ? taskRange(matches.length,offset,visibleTasks.length) : emptyTasks(assignee,period)}
    </p>
    {visibleTasks.length>0 && <div ref={taskList}><DashboardTaskTable {...{data,select,today,tasks:visibleTasks}}/></div>}
    {lastPage>0 && <nav ref={bindPager} className="panel-body" aria-label="Aufgabenseiten">
      <div className="actions dashboard-task-pages">
        <button type="button" aria-disabled={currentPage===0} onClick={()=>setPage(Math.max(0,currentPage-1))}>Zurück</button>
        <button type="button" aria-disabled={currentPage===lastPage}
          onClick={()=>setPage(Math.min(lastPage,currentPage+1))}>Weiter</button>
      </div>
    </nav>}
  </Panel>;
}

function DashboardTaskTable({tasks,today,data,select}:Pick<DashboardTasksProps,'today'|'data'|'select'> & {tasks:OpenTask[]}) {
  return <Table headers={['Aufgabe','Projekt','Verantwortlich','Termin']} rows={tasks.map(({task,due})=>({
    key:task.id,cells:[<a href={projectTaskHash(task.project_id,task.id)}>{task.name}</a>,
      <button className="text-button" onClick={()=>select(task.project_id)}>{name(data.projects,task.project_id)}</button>,
      name(data.users,task.assignee_id),<div className="actions">{calendarDate(due)}
        {due && due<=today && <Pill label={due<today?'Überfällig':'Heute'} tone="accent"/>}
      </div>],
  }))}/>;
}
