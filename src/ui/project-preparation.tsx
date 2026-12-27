import { useId,useState } from 'react';
import { preparationInput,type ProjectPreparation } from '../server/project-preparation-contract';
import type { Snapshot } from '../server/calculation-copy-contract';
import { api,type Row } from './client';
import { ChecklistOptions,sourceCards } from './kanban-checklist';
import { LineDescription,LineOptions,sourceLines } from './calculation-copy';
import { loadCalculationLines } from './named-list-data';
import { ObjectChoice,projectChoices } from './object-choice';

export type PreparationSources={projects:Row[];tasks:Row[];lines:Row[]};
type Entries={cards:Row[];lines:Snapshot[]};
type SourceRows=Pick<PreparationSources,'tasks'|'lines'>;

export const preparationSourceErrors=['kanban_checklist_source_changed','calculation_copy_source_changed',
  'project_preparation_source_missing'];

export function readPreparation(serialized?:string) {
  try {return preparationInput.safeParse(JSON.parse(serialized ?? 'null')).data;}
  catch {return undefined;}
}

export function useProjectPreparation(data?:PreparationSources) {
  const [source,setSource]=useState('');
  const [entries,setEntries]=useState<Entries>({cards:[],lines:[]});
  const [refreshedRows,setRefreshedRows]=useState<SourceRows>();
  const [cardIds,setCardIds]=useState<string[]>([]);
  const [lineIds,setLineIds]=useState<string[]>([]);
  const [stale,setStale]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [refreshError,setRefreshError]=useState('');
  const hintId=useId();
  const selected={
    source_project_id:source,
    cards:entries.cards.filter(card=>cardIds.includes(card.id)).map(({id,name})=>({id,name})),
    lines:entries.lines.filter(line=>lineIds.includes(line.id)),
  };
  const count=selected.cards.length+selected.lines.length;

  function choose(project:string,rows:SourceRows|undefined=refreshedRows ?? data) {
    setSource(project);
    setEntries({cards:sourceCards(rows?.tasks ?? [],project),lines:sourceLines(rows?.lines ?? [],project)});
    setCardIds([]);
    setLineIds([]);
    setStale(false);
    setRefreshError('');
  }

  function invalidate(input:ProjectPreparation) {
    setSource(input.source_project_id);
    setStale(true);
    setRefreshError('');
  }

  async function refresh() {
    if(refreshing) return;
    setRefreshing(true);
    setRefreshError('');
    try {
      const [tasks,lines]=await Promise.all([api<Row[]>('tasks/kanban'),loadCalculationLines()]);
      const current={tasks,lines};
      setRefreshedRows(current);
      choose(source,current);
    } catch {setRefreshError('Die Vorschau konnte nicht aktualisiert werden.');}
    finally {setRefreshing(false);}
  }

  return {source,entries,cardIds,lineIds,setCardIds,setLineIds,selected,count,stale,refreshing,refreshError,hintId,choose,invalidate,refresh};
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
  const {source,entries,cardIds,lineIds,setCardIds,setLineIds,count,stale,refreshing,refreshError,hintId,choose,refresh}=draft;
  const busy=locked || refreshing;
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
      <p className="subtle" id={hintId}>{stale ? 'Aktualisiere die Vorschau oder wähle ein anderes Quellprojekt.'
        : !entries.cards.length && !entries.lines.length ? 'Dieses Projekt hat keine Aufgabentitel oder Kalkulationspositionen.'
        : 'Wähle die Angaben für das neue Projekt. Aufgabentitel beginnen in „Offen“.'}</p>
      {!stale && <div className="form-grid">
        {entries.cards.length>0 && <ChecklistOptions cards={entries.cards} selected={cardIds} disabled={busy}
          toggle={(id,value)=>setCardIds(previous=>toggle(previous,id,value))}/>}
        {entries.lines.length>0 && <LineOptions lines={entries.lines} selected={lineIds} disabled={busy}
          toggle={(id,value)=>setLineIds(previous=>toggle(previous,id,value))}/>}
      </div>}
      {!stale && (entries.cards.length+entries.lines.length>0) && <p role="status" className="subtle">
        {count===1?'1 Eintrag ausgewählt.':`${count} Einträge ausgewählt.`}
      </p>}
      <button type="button" aria-disabled={busy || undefined} onClick={()=>{if(!busy) void refresh();}}>
        {refreshing?'Wird geladen …':'Vorschau aktualisieren'}
      </button>
      {refreshError && <p className="inline-error" role="alert">{refreshError}</p>}
    </>}
  </div>;
}
