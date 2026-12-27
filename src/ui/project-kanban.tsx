import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction, type RefObject, type DragEvent, type ReactNode } from 'react';
import { api, ApiError, calendarDate, name, taskStages, type Row } from './client';
import { Icon } from './icons';
import { Form, FormDialog, hasPendingWrite, noWrite, type Run } from './widgets';
import { Field } from './field';
import { useLocalDayWithFocus } from './local-day';
import type { TaskStatus } from '../server/contracts';
import { EditCardForm, taskFields, type TaskFields } from './kanban-card-edit';
import { KanbanChecklist } from './kanban-checklist';
import { assigneeFilters, matchesAssignee, projectAssigneeChoices } from './kanban-assignee-filter';
import { downloadKanbanTasks } from './kanban-csv';
import { KanbanViewFeedback } from './kanban-filter-feedback';
import { useLinkedKanbanCard } from './kanban-linked-card';
import type { KanbanCardLink } from './project-views';

const statusChoices=Object.entries(taskStages).map(([value,label])=>({value,label}));
const columnEnd='end';
type DropPosition={status:string;beforeTaskId:string|null};
type MoveSource={id:string;status:TaskStatus};
type MoveConflict={taskId:string;message:string};
const dueFilters={all:'Alle Termine',overdue:'Überfällig',today:'Heute',undated:'Ohne Termin'};
type DueFilter=keyof typeof dueFilters;
type Filters={assignee:string;term:string;due:DueFilter;today:string};
const sortChoices={standard:'Standard',due:'Frühester Termin zuerst'};
type KanbanSort=keyof typeof sortChoices;

function matchesTitle(title:string,term:string) {
  return title.toLowerCase().includes(term);
}

function matchesDue(task:TaskFields,{due,today}:Filters) {
  const day=task.due?.slice(0,10);
  if(due==='all') return true;
  if(due==='undated') return !day;
  if(due==='today') return day===today;
  return Boolean(day && day<today && task.status!=='done');
}

function hiddenByFilter(task:TaskFields,accountId:string,filters:Filters) {
  if(!matchesTitle(task.name,filters.term)) return 'title';
  if(!matchesAssignee(task.assignee_id,accountId,filters.assignee)) return 'assignee';
  if(!matchesDue(task,filters)) return 'due';
}

function compareDue(left:Row,right:Row) {
  if(!left.due || !right.due) return Number(!left.due)-Number(!right.due);
  return left.due.slice(0,10).localeCompare(right.due.slice(0,10));
}

function filteredBoard(allTasks:Row[],projectId:string,accountId:string,filters:Filters,sort:KanbanSort) {
  const tasks=allTasks.filter(task=>task.project_id===projectId && !hiddenByFilter(taskFields(task),accountId,filters));
  const columns=Object.fromEntries(statusChoices.map(({value})=>{
    const cards=tasks.filter(task=>task.status===value)
      .sort((left,right)=>(left.kanban_position ?? Infinity)-(right.kanban_position ?? Infinity));
    if(sort==='due') cards.sort(compareDue);
    return [value,cards];
  }));
  return {tasks,columns};
}

function positionAtPointer(event:DragEvent<HTMLElement>,status:string,draggedTaskId:string):DropPosition {
  for(const card of event.currentTarget.querySelectorAll<HTMLElement>(':scope > article[data-kanban-card]')) {
    const id=card.dataset.kanbanCard;
    if(!id || id===draggedTaskId) continue;
    const bounds=card.getBoundingClientRect();
    if(event.clientY<bounds.top+bounds.height/2) return {status,beforeTaskId:id};
  }
  return {status,beforeTaskId:null};
}

