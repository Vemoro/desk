import { type Row } from './client';
import { Field } from './field';
import { ObjectChoice, type ObjectOption } from './object-choice';
import { options } from './widgets';

export type CountPair={item:string;location:string};
export type CountPairFieldsProps={articles:ObjectOption[];locations:Row[]};
export const emptyCountPair:CountPair={item:'',location:''};

export function countPath({item,location}:CountPair) {
  return item && location ? `stock/counts/${encodeURIComponent(item)}/${encodeURIComponent(location)}` : '';
}

export function CountPairFields({articles,locations,pair,onChange,disabled=false,required=false,errors}:CountPairFieldsProps & {
  pair:CountPair;onChange:(pair:CountPair)=>void;disabled?:boolean;required?:boolean;errors?:Partial<CountPair>;
}) {
  return <>
    <ObjectChoice label="Artikel" name="item" choices={articles} value={pair.item} required={required}
      disabled={disabled} error={errors?.item} onChoose={item=>onChange({...pair,item})}/>
    <Field label="Lagerort" error={errors?.location}>{props=><select {...props} name="location" required={required}
      disabled={disabled} value={pair.location} onChange={event=>onChange({...pair,location:event.currentTarget.value})}>
      <option value="">Lagerort auswählen</option>
      {options(locations).map(({value,label})=><option key={value} value={value}>{label}</option>)}
    </select>}</Field>
  </>;
}

const quantity=new Intl.NumberFormat('de-DE');
const difference=new Intl.NumberFormat('de-DE',{signDisplay:'exceptZero'});
export const countQuantity=(value:number)=>quantity.format(value);
export const countDifference=(physical:number,counted:number)=>difference.format(counted-physical);
