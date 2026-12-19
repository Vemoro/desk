import { useId, useLayoutEffect, useRef, useState } from 'react';
import { taskFieldConflictResponse, taskFieldNames, taskStatus, type TaskFieldValues } from '../server/contracts';
import { isNoteText, normalizeNotes, notesLimit } from '../text-notes';
import { ApiError, calendarDate, taskStages, type Row } from './client';
import { Form, options } from './widgets';

export type TaskFields=Required<TaskFieldValues>;
type Draft=Record<keyof TaskFields,string>;
type Patch=TaskFieldValues & {expected_fields:TaskFieldValues};
const labels={
  name:'Kartentitel',assignee_id:'Verantwortlich',due:'Fällig am',status:'Status',description:'Beschreibung',
};
const statusChoices=Object.entries(taskStages).map(([value,label])=>({value,label}));

export function taskFields(task:Row):TaskFields {
  return {name:task.name,assignee_id:task.assignee_id||null,due:task.due?.slice(0,10)||null,status:task.status,
    description:task.description??''};
}

function visibleValues(fields:TaskFields):Draft;
function visibleValues(fields:TaskFieldValues):Partial<Draft>;
function visibleValues(fields:TaskFieldValues) {
  return Object.fromEntries(Object.entries(fields).map(([field,value])=>[field,value??'']));
}

function buildPatch(values:Draft,baseline:TaskFields) {
  const desired:TaskFields={
    name:values.name.trim(),assignee_id:values.assignee_id||null,due:values.due||null,
    status:taskStatus.parse(values.status),description:normalizeNotes(values.description),
  };
  const visibleBaseline={...baseline,name:baseline.name.trim(),description:normalizeNotes(baseline.description)};
  const changed=taskFieldNames.filter(field=>desired[field]!==visibleBaseline[field]);
  if(!changed.length) return;
  const fields=Object.fromEntries(changed.map(field=>[field,desired[field]]));
  const expected_fields=Object.fromEntries(changed.map(field=>[field,baseline[field]]));
  return {...fields,expected_fields};
}

function descriptionError(value:string) {
  const text=normalizeNotes(value);
  if(!isNoteText(text)) return 'Die Beschreibung enthält ein ungültiges Zeichen.';
  if([...text].length>notesLimit) return 'Die Beschreibung darf höchstens 5.000 Zeichen umfassen.';
}

function assigneeChoices(users:Row[],draft:string,current?:string|null) {
  const active=options(users.filter(person=>!person.blocked));
  const blocked=users.filter(person=>person.blocked && (person.id===draft || person.id===current));
  return [...active,...blocked.map(person=>({value:person.id,label:`${person.name} (gesperrt)`}))];
}

function conflictValue(field:keyof TaskFields,value:string|null,users:Row[]) {
  if(!value) return 'Leer';
  if(field==='due') return calendarDate(value);
  if(field==='status') return taskStages[value];
  if(field==='assignee_id') return users.find(user=>user.id===value)?.name ?? 'Nicht mehr verfügbar';
  return value;
}

export function EditCardForm({task,users,submit}:{
  task:Row;users:Row[];submit:(patch:Patch|undefined)=>Promise<boolean>;
}) {
  const [baseline,setBaseline]=useState(()=>taskFields(task));
  const [draft,setDraft]=useState(()=>visibleValues(baseline));
  const [conflict,setConflict]=useState<TaskFieldValues>();
  const conflictId=useId();
  const useCurrent=useRef<HTMLButtonElement>(null);
  const saveButton=useRef<HTMLButtonElement>(null);
  const returnToSave=useRef(false);

  useLayoutEffect(()=>{
    if(conflict) useCurrent.current?.focus();
    else if(returnToSave.current) {
      returnToSave.current=false;
      saveButton.current?.focus();
    }
  },[conflict]);

  function adopt(keepDraft:boolean) {
    if(!conflict) return;
    setBaseline(current=>({...current,...conflict}));
    if(!keepDraft) setDraft(current=>({...current,...visibleValues(conflict)}));
    returnToSave.current=true;
    setConflict(undefined);
  }

  async function save(values:Draft) {
    const patch=buildPatch(values,baseline);
    try {
      return await submit(patch);
    } catch(error) {
      if(!(error instanceof ApiError) || error.status!==409) throw error;
      const parsed=taskFieldConflictResponse.safeParse(error.data);
      if(!parsed.success) throw error;
      setConflict(parsed.data.current_fields);
      return false;
    }
  }

  const field=(name:keyof Draft)=>({
    name,label:labels[name],value:draft[name],onChange:(value:string)=>setDraft(current=>({...current,[name]:value})),
  });
  return <Form caption="Karte speichern" fields={[
    {...field('name'),required:true},
    {...field('assignee_id'),choices:assigneeChoices(users,draft.assignee_id,baseline.assignee_id)},
    {...field('due'),type:'date'},
    {...field('status'),choices:statusChoices,required:true},
    {...field('description'),type:'textarea',validate:descriptionError},
  ]} submit={values=>save(values as Draft)} submitButtonRef={saveButton} submitBlockedBy={conflict?conflictId:undefined}>
    {conflict && <>
      <div id={conflictId} role="alert" className="inline-error wide task-edit-conflict">
        <p>Diese Kartenfelder wurden inzwischen geändert. Dein Entwurf bleibt erhalten.</p>
        <dl>{taskFieldNames.map(name=>conflict[name]!==undefined &&
          <div key={name}><dt>{labels[name]}</dt><dd>{conflictValue(name,conflict[name],users)}</dd></div>)}</dl>
      </div>
      <div className="task-edit-conflict-actions wide">
        <button ref={useCurrent} type="button" aria-describedby={conflictId} onClick={()=>adopt(false)}>Aktuelle Werte verwenden</button>
        <button type="button" onClick={()=>adopt(true)}>Entwurf behalten</button>
      </div>
    </>}
  </Form>;
}
