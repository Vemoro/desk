import { useRef, useState } from 'react';
import type { CheckedManualCost, CheckedManualCostResult } from '../server/contracts';
import { api, ApiError, euros, money } from './client';
import type { ObjectOption } from './object-choice';
import { ConfirmDialog, Expand, Form, noWrite, type Run } from './widgets';

type Props = {run:Run} & ({projectId:string;projects?:never} | {projectId?:never;projects:ObjectOption[]});
type PendingCost = {
  input:CheckedManualCost;
  current:Extract<CheckedManualCostResult,{status:'confirm'}>['current'];
  refreshed?:boolean;
};

async function saveManualCost(input:CheckedManualCost,projectForm:boolean) {
  try {
    return await api<CheckedManualCostResult>('costs/manual/checked','PATCH',input);
  } catch(error) {
    if(projectForm && error instanceof ApiError && error.code==='manual_cost_assignment_conflict') {
      throw new ApiError(error.status,'Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ordne den Beleg unter Ist-Kosten zu.',error.code);
    }
    throw error;
  }
}

export function ManualCostForm({run,projectId,projects}:Props) {
  const submitButton=useRef<HTMLButtonElement>(null);
  const [pending,setPending]=useState<PendingCost>();
  const refreshed=useRef<PendingCost|undefined>(undefined);
  const projectForm=projectId!==undefined;
  const feedback=projectForm?'Ist-Kosten gespeichert.':'Beleg gespeichert.';

  function submit(fields:Record<string,string>) {
    const input={reference:fields.reference.trim(),name:fields.name.trim(),cents:money(fields.amount),
      project_id:projectId ?? (fields.project_id||null)};
    return run(async isCurrent=>{
      const result=await saveManualCost(input,projectForm);
      if(result.status==='saved') return result;
      if(isCurrent() && submitButton.current?.closest('details')?.open) {
        setPending({input,current:result.current});
      }
      return noWrite;
    },feedback,{reportInlineError:true});
  }

  const trigger=submitButton.current;
  return <>
    <Expand title={projectForm?'Ist-Kosten erfassen':'Kosten einzeln erfassen'}>
      <Form caption={projectForm?'Kosten speichern':'Beleg speichern'} submitButtonRef={submitButton} submit={submit} fields={[
        {name:'reference',label:'Belegreferenz',required:true},{name:'name',label:'Bezeichnung',required:true},
        {name:'amount',label:'Netto in Euro',required:true},
        ...(projects ? [{name:'project_id',label:'Projekt',searchChoices:projects,emptyChoiceLabel:'Ohne Zuordnung'}] : []),
      ]}/>
    </Expand>
    {pending && trigger && <ConfirmDialog key={pending.current.revision} run={run} fallbackFocus={submitButton}
      dismiss={confirmed=>{
        setPending(confirmed ? refreshed.current : undefined);
        refreshed.current=undefined;
      }} confirmation={{
        actionKey:`manual-cost:${pending.input.reference}`,title:'Beleg korrigieren',actionLabel:'Beleg korrigieren',trigger,feedback,
        description:(pending.refreshed?'Der Beleg wurde inzwischen geändert. ':'')
          +`Beleg „${pending.input.reference}“ enthält „${pending.current.name}“ mit ${euros(pending.current.cents)} netto. `
          +`Übernimm „${pending.input.name}“ mit ${euros(pending.input.cents)} netto.`,
        submit:async isCurrent=>{
          const result=await saveManualCost({...pending.input,revision:pending.current.revision},projectForm);
          if(result.status==='saved') return result;
          if(isCurrent()) refreshed.current={input:pending.input,current:result.current,refreshed:true};
          return noWrite;
        },
      }}/>}
  </>;
}
