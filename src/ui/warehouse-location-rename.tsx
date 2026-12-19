import { useEffect, useRef, useState, type FormEvent } from 'react';
import { schemas } from '../server/contracts';
import { api, ApiError, type Row } from './client';
import { Field } from './field';
import { FormDialog, options, type Run } from './widgets';

type DialogSave=(action:()=>Promise<boolean>)=>Promise<boolean>;
type Problem={field:'location'|'name'|'form';message:string};

export function WarehouseLocationRename({locations,run}:{locations:Row[];run:Run}) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  if(!locations.length && !trigger) return null;

  return <>
    <button type="button" onClick={event=>setTrigger(event.currentTarget)}>Lagerort umbenennen</button>
    {trigger && <FormDialog title="Lagerort umbenennen" trigger={trigger} dismiss={()=>setTrigger(undefined)}>
      {save=><LocationRenameForm locations={locations} run={run} save={save}/>}
    </FormDialog>}
  </>;
}

function LocationRenameForm({locations,run,save}:{locations:Row[];run:Run;save:DialogSave}) {
  const [selection,setSelection]=useState<{id:string;initialName:string}>();
  const [name,setName]=useState('');
  const [saving,setSaving]=useState(false);
  const [problem,setProblem]=useState<Problem>();
  const selector=useRef<HTMLSelectElement>(null);
  const nameInput=useRef<HTMLInputElement>(null);

  useEffect(()=>{
    if(saving) return;
    if(problem?.field==='location') selector.current?.focus();
    if(problem?.field==='name') nameInput.current?.focus();
  },[problem,saving]);

  function choose(id:string) {
    const location=locations.find(row=>row.id===id);
    setSelection(location && {id,initialName:location.name});
    setName(location?.name??'');
    setProblem(undefined);
  }

  async function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if(saving) return;
    const location=locations.find(row=>row.id===selection?.id);
    if(!location || !selection) {
      setProblem({field:'location',message:'Wähle einen vorhandenen Lagerort.'});
      return;
    }
    const parsed=schemas.locations.shape.name.safeParse(name);
    if(!parsed.success) {
      setProblem({field:'name',message:'Gib einen Namen mit 1 bis 160 Zeichen ein.'});
      return;
    }
    const newName=parsed.data;
    if(newName.includes('\0') || !newName.isWellFormed()) {
      setProblem({field:'name',message:'Der Name enthält ein ungültiges Zeichen.'});
      return;
    }
    if(newName===location.name.trim() || newName===selection.initialName.trim()) {
      await save(async()=>true);
      return;
    }
    await save(async()=>{
      setSaving(true);
      setProblem(undefined);
      try {
        return await run(()=>api(`locations/${location.id}`,'PATCH',{name:newName}),'Lagerort umbenannt.',{reportInlineError:true});
      } catch(error) {
        setProblem(renameProblem(error));
        return false;
      } finally {
        setSaving(false);
      }
    });
  }

  return <form className="form-grid" onSubmit={submit} noValidate>
    <Field label="Lagerort" error={problem?.field==='location'?problem.message:undefined}>{props=><select {...props}
      ref={selector} required disabled={saving} value={selection?.id??''} onChange={event=>choose(event.currentTarget.value)}>
      <option value="">Lagerort auswählen</option>
      {options(locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
    </select>}</Field>
    <Field label="Neuer Name" error={problem?.field==='name'?problem.message:undefined}>{props=><input {...props}
      ref={nameInput} value={name} disabled={saving || !selection} required
      onChange={event=>{setName(event.currentTarget.value);setProblem(undefined);}}/>}</Field>
    {problem?.field==='form' && <p className="inline-error wide" role="alert">{problem.message}</p>}
    <div className="form-action">
      <button className="primary" disabled={saving}>{saving?'Wird gespeichert …':'Namen speichern'}</button>
    </div>
  </form>;
}

function renameProblem(error:unknown):Problem {
  if(error instanceof ApiError && error.status===409) return {field:'name',message:'Dieser Lagerortname ist bereits vergeben.'};
  if(error instanceof ApiError && error.status===400) return {field:'name',message:'Prüfe den Namen des Lagerorts.'};
  return {field:'form',message:error instanceof Error?error.message:'Der Lagerort konnte nicht umbenannt werden.'};
}
