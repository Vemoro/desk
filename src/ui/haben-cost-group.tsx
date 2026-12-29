import { useEffect, useRef, useState, type RefObject } from 'react';
import type { HabenCostAssignmentGroup } from '../server/haben-cost-group-contract';
import { api, calendarDate, euros } from './client';
import { assignmentLabel } from './cost-assignments';
import { ObjectChoice, type ObjectOption } from './object-choice';
import { FormDialog, noWrite, Table, type Run } from './widgets';
import './haben-cost-group.css';

export type OpenCostGroup = { id:string; trigger:HTMLButtonElement };

export function HabenCostGroupDialog({open,projects,accountId,run,dismiss,fallback,assignmentFilter}:{
  open:OpenCostGroup; projects:ObjectOption[]; accountId:string; run:Run;
  dismiss:()=>void; fallback:RefObject<HTMLElement|null>; assignmentFilter:string;
}) {
  const endpoint='integrations/haben/costs/'+open.id+'/assignment';
  const [group,setGroup]=useState<HabenCostAssignmentGroup>();
  const [target,setTarget]=useState<string>();
  const [reload,setReload]=useState(0);
  const [error,setError]=useState('');
  const [saving,setSaving]=useState(false);
  const focusChoice=useRef<HTMLDivElement>(null);
  const focusError=useRef<HTMLParagraphElement>(null);

  useEffect(()=>{
    let active=true;
    void run(async isCurrent=>{
      const result=await api<HabenCostAssignmentGroup>(endpoint);
      if (active && isCurrent()) {
        setGroup(result);
        setTarget(value=>value ?? result.lines[0].project_id ?? '');
      }
      return noWrite;
    },undefined,{kind:'read',reportInlineError:true}).catch(problem=>{
      if (active) setError(problem instanceof Error ? problem.message : 'Buchungsgruppe konnte nicht geladen werden.');
    });
    return ()=>{active=false;};
  },[endpoint,reload]);

  useEffect(()=>{
    if (error && !saving) focusError.current?.focus();
    else if (group && !saving) focusChoice.current?.querySelector('input')?.focus();
  },[group,error,saving]);

  async function saveAssignment() {
    if (!group || target===undefined) return false;
    setSaving(true);
    try {
      return await run(()=>api(endpoint,'PATCH',{
        project_id:target || null,
        expected:group.lines.map(({id,project_id,auto_assignment_blocked})=>({id,project_id,auto_assignment_blocked})),
      },undefined,accountId),'Haben-Buchungen gemeinsam zugeordnet.',{reportInlineError:true});
    } catch (problem) {
      const message=problem instanceof Error ? problem.message : 'Die Zuordnung konnte nicht bestätigt werden.';
      setError(message);
      return false;
    } finally {
      setSaving(false);
    }
  }

  const changed=target!==undefined && group?.lines.some(row=>row.project_id!==(target || null) || row.auto_assignment_blocked!==(target===''));
  const validTarget=!target || projects.some(project=>project.value===target);
  return <FormDialog title="Haben-Buchungen gemeinsam zuordnen" trigger={open.trigger} dismiss={dismiss}
    fallbackFocus={fallback} focusFallbackAfterSave={assignmentFilter===(target ? 'unassigned' : 'assigned')}>{save=><div className="haben-cost-group">
    {!group && !error && <p role="status">Buchungsgruppe wird geladen …</p>}
    {error && <div>
      <p className="inline-error" role="alert" tabIndex={-1} ref={focusError}>{error}</p>
      <button type="button" onClick={()=>{setGroup(undefined);setError('');setReload(value=>value+1);}}>Gruppe erneut laden</button>
    </div>}
    {group && <>
      <p className="subtle">Bisher zugeordnet: <strong>{assignmentLabel(group.lines[0],projects)}</strong></p>
      <Table numeric={[3]} headers={['Buchung','Buchungsdatum','Kostenstelle','Betrag']}
        rows={group.lines.map(({id,booking})=>({key:id,cells:[
          <>{booking.reversesEntryId?'Gegenbuchung':'Aufwand'}<br/><span className="subtle">{booking.id.slice(0,8)}</span></>,
          calendarDate(booking.bookingDate),
          [booking.costCenters.kost1,booking.costCenters.kost2].filter(Boolean).join(' · ') || '–',euros(booking.amount),
        ]}))}/>
      <div ref={focusChoice}>
        <ObjectChoice label="Projekt für alle gezeigten Zeilen" value={target ?? ''} choices={projects}
          disabled={Boolean(error)} busy={saving} emptyLabel="Ohne Projekt" onChoose={setTarget}/>
      </div>
      <div className="actions">
        <button type="button" className="primary" disabled={!changed || !validTarget || Boolean(error) || saving}
          onClick={()=>void save(saveAssignment)}>{saving?'Wird gespeichert …':'Zuordnung speichern'}</button>
      </div>
    </>}
  </div>}</FormDialog>;
}
