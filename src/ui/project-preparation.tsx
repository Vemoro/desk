import { useEffect,useId,useState } from 'react';
import { preparationInput,type ProjectPreparation } from '../server/project-preparation-contract';
import { api,type Row } from './client';
import { ChecklistOptions,sourceCards } from './kanban-checklist';
import { LineDescription,LineOptions,sourceLines } from './calculation-copy';
import { useCalculationLines,type CalculationSession } from './calculation-read';
import { useScopedRead } from './scoped-read';
import { ObjectChoice,projectChoices } from './object-choice';

export type PreparationSources={projects:Row[];tasks:Row[];access:CalculationSession};

function loadPreparationTasks(signal:AbortSignal) {
  return api<Row[]>('tasks/kanban','GET',undefined,undefined,undefined,signal);
}

export const preparationSourceErrors=['kanban_checklist_source_changed','calculation_copy_source_changed',
  'project_preparation_source_missing'];

export function readPreparation(serialized?:string) {
  try {return preparationInput.safeParse(JSON.parse(serialized ?? 'null')).data;}
  catch {return undefined;}
}

export function useProjectPreparation(data?:PreparationSources) {
  const [source,setSource]=useState('');
  const [cards,setCards]=useState<Row[]>([]);
  const [cardIds,setCardIds]=useState<string[]>([]);
  const [lineIds,setLineIds]=useState<string[]>([]);
  const [stale,setStale]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [taskError,setTaskError]=useState(false);
  const hintId=useId();
  const lineRead=useCalculationLines(source || undefined,data?.access);
  const taskRead=useScopedRead(loadPreparationTasks,data?.access.session,refreshing ? source : undefined,0,
    session=>data?.access.endSession(session));
  const lines=sourceLines(lineRead.value ?? [],source);
  const entries={cards,lines};
  const selected={
    source_project_id:source,
    cards:cards.filter(card=>cardIds.includes(card.id)).map(({id,name})=>({id,name})),
    lines:lines.filter(line=>lineIds.includes(line.id)),
  };
  const count=selected.cards.length+selected.lines.length;
  const linesUnavailable=lineRead.status!=='ready';
  const missingCards=selected.cards.length<cardIds.length;
  const missingLines=!linesUnavailable && selected.lines.length<lineIds.length;

  useEffect(()=>{
    if(!refreshing || taskRead.status==='loading' || lineRead.status==='loading') return;
    setRefreshing(false);
    setTaskError(taskRead.status==='error');
    if(taskRead.status==='ready' && lineRead.status==='ready') {
      setCards(sourceCards(taskRead.value ?? [],source));
      if(stale) {
        setCardIds([]);
        setLineIds([]);
        setStale(false);
      }
    }
  },[refreshing,taskRead.status,taskRead.value,lineRead.status,source,stale]);

  function choose(project:string) {
    setSource(project);
    setCards(sourceCards(data?.tasks ?? [],project));
    setCardIds([]);
    setLineIds([]);
    setStale(false);
    setRefreshing(false);
    setTaskError(false);
  }

  function invalidate(input:ProjectPreparation) {
    setSource(input.source_project_id);
    setStale(true);
    setTaskError(false);
  }

  function refresh() {
    if(refreshing || !source) return;
    if(stale || lineRead.status==='ready' || taskError) {
      setRefreshing(true);
      taskRead.reload();
    }
    lineRead.reload();
  }

  function discardMissing() {
    if(missingCards) setCardIds(selected.cards.map(card=>card.id));
    if(missingLines) setLineIds(selected.lines.map(line=>line.id));
  }

  return {source,entries,cardIds,lineIds,setCardIds,setLineIds,selected,count,stale,refreshing,taskError,lineRead,linesUnavailable,missingCards,missingLines,discardMissing,hintId,choose,invalidate,refresh};
}

function toggle(ids:string[],id:string,checked:boolean) {
  return checked ? [...ids,id] : ids.filter(value=>value!==id);
}

