import { useLayoutEffect, useRef, useState, type ComponentProps } from 'react';
import { Form, formValues } from './form';
import type { ProjectFieldWriter, ProjectFieldGroup } from './project-field-write';

type FormFields=ComponentProps<typeof Form>['fields'];
type Values=Record<string,string>;
type DialogSave=(action:()=>Promise<boolean>)=>Promise<boolean>;

function fieldDefaults(fields:FormFields) {
  return Object.fromEntries(fields.map(field=>[field.name,String(field.value??'')]));
}

function changedFields(initial:Values,values:Values) {
  return Object.fromEntries(Object.entries(values).filter(([field,value])=>initial[field]!==value));
}

export function ProjectEditForm({fields,group,caption,write,saveInDialog}:{
  fields:FormFields;group:ProjectFieldGroup;caption:string;write:ProjectFieldWriter;saveInDialog?:DialogSave;
}) {
  const [basis,setBasis]=useState(()=>({defaults:fieldDefaults(fields),revision:0}));
  const [saving,setSaving]=useState(false);
  const [saved,setSaved]=useState(false);
  const button=useRef<HTMLButtonElement>(null);
  const initial=useRef<{revision:number;values:Values}>({revision:-1,values:{}});
  const restoreFocus=useRef<string|undefined>(undefined);

  useLayoutEffect(()=>{
    const form=button.current?.form;
    // Read the browser's values so legacy line breaks and date formatting don't create changes.
    // Showing an Activity reruns its effects without replacing the form.
    if(form && initial.current.revision!==basis.revision) {
      initial.current={revision:basis.revision,values:formValues(form)};
    }
  },[basis]);

  useLayoutEffect(()=>{
    const form=button.current?.form;
    if(saving || !form) return;
    const defaults=fieldDefaults(fields);
    const updated=Object.keys(defaults).some(field=>defaults[field]!==basis.defaults[field]);
    const choosing=form.querySelector('[aria-expanded="true"][role="combobox"]');
    const incompleteDate=form.querySelector<HTMLInputElement>('input[type="date"]')?.validity.badInput;
    // Keep the displayed baseline for as long as it has local edits.
    if(saved || (updated && !choosing && !incompleteDate && !Object.keys(changedFields(initial.current.values,formValues(form))).length)) {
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
    const changes:Record<string,string|null>=changedFields(initial.current.values,values);
    if(changes.due==='') changes.due=null;
    const changed=Object.keys(changes).length>0;
    if(saveInDialog) return saveInDialog(async()=>{
      try {
        return !changed || await write(group,changes);
      } catch(error) {
        const link=button.current?.form?.elements.namedItem('external_link');
        if(link instanceof HTMLInputElement) link.focus();
        throw error;
      }
    });
    if(!changed) return;
    rememberFocus();
    setSaving(true);
    try {
      if(await write(group,changes)) setSaved(true);
    } finally {
      setSaving(false);
    }
  }

  return <Form key={basis.revision} caption={caption} fields={fields.map(field=>({...field,value:basis.defaults[field.name]}))}
    submit={submit} disabled={saving} submitButtonRef={button} revealError/>;
}
