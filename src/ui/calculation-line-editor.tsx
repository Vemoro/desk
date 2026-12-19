import { useState } from 'react';
import { api, money } from './client';
import { Form } from './form';
import type { Run } from './widgets';

const lineColumns={kind:'kind',name:'name',quantity:'quantity',unit:'unit_cents'} as const;
type LineField=keyof typeof lineColumns;
type LineColumn=(typeof lineColumns)[LineField];
type Line={id:string;kind:string;name:string;quantity:number;unit_cents:number};
type Draft=Partial<Record<LineField,{value:string;initial:string}>>;
const lineFields=Object.keys(lineColumns) as LineField[];

export const calculationLineKinds=[{value:'buy',label:'Einkauf'},{value:'sell',label:'Verkauf'}];

function displayValue(line:Line,field:LineField) {
  return field==='unit' ? (line.unit_cents/100).toFixed(2).replace('.',',') : String(line[field]);
}

function normalizedValue(field:LineField,value:string) {
  if(field==='unit') return money(value);
  if(field==='quantity') return Number(value);
  return value.trim();
}

function matchesConfirmedValue(field:LineField,edit:string,confirmed:string) {
  try { return normalizedValue(field,edit)===normalizedValue(field,confirmed); }
  catch { return false; }
}

function lineChanges(line:Line,draft:Draft,values:Record<string,string>) {
  const changes:Partial<Record<LineColumn,string|number>>={};
  for(const field of lineFields) {
    const edit=draft[field];
    if(!edit) continue;
    const value=normalizedValue(field,values[field]);
    const column=lineColumns[field];
    if(value!==normalizedValue(field,edit.initial) && value!==line[column]) changes[column]=value;
  }
  return changes;
}

function remainingDraft(current:Draft,submitted:Draft,changes:Partial<Record<LineColumn,string|number>>,saved:Line) {
  const remaining={...current};
  for(const field of lineFields) {
    const edit=current[field];
    if(edit===submitted[field]) delete remaining[field];
    else if(edit && Object.hasOwn(changes,lineColumns[field])) remaining[field]={...edit,initial:displayValue(saved,field)};
  }
  return remaining;
}

export function CalculationLineEditor({line,dataVersion,run}:{line:Line;dataVersion:number;run:Run}) {
  const [draft,setDraft]=useState<Draft>({});
  const [confirmed,setConfirmed]=useState<{line:Line;version:number}>();
  const current=confirmed && dataVersion<confirmed.version ? confirmed.line : line;

  function fieldControl(field:LineField) {
    const confirmedValue=displayValue(current,field);
    return {name:field,required:true,value:draft[field]?.value??confirmedValue,onChange:(value:string)=>{
      setDraft(previous=>{
        const edit=previous[field];
        const initial=edit && !matchesConfirmedValue(field,edit.value,confirmedValue) ? edit.initial : confirmedValue;
        return {...previous,[field]:{value,initial}};
      });
    }};
  }

  async function submit(values:Record<string,string>) {
    const changes=lineChanges(current,draft,values);
    if(!Object.keys(changes).length) {
      setDraft({});
      return;
    }
    let saved:Line;
    await run(async()=>{
      saved=await api<Line>(`lines/${line.id}`,'PATCH',changes);
    },'Position aktualisiert.',{reportInlineError:true,onSaved:version=>{
      setConfirmed({line:saved,version});
      setDraft(previous=>remainingDraft(previous,draft,changes,saved));
    }});
  }

  return <Form caption="Position aktualisieren" fields={[
    {...fieldControl('kind'),label:'Art',choices:calculationLineKinds},
    {...fieldControl('name'),label:'Position'},
    {...fieldControl('quantity'),label:'Menge',type:'number',min:1},
    {...fieldControl('unit'),label:'Einzelpreis netto in Euro'},
  ]} submit={submit} revealError/>;
}
