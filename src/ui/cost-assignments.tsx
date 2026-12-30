import { useEffect, useId, useRef, useState, type FocusEvent, type RefObject } from 'react';
import { costAssignmentConflictResponse, type CostAssignmentState } from '../server/contracts';
import { api, ApiError, type Row } from './client';
import { ObjectChoice, type ObjectOption } from './object-choice';
import type { Run } from './widgets';

type AssignmentUpdate={row:Row;state:CostAssignmentState;conflict:boolean;restoreFocus:boolean};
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

export function useCostAssignmentFocus(fallback:RefObject<HTMLElement|null>) {
  const focused=useRef<HTMLInputElement|null>(null);

  useEffect(()=>{
    if(focused.current && !focused.current.isConnected) {
      focused.current=null;
      if(document.activeElement===document.body) fallback.current?.focus();
    }
  });

  return {
    onFocus:(event:FocusEvent<HTMLInputElement>)=>{focused.current=event.currentTarget;},
    onBlur:(event:FocusEvent<HTMLInputElement>)=>{
      if(event.relatedTarget && focused.current===event.currentTarget) focused.current=null;
    },
  };
}

export function assignmentLabel(state:CostAssignmentState,choices:ObjectOption[]) {
  if(state.project_id===null) return 'Ohne Zuordnung';
  return choices.find(choice=>choice.value===state.project_id)?.label ?? 'Projekt nicht verfügbar';
}

type CostProjectChoiceProps={
  row:Row; state:CostAssignmentState; choices:ObjectOption[]; run:Run; onUpdate:OnUpdate;
  onDismiss?:()=>void; onSavingChange?:(saving:boolean)=>void; blocked?:boolean;
  onFocus?:(event:FocusEvent<HTMLInputElement>)=>void; onBlur?:(event:FocusEvent<HTMLInputElement>)=>void;
};

export function CostProjectChoice({row,state,choices,run,onUpdate,onDismiss,onFocus,onBlur,onSavingChange,blocked}:CostProjectChoiceProps) {
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const openedAssignment=useRef(state);
  const value=state.project_id??'';

  async function select(projectId:string,input:HTMLInputElement) {
    if(blocked || pending.current || value===projectId) return;
    const expected=openedAssignment.current;
    pending.current=true;
    setBusy(true);
    onSavingChange?.(true);
    setError('');
    let saved:CostAssignmentState|undefined;
    try {
      await run(async()=>{
        const result=await api<CostAssignmentState>('costs/'+row.id,'PATCH',{
          project_id:projectId||null,expected_assignment:expected,
        });
        saved={project_id:result.project_id,auto_assignment_blocked:result.auto_assignment_blocked};
      },'Zuordnung gespeichert.',{
        reportInlineError:true,onSaved:()=>{
          if(saved) onUpdate({row,state:saved,conflict:false,restoreFocus:document.activeElement===input});
        },
      });
    } catch(problem) {
      const conflict=costAssignmentConflictResponse.safeParse(problem instanceof ApiError && problem.status===409 ? problem.data : undefined);
      if(conflict.success) {
        onUpdate({row,state:conflict.data.current_assignment,conflict:true,restoreFocus:document.activeElement===input});
        void run(async()=>{},undefined,{kind:'read'});
      } else {
        setError(problem instanceof Error?problem.message:'Die Zuordnung konnte nicht gespeichert werden.');
      }
    } finally {
      pending.current=false;
      setBusy(false);
      onSavingChange?.(false);
    }
  }

  return <>
    <ObjectChoice label={`Projekt für ${row.reference}`} hideLabel value={value} choices={choices}
      emptyLabel="Ohne Zuordnung" busy={busy} error={error}
      selectionBlockedReason={blocked?'Die Zuordnung ist verfügbar, sobald die Ist-Kosten geladen sind.':undefined} onFocus={onFocus} onBlur={onBlur}
      onOpen={()=>{openedAssignment.current=state;}}
      onChoose={(projectId,input)=>void select(projectId,input)}/>
    {onDismiss && <button type="button" disabled={busy} onClick={onDismiss}>Hinweis schließen</button>}
  </>;
}

export function CostAssignmentReview({update,row,state,choices,run,onUpdate,onDismiss,blocked}:CostProjectChoiceProps & {
  update:AssignmentUpdate;onDismiss:()=>void;
}) {
  const titleId=useId();
  const heading=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{if(update.restoreFocus) heading.current?.focus();},[update]);
  return <section className="notice" aria-labelledby={titleId}>
    <h3 id={titleId} ref={heading} tabIndex={-1}>Zuordnung für {row.reference} prüfen</h3>
    <p role="alert">Die Zuordnung wurde inzwischen geändert.</p>
    <p><strong>{assignmentLabel(state,choices)}</strong>{state.auto_assignment_blocked && ' · Automatische Zuordnung gesperrt.'}</p>
    <div className="actions">
      <CostProjectChoice row={row} state={state} choices={choices} run={run} onUpdate={onUpdate} onDismiss={onDismiss} blocked={blocked}/>
    </div>
  </section>;
}
