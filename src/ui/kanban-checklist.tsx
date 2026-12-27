import { useEffect,useId,useRef,useState } from 'react';
import { api,ApiError,taskStages,type Row } from './client';
import { Field } from './field';
import { ObjectChoice,projectChoices } from './object-choice';
import { Form,FormDialog,type Run } from './widgets';

type ChecklistProps={projectId:string;accountId:string;projects:Row[];contacts:Row[];tasks:Row[];run:Run};
type Titles={source_project_id:string;cards:{id:string;name:string}[]};
const sourceChanged='kanban_checklist_source_changed';

export function sourceCards(tasks:Row[],source:string) {
  const cards=tasks.filter(task=>task.project_id===source);
  return Object.keys(taskStages).flatMap(status=>cards.filter(card=>card.status===status)
    .sort((left,right)=>(left.kanban_position ?? Infinity)-(right.kanban_position ?? Infinity)));
}

function readTitles(value:string|undefined):Titles|undefined {
  try {
    const data=JSON.parse(value ?? 'null') as Titles|null;
    if(typeof data?.source_project_id==='string' && Array.isArray(data.cards) &&
      data.cards.every(card=>typeof card?.id==='string' && typeof card.name==='string')) return data;
  } catch {}
}

function ChecklistPreview({cards}:{cards:Titles['cards']}) {
  return <div>
    <p role="status">{cards.length} {cards.length===1?'Titel wird':'Titel werden'} in „Offen“ angelegt.</p>
    {cards.length>0 && <ol className="checklist-preview" aria-label="Reihenfolge der Übernahme">
      {cards.map(card=><li key={card.id}>{card.name}</li>)}
    </ol>}
  </div>;
}

export function ChecklistOptions({cards,selected,disabled,toggle}:{cards:Row[];selected:string[];disabled:boolean;toggle:(id:string,checked:boolean)=>void}) {
  return <fieldset className="checklist-options" disabled={disabled}>
    <legend>Aufgabentitel</legend>
    {cards.map(card=><Field key={card.id} className="checkbox-label checklist-option"
      label={<>{card.name} <small>{taskStages[card.status]}</small></>}>
      {props=><input {...props} type="checkbox" checked={selected.includes(card.id)}
        onChange={event=>toggle(card.id,event.currentTarget.checked)}/>}
    </Field>)}
  </fieldset>;
}

function ChecklistForm({projectId,accountId,projects,contacts,tasks,run,save}:ChecklistProps & {
  save:(action:()=>Promise<boolean>)=>Promise<boolean>;
}) {
  const [source,setSource]=useState('');
  const [cards,setCards]=useState<Row[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [stale,setStale]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [refreshError,setRefreshError]=useState('');
  const [revision,setRevision]=useState(0);
  const [refreshedTasks,setRefreshedTasks]=useState<Row[]>();
  const sourceControl=useRef<HTMLDivElement>(null);
  const selectionHint=useId();
  const sources=projectChoices(projects.filter(project=>project.id!==projectId),contacts);
  const titles={source_project_id:source,cards:cards.filter(card=>selected.includes(card.id)).map(({id,name})=>({id,name}))};

  useEffect(()=>{
    if(revision>0) sourceControl.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  },[revision]);

  function choose(project:string,rows:Row[]) {
    setSource(project);
    setCards(sourceCards(rows,project));
    setSelected([]);
    setStale(false);
    setRefreshError('');
  }

  function toggle(id:string,checked:boolean) {
    setSelected(current=>checked ? [...current,id] : current.filter(value=>value!==id));
  }

  async function refresh() {
    setRefreshing(true);
    setRefreshError('');
    try {
      const current=await api<Row[]>('tasks/kanban');
      setRefreshedTasks(current);
      choose(source,current);
      setRevision(value=>value+1);
    } catch {
      setRefreshError('Die Vorschau konnte nicht aktualisiert werden.');
    } finally {setRefreshing(false);}
  }

  async function submit({checklist}:Record<string,string>,key?:string) {
    const input=readTitles(checklist);
    if(!input) throw new Error('Die gespeicherte Auswahl ist nicht lesbar.');
    const count=input.cards.length;
    return save(()=>run(async()=>{
      try {
        await api(`projects/${projectId}/kanban/checklist`,'POST',input,key,accountId);
      } catch(error) {
        if(error instanceof ApiError && error.code===sourceChanged) {
          setSource(input.source_project_id);
          setStale(true);
        }
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      }
    },`${count} Aufgabentitel übernommen.`,{reportInlineError:true}));
  }

  return <Form key={revision} fields={[]} caption="Ausgewählte Titel übernehmen" submit={submit} revealError
    retryScope={`kanban-checklist:${accountId}:${projectId}`} rejectionStatuses={[400,403,404,409]} definitiveRetryCodes={[sourceChanged]}
    prepare={()=>({checklist:JSON.stringify(titles)})}
    retryNote="Ein neuer Vorgang kann weitere Karten anlegen."
    submitBlockedBy={stale || titles.cards.length===0 ? selectionHint : undefined}>
    {({locked,pendingValues})=>{
      const pending=pendingValues && readTitles(pendingValues.checklist);
      return <>
      <div ref={sourceControl}>
        <ObjectChoice label="Quellprojekt" choices={sources} value={pending?.source_project_id ?? source} required
          disabled={locked || refreshing || !sources.length} onChoose={project=>choose(project,refreshedTasks ?? tasks)}/>
      </div>
      {pending ? <ChecklistPreview cards={pending.cards}/> : <>
        <p id={selectionHint} className="subtle">
          {stale ? 'Aktualisiere die Vorschau und wähle die Titel erneut aus.' :
            !sources.length ? 'Es gibt kein weiteres Projekt.' : !source ? 'Wähle ein Quellprojekt aus.' :
            !cards.length ? 'Dieses Projekt hat keine Aufgaben.' :
            'Wähle die Titel für das Zielprojekt. Beschreibungen, Termine und Zuständigkeiten bleiben im Quellprojekt.'}
        </p>
        {cards.length>0 && <ChecklistOptions cards={cards} selected={selected} toggle={toggle} disabled={locked || stale || refreshing}/>}
        {stale && <div>
          <button type="button" disabled={refreshing} onClick={()=>void refresh()}>{refreshing?'Wird geladen …':'Vorschau aktualisieren'}</button>
          {refreshError && <p role="alert" className="inline-error">{refreshError}</p>}
        </div>}
        {!stale && cards.length>0 && <ChecklistPreview cards={titles.cards}/>}
      </>}
    </>;}}
  </Form>;
}

export function KanbanChecklist(props:ChecklistProps) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  return <>
    <button type="button" onClick={event=>setTrigger(event.currentTarget)}>Aufgaben übernehmen</button>
    {trigger && <FormDialog title="Aufgaben übernehmen" trigger={trigger} dismiss={()=>setTrigger(undefined)}>
      {save=><ChecklistForm {...props} save={save}/>}
    </FormDialog>}
  </>;
}
