import { useId, useState, type RefObject } from 'react';
import { missingStageReference } from '../project-references';
import { api, ApiError, projectStages, type Row } from './client';
import { ConfirmDialog, type Confirmation, type Run } from './widgets';

const transitions:Record<string,string[]> = {
  inquiry:['planning','cancelled'], planning:['offered','cancelled'], offered:['planning','confirmed','cancelled'],
  confirmed:['running','cancelled'], running:['complete','cancelled'], complete:[],cancelled:[],
};

type ProjectStageActionsProps = {
  project:Row;
  openTaskCount:number;
  run:Run;
  fallbackFocus:RefObject<HTMLHeadingElement|null>;
};

export function ProjectStageActions({project,openTaskCount,run,fallbackFocus}:ProjectStageActionsProps) {
  const hintId=useId();
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const stages=(transitions[project.stage]??[]).map(stage=>({
    stage,reference:missingStageReference(stage,{
      offer_ref:project.offer_ref,invoice_ref:project.invoice_ref,haben_offer_id:project.haben_offer_id,
    }),
  }));

  function selectStage(stage:string,trigger:HTMLButtonElement) {
    const expectedStage=project.stage;
    const submit=async(isCurrent:()=>boolean)=>{
      try {
        return await api(`projects/${project.id}/stage`,'PATCH',{stage,expected_stage:expectedStage});
      } catch(error) {
        if(!(error instanceof ApiError) || error.code!=='project_stage_conflict' || !isCurrent()) throw error;
        const current=(error.data as {current_stage?:string} | undefined)?.current_stage;
        const label=current && Object.hasOwn(projectStages,current) ? projectStages[current] : undefined;
        await run(async()=>{},undefined,{kind:'read'});
        throw new Error(label ? `Der Projektstatus ist inzwischen „${label}“. Prüfe den Auftrag erneut.` : error.message);
      }
    };
    const feedback=`Projektstatus: ${projectStages[stage]}.`;
    if(stage!=='complete' && stage!=='cancelled') {
      void run(submit,feedback);
      return;
    }
    const cancelled=stage==='cancelled';
    const taskNotice=openTaskCount===1?'Für dieses Projekt ist 1 Aufgabe offen.':`Für dieses Projekt sind ${openTaskCount} Aufgaben offen.`;
    setConfirmation({
      actionKey:`project-stage:${project.id}`,
      title:cancelled?'Projekt absagen?':'Projekt abrechnen?',
      description:`„${project.name}“ erhält den Status „${projectStages[stage]}“. Desk gibt offene Reservierungen frei. Bereits ausgegebene Geräte bleiben bis zur Rückgabe sichtbar.`,
      detail:openTaskCount ? `${taskNotice} Die Karten bleiben im Kanban. Offene Aufgaben dieses Projekts mit Termin fallen danach aus „Fällige Aufgaben“ in der Übersicht.` : undefined,
      actionLabel:cancelled?'Absage bestätigen':'Abrechnung bestätigen',
      danger:true,
      trigger,
      submit,
      feedback,
    });
  }

  return <>
    {stages.map(({stage,reference})=>reference && <p key={stage} id={`${hintId}-${stage}`} className="subtle">
      Für „{projectStages[stage]}“ zuerst das Feld „{reference}“ speichern.
    </p>)}
    <div className="actions stage-actions">
      {stages.map(({stage,reference})=><button key={stage} type="button" disabled={Boolean(reference)}
        aria-describedby={reference?`${hintId}-${stage}`:undefined}
        onClick={event=>selectStage(stage,event.currentTarget)}>{projectStages[stage]}</button>)}
    </div>
    {confirmation && <ConfirmDialog confirmation={confirmation} run={run}
      dismiss={()=>setConfirmation(undefined)} fallbackFocus={fallbackFocus}/>}
  </>;
}
