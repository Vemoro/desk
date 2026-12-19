import { useEffect, useId, useRef, useState, type FocusEvent } from 'react';
import { costAssignmentConflictResponse, type CostAssignmentState } from '../server/contracts';
import { api, ApiError, type Row } from './client';
import { ObjectChoice, type ObjectOption } from './object-choice';
import type { Run } from './widgets';

type AssignmentUpdate={row:Row;state:CostAssignmentState;conflict:boolean};
type OnUpdate=(update:AssignmentUpdate)=>void;

export function useCostAssignments() {
  const [updates,setUpdates]=useState<Map<string,AssignmentUpdate>>(()=>new Map());

  function record(update:AssignmentUpdate) {
    setUpdates(previous=>new Map(previous).set(update.row.id,update));
  }

  function dismiss(id:string) {
    setUpdates(previous=>{
      const current=previous.get(id);
      return current ? new Map(previous).set(id,{...current,conflict:false}) : previous;
    });
  }

  function stateFor(row:Row):CostAssignmentState {
    const update=updates.get(row.id);
    if(update?.row===row) return update.state;
    return {project_id:row.project_id??null,auto_assignment_blocked:row.auto_assignment_blocked===true};
  }

  return {stateFor,record,dismiss,conflicts:[...updates.values()].filter(update=>update.conflict),
    hasConflict:(id:string)=>updates.get(id)?.conflict===true};
}

export function assignmentLabel(state:CostAssignmentState,choices:ObjectOption[]) {
  if(state.project_id===null) return 'Ohne Zuordnung';
  return choices.find(choice=>choice.value===state.project_id)?.label ?? 'Projekt nicht verfügbar';
}

type CostProjectChoiceProps={
  row:Row; state:CostAssignmentState; choices:ObjectOption[]; run:Run; onUpdate:OnUpdate;
  onFocus?:(event:FocusEvent<HTMLInputElement>)=>void; onBlur?:(event:FocusEvent<HTMLInputElement>)=>void;
};

export function CostProjectChoice({row,state,choices,run,onUpdate,onFocus,onBlur}:CostProjectChoiceProps) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const value=state.project_id??'';

  async function select(projectId:string) {
    if(pending.current || value===projectId) return;
    pending.current=true;
    setBusy(true);
    setError('');
    let saved:CostAssignmentState|undefined;
    try {
      await run(async()=>{
        const result=await api<CostAssignmentState>('costs/'+row.id,'PATCH',{
          project_id:projectId||null,expected_assignment:state,
        });
        saved={project_id:result.project_id,auto_assignment_blocked:result.auto_assignment_blocked};
      },'Zuordnung gespeichert.',{
        reportInlineError:true,onSaved:()=>{if(saved) onUpdate({row,state:saved,conflict:false});},
      });
    } catch(problem) {
      const conflict=costAssignmentConflictResponse.safeParse(problem instanceof ApiError && problem.status===409 ? problem.data : undefined);
      if(conflict.success) {
        onUpdate({row,state:conflict.data.current_assignment,conflict:true});
        void run(async()=>{},undefined,{kind:'read'});
      } else {
        setError(problem instanceof Error?problem.message:'Die Zuordnung konnte nicht gespeichert werden.');
      }
    } finally {
      pending.current=false;
      setBusy(false);
    }
  }

  return <ObjectChoice label={`Projekt für ${row.reference}`} hideLabel value={value} choices={choices}
    emptyLabel="Ohne Zuordnung" busy={busy} error={error} onFocus={onFocus} onBlur={onBlur}
    onChoose={projectId=>void select(projectId)}/>;
}

export function CostAssignmentReview({update,row,state,choices,run,onUpdate,onDismiss}:CostProjectChoiceProps & {
  update:AssignmentUpdate;onDismiss:()=>void;
}) {
  const titleId=useId();
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{heading.current?.focus();},[update]);
  return <section className="notice" aria-labelledby={titleId}>
    <h3 id={titleId} ref={heading} tabIndex={-1}>Zuordnung für {row.reference} prüfen</h3>
    <p role="alert">Die Zuordnung wurde inzwischen geändert.</p>
    <p><strong>{assignmentLabel(state,choices)}</strong>{state.auto_assignment_blocked && ' · Automatische Zuordnung gesperrt.'}</p>
    <div className="actions">
      <CostProjectChoice row={row} state={state} choices={choices} run={run} onUpdate={onUpdate}/>
      <button type="button" onClick={onDismiss}>Hinweis schließen</button>
    </div>
  </section>;
}
