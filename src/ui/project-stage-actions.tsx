import { useId, useState, type RefObject } from 'react';
import { missingStageReference } from '../project-references';
import { api, projectStages, type Row } from './client';
import { ConfirmDialog, type Confirmation, type Run } from './widgets';

const transitions:Record<string,string[]> = {
  inquiry:['planning','cancelled'], planning:['offered','cancelled'], offered:['planning','confirmed','cancelled'],
  confirmed:['running','cancelled'], running:['complete','cancelled'], complete:[],cancelled:[],
};

type ProjectStageActionsProps = {
  project:Row;
  run:Run;
  fallbackFocus:RefObject<HTMLHeadingElement|null>;
};

export function ProjectStageActions({project,run,fallbackFocus}:ProjectStageActionsProps) {
  const hintId=useId();
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const stages=(transitions[project.stage]??[]).map(stage=>({
    stage,reference:missingStageReference(stage,{
      offer_ref:project.offer_ref,invoice_ref:project.invoice_ref,haben_offer_id:project.haben_offer_id,
    }),
  }));

  function selectStage(stage:string,trigger:HTMLButtonElement) {
    const submit=()=>api(`projects/${project.id}/stage`,'PATCH',{stage});
    const feedback=`Projektstatus: ${projectStages[stage]}.`;
    if(stage!=='complete' && stage!=='cancelled') {
      void run(submit,feedback);
      return;
    }
    const cancelled=stage==='cancelled';
    setConfirmation({
      actionKey:`project-stage:${project.id}`,
      title:cancelled?'Projekt absagen?':'Projekt abrechnen?',
      description:`„${project.name}“ erhält den Status „${projectStages[stage]}“. Desk gibt offene Reservierungen frei. Bereits ausgegebene Geräte bleiben bis zur Rückgabe sichtbar.`,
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
