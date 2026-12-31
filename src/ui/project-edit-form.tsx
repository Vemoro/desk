import { useId, useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { projectFieldConflictResponse, type ProjectFieldValues } from '../server/project-field-contract';
import { ApiError, calendarDate } from './client';
import { Form, formValues } from './form';
import type { ProjectFieldWriter, ProjectFieldGroup } from './project-field-write';

type FormFields=ComponentProps<typeof Form>['fields'];
type Values=Record<string,string>;
type Baseline={revision:number;values:Values;original:Values};
type DialogSave=(action:()=>Promise<boolean>)=>Promise<boolean>;

function fieldDefaults(fields:FormFields) {
  return Object.fromEntries(fields.map(field=>[field.name,String(field.value??'')]));
}

function changedFields(initial:Values,values:Values,group:ProjectFieldGroup) {
  const normalize=group==='billing' ? (value:string)=>value.trim() : (value:string)=>value;
  return Object.fromEntries(Object.entries(values)
    .filter(([field,value])=>normalize(initial[field]??'')!==normalize(value))
    .map(([field,value])=>[field,normalize(value)]));
}

function databaseValue(field:string,value:string) {
  return field==='due' && value==='' ? null : value;
}

function adoptProjectFields(form:HTMLFormElement,baseline:Baseline,conflict:ProjectFieldValues) {
  for(const [name,value] of Object.entries(conflict)) {
    const raw=value??'';
    const field=form.elements.namedItem(name);
    if(!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) continue;
    const control=field.cloneNode() as typeof field;
    control.value=raw;
    baseline.original[name]=raw;
    baseline.values[name]=control.value;
  }
}

export function ProjectEditForm({fields,group,caption,write,saveInDialog,className,originalFields}:{
  fields:FormFields;group:ProjectFieldGroup;caption:string;write:ProjectFieldWriter;saveInDialog?:DialogSave;className?:string;
  originalFields?:Values;
}) {
  const [basis,setBasis]=useState(()=>({defaults:fieldDefaults(fields),revision:0}));
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const [conflict,setConflict]=useState<ProjectFieldValues>();
  const conflictId=useId();
  const button=useRef<HTMLButtonElement>(null);
  const initial=useRef<Baseline>({revision:-1,values:{},original:{}});
  const restoreFocus=useRef<string|undefined>(undefined);

  useLayoutEffect(()=>{
    const form=button.current?.form;
    // Read the browser's values so legacy line breaks and date formatting don't create changes.
    // Showing an Activity reruns its effects without replacing the form.
    if(form && initial.current.revision!==basis.revision) {
      initial.current={revision:basis.revision,values:formValues(form),original:{...basis.defaults,...originalFields}};
    }
  },[basis,originalFields]);

  useLayoutEffect(()=>{
    const form=button.current?.form;
    if(saving || conflict || !form) return;
    const defaults=fieldDefaults(fields);
    const updated=Object.keys(defaults).some(field=>defaults[field]!==basis.defaults[field]);
    const choosing=form.querySelector('[aria-expanded="true"][role="combobox"]');
    const incompleteDate=form.querySelector<HTMLInputElement>('input[type="date"]')?.validity.badInput;
    // Keep the displayed baseline for as long as it has local edits.
    if(saved || (updated && !choosing && !incompleteDate && !Object.keys(changedFields(initial.current.values,formValues(form),group)).length)) {
      if(!saved) rememberFocus();
      setBasis({defaults,revision:basis.revision+1});
      setSaved(false);
      return;
    }
    const field=restoreFocus.current;
    restoreFocus.current=undefined;
    if(field===undefined || document.activeElement!==document.body) return;
    const target=field?form.elements.namedItem(field):button.current;
    if(target instanceof HTMLElement) target.focus({preventScroll:true});
  });

  function rememberFocus() {
    const active=document.activeElement;
    if(active===button.current) restoreFocus.current='';
    else if((active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) && active.form===button.current?.form) {
      restoreFocus.current=active.name;
    }
  }

  async function submit(values:Values) {
    const entries=Object.entries(changedFields(initial.current.values,values,group));
    const changes=Object.fromEntries(entries.map(([name,value])=>[name,databaseValue(name,value)]));
    const expected=Object.fromEntries(entries.map(([name])=>[name,databaseValue(name,initial.current.original[name]??'')]));
    const save=async()=>{
      try {
        return !entries.length || await write(group,changes,expected);
      } catch(error) {
        if(error instanceof ApiError && error.status===409) {
          const parsed=projectFieldConflictResponse.safeParse(error.data);
          if(parsed.success) {
            setConflict(parsed.data.current_fields);
            return false;
          }
        }
        if(saveInDialog) {
          const link=button.current?.form?.elements.namedItem('external_link');
          if(link instanceof HTMLInputElement) link.focus();
        }
        throw error;
      }
    };
    if(saveInDialog) return saveInDialog(save);
    if(!entries.length) return;
    rememberFocus();
    setSaving(true);
    try {
      if(await save()) setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  function adopt() {
    if(!button.current?.form || !conflict) return;
    adoptProjectFields(button.current.form,initial.current,conflict);
    setConflict(undefined);
    requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
  }

  return <Form key={basis.revision} caption={caption} fields={fields.map(field=>({...field,value:basis.defaults[field.name]}))}
    submit={submit} className={className} disabled={saving} submitButtonRef={button} revealError
    submitBlockedBy={conflict?conflictId:undefined}>
    {conflict && <ProjectConflict id={conflictId} fields={fields} current={conflict} adopt={adopt}/>}
  </Form>;
}

function ProjectConflict({id,fields,current,adopt}:{id:string;fields:FormFields;current:ProjectFieldValues;adopt:()=>void}) {
  const accept=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{accept.current?.focus();},[]);
  return <>
    <div id={id} role="alert" className="inline-error wide project-edit-conflict">
      <p>Projektfelder wurden inzwischen geändert. Dein Entwurf bleibt erhalten.</p>
      <dl>
        {fields.map(field=>{
          const value=current[field.name as keyof ProjectFieldValues];
          if(value===undefined) return null;
          const display=field.name==='due' ? value && calendarDate(value)
            : field.searchChoices?.find(choice=>choice.value===value)?.label ?? value;
          return <div key={field.name}><dt>{field.label}</dt><dd>{display || 'Leer'}</dd></div>;
        })}
      </dl>
    </div>
    <div className="wide"><button ref={accept} type="button" aria-describedby={id} onClick={adopt}>Aktuellen Stand als Grundlage verwenden</button></div>
  </>;
}