function HeldPreparation({selection}:{selection:ProjectPreparation}) {
  return <ul className="checklist-preview" aria-label="Angaben im offenen Sendeversuch">
    {selection.cards?.map(card=><li key={'card:'+card.id}>{card.name}</li>)}
    {selection.lines?.map(line=><li key={'line:'+line.id} className="checklist-option"><LineDescription line={line}/></li>)}
  </ul>;
}

export function ProjectPreparationOptions({draft,projects,contacts,locked,pending}:{draft:ReturnType<typeof useProjectPreparation>;
  projects:Row[];contacts:Row[];locked:boolean;pending?:ProjectPreparation;
}) {
  const {source,entries,cardIds,lineIds,setCardIds,setLineIds,count,stale,refreshing,taskError,lineRead,linesUnavailable,missingCards,missingLines,discardMissing,hintId,choose,refresh}=draft;
  const busy=locked || refreshing;
  const missing=missingCards || missingLines;
  const choices=projectChoices(projects,contacts);
  const displayedSource=pending?.source_project_id ?? source;
  if(!choices.length && !displayedSource) return null;

  return <div className="wide project-preparation">
    <div className="filter">
      <ObjectChoice label="Quellprojekt" choices={choices} value={displayedSource} disabled={busy}
        hint={source || pending ? undefined : 'Optional Aufgaben und Kalkulationspositionen aus einem früheren Projekt übernehmen.'}
        emptyLabel="Ohne Quellprojekt" onChoose={value=>choose(value)}/>
    </div>
    {pending ? <HeldPreparation selection={pending}/> : source && <>
      <p className="subtle" id={hintId} role={missing && !stale ? "alert" : undefined}>{stale ? 'Aktualisiere die Vorschau oder wähle ein anderes Quellprojekt.'
        : missingCards ? 'Ausgewählte Aufgabentitel oder Positionen fehlen in der aktualisierten Vorschau.'
        : missingLines ? 'Ausgewählte Positionen fehlen in der aktualisierten Vorschau.'
        : !linesUnavailable && !entries.cards.length && !entries.lines.length ? 'Dieses Projekt hat keine Aufgabentitel oder Kalkulationspositionen.'
        : 'Wähle die Angaben für das neue Projekt. Aufgabentitel beginnen in „Offen“.'}</p>
      {missing && !stale && <button type="button" disabled={busy} onClick={discardMissing}>
        {missingCards?'Fehlende Einträge aus Auswahl entfernen':'Fehlende Positionen aus Auswahl entfernen'}
      </button>}
      {!stale && <div className="form-grid">
        {entries.cards.length>0 && <ChecklistOptions cards={entries.cards} selected={cardIds} disabled={busy}
          toggle={(id,value)=>setCardIds(previous=>toggle(previous,id,value))}/>}
        {entries.lines.length>0 && <LineOptions lines={entries.lines} selected={lineIds} disabled={busy || linesUnavailable}
          toggle={(id,value)=>setLineIds(previous=>toggle(previous,id,value))}/>}
      </div>}
      {!stale && (entries.cards.length+entries.lines.length>0) && <p role="status" className="subtle">
        {count===1?'1 Eintrag ausgewählt.':`${count} Einträge ausgewählt.`}
      </p>}
      <button type="button" aria-disabled={busy || lineRead.status==='loading' || undefined}
        onClick={()=>{if(!busy && lineRead.status!=='loading') refresh();}}>
        {refreshing || lineRead.status==='loading'?'Wird geladen …':'Vorschau aktualisieren'}
      </button>
      {lineRead.status==='loading' && <p className="subtle" role="status">Kalkulationspositionen werden geladen …</p>}
      {(taskError || lineRead.status==='error') && <p className="inline-error" role="alert">Die Vorschau konnte nicht aktualisiert werden.</p>}
    </>}
  </div>;
}
