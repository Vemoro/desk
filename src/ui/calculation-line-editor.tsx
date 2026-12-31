import { useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { calculationFieldsConflictResponse, type CalculationFieldValues } from '../server/calculation-field-contract';
import { api, ApiError, euros, money } from './client';
import { Form } from './form';
import type { Run } from './widgets';

const lineColumns={kind:'kind',name:'name',quantity:'quantity',unit:'unit_cents'} as const;
const fieldLabels={kind:'Art',name:'Position',quantity:'Menge',unit:'Einzelpreis netto in Euro'} as const;
type LineField=keyof typeof lineColumns;
type LineColumn=(typeof lineColumns)[LineField];
type LineValue=string|number;
type Line={id:string;kind:string;name:string;quantity:number;unit_cents:number};
type Draft=Partial<Record<LineField,{value:string;initial:LineValue;adopted?:boolean}>>;
const lineFields=Object.keys(lineColumns) as LineField[];

export const calculationLineKinds=[{value:'buy',label:'Einkauf'},{value:'sell',label:'Verkauf'}];

function displayValue(field:LineField,value:LineValue) {
  return field==='unit' ? (Number(value)/100).toFixed(2).replace('.',',') : String(value);
}

function normalizedValue(field:LineField,value:string) {
  if(field==='unit') return money(value);
  if(field==='quantity') return Number(value);
  return value.trim();
}

function normalizedOriginal(field:LineField,value:LineValue) {
  return field==='name' ? String(value).trim() : value;
}

function matchesConfirmedValue(field:LineField,edit:string,confirmed:LineValue) {
  try { return normalizedValue(field,edit)===normalizedOriginal(field,confirmed); }
  catch { return false; }
}

function lineChanges(line:Line,draft:Draft,values:Record<string,string>) {
  const changes:Partial<Record<LineColumn,LineValue>>={};
  const expected:Partial<Record<LineColumn,LineValue>>={};
  for(const field of lineFields) {
    const edit=draft[field];
    if(!edit) continue;
    const value=normalizedValue(field,values[field]);
    const column=lineColumns[field];
    // The conflict response can be newer than the line shown by the list.
    if(value===normalizedOriginal(field,edit.initial) || (!edit.adopted && value===line[column])) continue;
    changes[column]=value;
    expected[column]=edit.initial;
  }
  return {changes,expected};
}

function remainingDraft(current:Draft,submitted:Draft,changes:Partial<Record<LineColumn,LineValue>>,saved:Line) {
  const remaining={...current};
  for(const field of lineFields) {
    const edit=current[field];
    if(edit===submitted[field]) delete remaining[field];
    else if(edit && Object.hasOwn(changes,lineColumns[field])) remaining[field]={value:edit.value,initial:saved[lineColumns[field]]};
  }
  return remaining;
}

function adoptFields(draft:Draft,conflict:CalculationFieldValues) {
  const next={...draft};
  for(const field of lineFields) {
    const initial=conflict[lineColumns[field]];
    const edit=draft[field];
    if(initial!==undefined && edit) next[field]={...edit,initial,adopted:true};
  }
  return next;
}

export function CalculationLineEditor({line,dataVersion,run,refresh}:{line:Line;dataVersion:number;run:Run;refresh:()=>void}) {
  const [draft,setDraft]=useState<Draft>({});
  const [confirmed,setConfirmed]=useState<{line:Line;version:number}>();
  const [conflict,setConflict]=useState<CalculationFieldValues>();
  const conflictId=useId();
  const submitButton=useRef<HTMLButtonElement>(null);
  const current=confirmed && dataVersion<confirmed.version ? confirmed.line : line;

  function fieldControl(field:LineField) {
    const confirmedValue=current[lineColumns[field]];
    return {name:field,label:fieldLabels[field],required:true,value:draft[field]?.value??displayValue(field,confirmedValue),
      onChange:(value:string)=>{
        setDraft(previous=>{
          const edit=previous[field];
          const preserve=edit && (edit.adopted || !matchesConfirmedValue(field,edit.value,confirmedValue));
          return {...previous,[field]:preserve?{...edit,value}:{value,initial:confirmedValue}};
        });
      }};
  }

  async function submit(values:Record<string,string>) {
    const {changes,expected}=lineChanges(current,draft,values);
    if(!Object.keys(changes).length) {
      setDraft({});
      return;
    }
    let saved:Line;
    try {
      await run(async()=>{
        saved=await api<Line>(`lines/${line.id}`,'PATCH',{...changes,expected_fields:expected});
      },'Position aktualisiert.',{reportInlineError:true,onSaved:version=>{
        setConfirmed({line:saved,version});
        setDraft(previous=>remainingDraft(previous,draft,changes,saved));
      }});
    } catch(error) {
      const problem=calculationFieldsConflictResponse.safeParse(error instanceof ApiError && error.status===409?error.data:undefined);
      if(!problem.success) throw error;
      setConflict(problem.data.current_fields);
      refresh();
    }
  }

  function adopt() {
    if(!conflict) return;
    setDraft(previous=>adoptFields(previous,conflict));
    setConflict(undefined);
    requestAnimationFrame(()=>submitButton.current?.focus({preventScroll:true}));
  }

  return <Form caption="Position aktualisieren" fields={[
    {...fieldControl('kind'),choices:calculationLineKinds},
    fieldControl('name'),
    {...fieldControl('quantity'),type:'number',min:1},
    fieldControl('unit'),
  ]} submit={submit} submitButtonRef={submitButton} submitBlockedBy={conflict?conflictId:undefined} revealError>
    {conflict && <CalculationConflict id={conflictId} values={conflict} adopt={adopt} submitButton={submitButton}/>}
  </Form>;
}

function conflictValue(field:LineField,value:LineValue) {
  if(field==='unit') return euros(Number(value));
  if(field==='kind') return calculationLineKinds.find(kind=>kind.value===value)?.label;
  return String(value);
}

function CalculationConflict({id,values,adopt,submitButton}:{
  id:string;values:CalculationFieldValues;adopt:()=>void;submitButton:RefObject<HTMLButtonElement|null>;
}) {
  const accept=useRef<HTMLButtonElement>(null);
  useLayoutEffect(()=>{
    const active=document.activeElement;
    if(active===document.body || active===submitButton.current) accept.current?.focus();
  },[submitButton]);
  return <>
    <div id={id} role="alert" className="inline-error wide project-edit-conflict">
      <p>Kalkulationsfelder wurden inzwischen geändert. Dein Entwurf bleibt erhalten.</p>
      <dl>
        {lineFields.map(field=>{
          const value=values[lineColumns[field]];
          return value===undefined?null:<div key={field}><dt>{fieldLabels[field]}</dt><dd>{conflictValue(field,value)}</dd></div>;
        })}
      </dl>
    </div>
    <div className="wide"><button ref={accept} type="button" aria-describedby={id} onClick={adopt}>Aktuellen Stand als Grundlage verwenden</button></div>
  </>;
}