function KanbanHeading({count,filters,search,sort,filterControl,searchControl,dueControl,onFilter,onSearch,onDue,onSort,onReset,checklistAction,onDownload,assigneeChoices}:{
  count:number;filters:Filters;search:string;sort:KanbanSort;filterControl:RefObject<HTMLSelectElement|null>;
  searchControl:RefObject<HTMLInputElement|null>;dueControl:RefObject<HTMLSelectElement|null>;
  onFilter:(value:string)=>void;onSearch:(value:string)=>void;onDue:(value:DueFilter)=>void;
  onSort:(value:KanbanSort)=>void;onReset:()=>void;checklistAction:ReactNode;onDownload:()=>void;assigneeChoices:ReturnType<typeof projectAssigneeChoices>;
}) {
  const canReset=Boolean(search) || filters.assignee!=='all' || filters.due!=='all';
  return <>
    <header className="kanban-heading"><div className="actions kanban-title"><h2>Aufgaben</h2>{checklistAction}
      <button type="button" disabled={!count} onClick={onDownload}>Sichtbare Aufgaben als CSV herunterladen</button>
    </div>
      <div className="actions">
        <Field label="Aufgaben suchen">{props=><input {...props} ref={searchControl} type="search" value={search}
          onChange={event=>onSearch(event.currentTarget.value)}/>}</Field>
        <button type="button" disabled={!canReset} onClick={()=>{onReset();searchControl.current?.focus();}}>Filter zurücksetzen</button>
        <Field label="Aufgaben anzeigen" className="kanban-assignee-filter">{props=><select {...props} ref={filterControl} value={filters.assignee}
          onChange={event=>onFilter(event.currentTarget.value)}>
          {Object.entries(assigneeFilters).map(([value,label])=><option key={value} value={value}>{label}</option>)}
          {!!assigneeChoices.length && <optgroup label="Teammitglieder">
            {assigneeChoices.map(({value,label})=><option key={value} value={value}>{label}</option>)}
          </optgroup>}
        </select>}</Field>
        <Field label="Aufgabentermine filtern">{props=><select {...props} ref={dueControl} value={filters.due}
          onChange={event=>onDue(event.currentTarget.value as DueFilter)}>
          {Object.entries(dueFilters).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>}</Field>
        <Field label="Aufgaben sortieren">{props=><select {...props} value={sort}
          onChange={event=>onSort(event.currentTarget.value as KanbanSort)}>
          {Object.entries(sortChoices).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>}</Field>
        <span className="subtle" role="status">{count} {count===1?'Aufgabe':'Aufgaben'}</span>
      </div>
    </header>
    <KanbanViewFeedback count={count} searchActive={Boolean(filters.term)} assigneeActive={filters.assignee!=='all'}
      dueActive={filters.due!=='all'} sortedByDue={sort==='due'}/>
  </>;
}

function MoveCardForm({task,columns,submit}:{task:Row;columns:Record<string,Row[]>;submit:(position:DropPosition)=>Promise<boolean>}) {
  const [status,setStatus]=useState<string>(task.status);
  const [before,setBefore]=useState(()=>{
    const cards=columns[task.status];
    return cards[cards.findIndex(card=>card.id===task.id)+1]?.id ?? columnEnd;
  });
  const targets=columns[status]?.filter(card=>card.id!==task.id) ?? [];

  return <Form caption="Karte verschieben" fields={[
    {name:'status',label:'Zielspalte',choices:statusChoices,required:true,value:status,onChange:value=>{
      setStatus(value);
      setBefore(columnEnd);
    }},
    {name:'before',label:'Zielposition',choices:[
      {value:columnEnd,label:'Ans Spaltenende'},...targets.map((card,index)=>({value:card.id,label:`${index+1}. Vor ${card.name}`})),
    ],required:true,value:before===columnEnd || targets.some(card=>card.id===before) ? before : '',onChange:setBefore},
  ]} submit={({status,before})=>submit({status,beforeTaskId:before===columnEnd?null:before})} revealError/>;
}

function quickAddHint(title:string,filters:Filters) {
  const hiddenByTitle=!matchesTitle(title,filters.term);
  const hiddenByAssignee=filters.assignee!=='all' && filters.assignee!=='unassigned';
  if(filters.due==='today' || filters.due==='overdue') {
    const steps=[
      hiddenByTitle ? 'leere die Suche' : '',
      hiddenByAssignee ? 'wähle bei „Aufgaben anzeigen“ „Alle“ oder „Ohne Zuständigkeit“' : '',
      'wähle bei „Aufgabentermine filtern“ „Alle Termine“ oder „Ohne Termin“',
    ].filter(Boolean);
    return `Die Karte hat keinen Termin. Damit sie erscheint, ${new Intl.ListFormat('de').format(steps)}.`;
  }
  if(hiddenByTitle && hiddenByAssignee) return 'Leere die Suche und wähle „Alle“ oder „Ohne Zuständigkeit“, damit die Karte erscheint.';
  if(hiddenByTitle) return 'Leere die Suche, damit die Karte erscheint.';
  if(hiddenByAssignee) return 'Die Karte erscheint unter „Alle“ oder „Ohne Zuständigkeit“.';
}

function AddCard({projectId,status,accountId,run,filters}:{
  projectId:string;status:string;accountId:string;run:Run;filters:Filters;
}) {
  const disclosure=useRef<HTMLDetailsElement>(null);
  const [savedTitle,setSavedTitle]=useState<string>();
  const retryScope=`tasks:${accountId}:${projectId}:${status}:create`;

  useEffect(()=>{
    if(disclosure.current && hasPendingWrite(retryScope)) disclosure.current.open=true;
  },[retryScope]);

  async function createCard({name}:Record<string,string>,key?:string) {
    setSavedTitle(undefined);
    return run(()=>api('tasks','POST',{project_id:projectId,status,name},key,accountId).catch(error=>{
      if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
      throw error;
    }),'Karte angelegt.',{reportWriteRejection:true,reportInlineError:true});
  }

  function finishCard({name}:Record<string,string>) {
    setSavedTitle(name);
    const details=disclosure.current;
    const title=details?.querySelector('input');
    if(title?.value===name) title.value='';
    if(details?.open && (details.contains(document.activeElement) || document.activeElement===document.body)) title?.focus();
  }

  return <div>
    <details className="kanban-add" ref={disclosure} onToggle={event=>{
      if(event.currentTarget.open) event.currentTarget.querySelector<HTMLElement>('input:not(:disabled),button:not(:disabled)')?.focus();
      else setSavedTitle(undefined);
    }}>
      <summary>Karte hinzufügen</summary>
      <Form className="kanban-add-form" caption="Karte anlegen" fields={[
        {name:'name',label:'Kartentitel',required:true},
      ]} submit={createCard} onConfirmed={finishCard} retryScope={retryScope} revealError rejectionStatuses={[400,403,409]}
        retryNote="Ein neuer Vorgang kann eine weitere Karte anlegen."/>
    </details>
    <div className="subtle" role="status">{savedTitle!==undefined?quickAddHint(savedTitle,filters):null}</div>
  </div>;
}

type CardFocus={taskId:string;trigger:HTMLButtonElement;move?:boolean};
type PendingCardFocus=CardFocus & {version:number;previous:TaskFields;next:TaskFields};

function editFocusFilter(task:TaskFields,pending:PendingCardFocus,accountId:string,filters:Filters) {
  const changedDeadline=task.due!==pending.previous.due || task.status!==pending.previous.status;
  return changedDeadline && !matchesDue(task,filters) ? 'due' : hiddenByFilter(task,accountId,filters);
}

function useKanbanFocus({board,filterControl,searchControl,dueControl,editing,allTasks,dataVersion,canReorder,filters,accountId}:{
  board:RefObject<HTMLDivElement|null>;filterControl:RefObject<HTMLSelectElement|null>;searchControl:RefObject<HTMLInputElement|null>;
  dueControl:RefObject<HTMLSelectElement|null>;editing:boolean;allTasks:Row[];dataVersion:number;
  canReorder:boolean;filters:Filters;accountId:string;
}) {
  const restoreFocus=useRef<CardFocus|undefined>(undefined);
  const pendingFocus=useRef<PendingCardFocus|undefined>(undefined);

  useLayoutEffect(()=>{
    if(editing) return;
    const pending=pendingFocus.current;
    const row=pending && allTasks.find(task=>task.id===pending.taskId);
    const current=row && taskFields(row);
    const refreshed=pending && dataVersion>=pending.version;
    if(refreshed) {
      pendingFocus.current=undefined;
      if(!restoreFocus.current && document.activeElement===document.body) restoreFocus.current=pending;
    }
    if(!restoreFocus.current) return;
    const {taskId,trigger,move:wasMove}=restoreFocus.current;
    const id=CSS.escape(taskId);
    const selector=wasMove ? `[data-kanban-card="${id}"] .task-move` : `[data-task-id="${id}"]`;
    const card=trigger.isConnected ? trigger : board.current?.querySelector<HTMLButtonElement>(selector);
    const controls={title:searchControl,assignee:filterControl,due:dueControl};
    const fallbackTask=!card && allTasks.find(task=>task.id===taskId);
    const hiddenBy=pending?.taskId===taskId ? editFocusFilter(current ?? pending.next,pending,accountId,filters) :
      fallbackTask && hiddenByFilter(taskFields(fallbackTask),accountId,filters);
    const filter=hiddenBy ? controls[hiddenBy] : filterControl;
    restoreFocus.current=undefined;
    (card ?? (canReorder ? board.current : filter.current))?.focus();
  },[board,filterControl,searchControl,dueControl,editing,allTasks,dataVersion,canReorder,filters,accountId]);
  return {restoreFocus,pendingFocus};
}

function kanbanMover(projectId:string,run:Run,setDragConflict:(conflict:MoveConflict|undefined)=>void) {
  return (source:MoveSource,{status,beforeTaskId}:DropPosition,inlineError=false)=>{
    setDragConflict(undefined);
    return run(async isCurrent=>{
      try {
        return await api(`projects/${projectId}/kanban/${source.id}`,'PATCH',{status,before_task_id:beforeTaskId,expected_status:source.status});
      } catch(error) {
        if(isCurrent() && error instanceof ApiError && error.status===409) {
          await run(async()=>undefined,undefined,{kind:'read'});
          if(isCurrent() && !inlineError && error.code==='kanban_source_changed') {
            setDragConflict({taskId:source.id,message:error.message});
            return noWrite;
          }
        }
        throw error;
      }
    },'Karte verschoben.',{reportInlineError:inlineError});
  };
}

function KanbanMoveNotice({message}:{message:string}) {
  const notice=useRef<HTMLParagraphElement>(null);
  useLayoutEffect(()=>{
    notice.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[message]);
  return <p ref={notice} role="alert" className="inline-error wide">{message}</p>;
}

export function ProjectKanban({projectId,accountId,tasks:allTasks,projects,contacts,dataVersion,users,run,cardLink}:{
  projectId:string;accountId:string;tasks:Row[];projects:Row[];contacts:Row[];dataVersion:number;users:Row[];run:Run;cardLink?:KanbanCardLink;
}) {
  const [assignee,setAssignee]=useState<string>('all');
  const [search,setSearch]=useState('');
  const [sort,setSort]=useState<KanbanSort>('standard');
  const [due,setDue]=useState<DueFilter>('all');
  const filterControl=useRef<HTMLSelectElement>(null);
  const searchControl=useRef<HTMLInputElement>(null);
  const dueControl=useRef<HTMLSelectElement>(null);
  const board=useRef<HTMLDivElement>(null);
  const today=useLocalDayWithFocus(board,dueControl);
  const filters={assignee,term:search.trim().toLowerCase(),due,today};
  const canReorder=sort==='standard' && assignee==='all' && !filters.term && due==='all';
  const {tasks,columns}=filteredBoard(allTasks,projectId,accountId,filters,sort);
  const [editor,setEditor]=useState<{task:Row;trigger:HTMLButtonElement;move?:boolean}>();
  const [editorLink,setEditorLink]=useState(cardLink);
  if(editorLink!==cardLink) {
    setEditorLink(cardLink);
    setEditor(undefined);
  }
  const {restoreFocus,pendingFocus}=useKanbanFocus({board,filterControl,searchControl,dueControl,
    editing:Boolean(editor),allTasks,dataVersion,canReorder,filters,accountId});
  const dragging=useRef<MoveSource|undefined>(undefined);
  const [dropPosition,setDropPosition]=useState<DropPosition>();
  const [dragConflict,setDragConflict]=useState<MoveConflict>();
  const move=kanbanMover(projectId,run,setDragConflict);
  const linkedCard=cardLink && allTasks.find(task=>task.id===cardLink.id && task.project_id===projectId);
  const clearDrop=useCallback(()=>{
    dragging.current=undefined;
    setDropPosition(undefined);
  },[]);
  const resetFilters=useCallback(()=>{
    clearDrop();
    setSearch('');
    setAssignee('all');
    setDue('all');
  },[clearDrop]);
  useLinkedKanbanCard({board,link:cardLink,hidden:Boolean(linkedCard && hiddenByFilter(taskFields(linkedCard),accountId,filters)),
    editing:Boolean(editor),reveal:resetFilters});

  function dismiss() {
    if(!editor) return;
    restoreFocus.current={taskId:editor.task.id,trigger:editor.trigger,move:editor.move};
    setEditor(undefined);
  }

  function markDrop(event:DragEvent,position:DropPosition) {
    if(!dragging.current) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect='move';
    setDropPosition(current=>current?.status===position.status && current.beforeTaskId===position.beforeTaskId?current:position);
  }

  function drop(event:DragEvent,position:DropPosition) {
    const source=dragging.current;
    if(!source) return;
    event.preventDefault();
    event.stopPropagation();
    clearDrop();
    if(canReorder && tasks.some(task=>task.id===source.id)) void move(source,position);
  }

  return <section className="project-kanban">
    <KanbanHeading count={tasks.length} filters={filters} search={search} sort={sort}
      onDownload={()=>downloadKanbanTasks(columns,users)} assigneeChoices={projectAssigneeChoices(allTasks,projectId,users,assignee)}
      checklistAction={<KanbanChecklist key={`${accountId}:${projectId}:${cardLink?.id ?? ''}`} projectId={projectId} accountId={accountId}
        projects={projects} contacts={contacts} tasks={allTasks} run={run}/>}
      filterControl={filterControl} searchControl={searchControl} dueControl={dueControl}
      onFilter={value=>{clearDrop();setAssignee(value);}}
      onSearch={value=>{clearDrop();setSearch(value);}}
      onDue={value=>{clearDrop();setDue(value);}}
      onSort={value=>{clearDrop();setSort(value);}}
      onReset={resetFilters}/>
    {cardLink && !linkedCard && <p className="notice" role="status">Diese Kanban-Karte ist in diesem Projekt nicht verfügbar.</p>}
    {dragConflict && !tasks.some(task=>task.id===dragConflict.taskId) && <KanbanMoveNotice message={dragConflict.message}/>}
    <KanbanColumns board={board} columns={columns} dropPosition={dropPosition} dragging={dragging} projectId={projectId} accountId={accountId}
      canReorder={canReorder} filters={filters} dragConflict={dragConflict} linkedCardId={linkedCard?.id}
      run={run} users={users} setEditor={setEditor} markDrop={markDrop}
      setDropPosition={setDropPosition} drop={drop} clearDrop={clearDrop}/>
    {editor && <FormDialog title={editor.move?'Karte verschieben':'Karte bearbeiten'} trigger={editor.trigger} dismiss={dismiss}>{save=>
      editor.move ? <MoveCardForm task={editor.task} columns={columns} submit={position=>save(()=>move({id:editor.task.id,status:editor.task.status},position,true))}/>
      : <EditCardForm projectId={projectId} task={editor.task} users={users} refreshBoard={()=>run(async()=>{},undefined,{kind:'read'})} submit={patch=>save(async()=>{
        if(!patch) return true;
        let saved:Row;
        return run(async()=>{saved=await api<Row>(`tasks/${editor.task.id}`,'PATCH',patch);},'Karte gespeichert.',{reportInlineError:true,onSaved:version=>{
          pendingFocus.current={taskId:editor.task.id,trigger:editor.trigger,previous:taskFields(editor.task),next:taskFields(saved),version};
        }});
      })}/>
    }</FormDialog>}
  </section>;
}

function KanbanColumns({board,columns,dropPosition,dragging,projectId,accountId,canReorder,filters,dragConflict,run,users,setEditor,markDrop,
  setDropPosition,drop,clearDrop,linkedCardId}:{
  board:RefObject<HTMLDivElement|null>; columns:Record<string,Row[]>; dropPosition?:DropPosition; dragging:RefObject<MoveSource|undefined>;
  projectId:string; accountId:string; canReorder:boolean; filters:Filters; dragConflict?:MoveConflict; linkedCardId?:string;
  run:Run; users:Row[]; setEditor:(editor:{task:Row;trigger:HTMLButtonElement;move?:boolean})=>void;
  markDrop:(event:DragEvent,position:DropPosition)=>void;
  setDropPosition:Dispatch<SetStateAction<DropPosition|undefined>>; drop:(event:DragEvent,position:DropPosition)=>void; clearDrop:()=>void;
}) {
  return <div className="board" ref={board} tabIndex={0} role="region" aria-label="Kanban">
      {statusChoices.map(({value:status,label})=>{
        const cards=columns[status];
        return <section key={status} className="board-column" aria-label={label}
          data-drop-end={dropPosition?.status===status && dropPosition.beforeTaskId===null ? '' : undefined}
          onDragOver={event=>{ if(dragging.current) markDrop(event,positionAtPointer(event,status,dragging.current.id)); }}
          onDragLeave={event=>{
            if(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
            setDropPosition(current=>current?.status===status?undefined:current);
          }} onDrop={event=>{ if(dragging.current) drop(event,positionAtPointer(event,status,dragging.current.id)); }}>
          <h3>{label} <span>{cards.length}</span></h3>
          {cards.map(task=><article key={task.id} className="task" data-kanban-card={task.id} draggable={canReorder}
            data-linked-card={task.id===linkedCardId?'':undefined}
            data-drop-before={dropPosition?.beforeTaskId===task.id?'':undefined}
            onDragStart={canReorder ? event=>{
              dragging.current={id:task.id,status:task.status};
              event.dataTransfer.effectAllowed='move';
              event.dataTransfer.setData('text/plain',task.id);
            } : undefined} onDragEnd={clearDrop}>
            <button type="button" className="task-card" data-task-id={task.id} aria-current={task.id===linkedCardId || undefined}
              onClick={event=>setEditor({task,trigger:event.currentTarget})}>
              <strong id={`kanban-title-${task.id}`}>{task.name}</strong>
              {task.assignee_id && <span className="subtle">{name(users,task.assignee_id)}</span>}
              {task.due && <span className="subtle">Fällig am {calendarDate(task.due)}</span>}
            </button>
            {canReorder && <button type="button" className="task-move" aria-label="Verschieben" aria-describedby={`kanban-title-${task.id}`}
              title="Verschieben" onClick={event=>setEditor({task,move:true,trigger:event.currentTarget})}>
              <Icon name="move"/>
            </button>}
            {dragConflict?.taskId===task.id && <KanbanMoveNotice message={dragConflict.message}/>}
          </article>)}
          <AddCard key={`${accountId}:${projectId}`} projectId={projectId} status={status} accountId={accountId} run={run} filters={filters}/>
        </section>;
      })}
    </div>;
}
