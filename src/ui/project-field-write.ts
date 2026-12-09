import { api, type Row } from './client';
import type { Run } from './widgets';

const groups={
  details:{fields:['name','contact_id','due','cost_center','notes'],feedback:'Projekt gespeichert.'},
  reference:{fields:['external_link','communication_note'],feedback:'Verweis gespeichert.'},
};
export type ProjectFieldGroup=keyof typeof groups;
export type ProjectFieldWriter=(group:ProjectFieldGroup,changes:Record<string,string|null>)=>Promise<boolean>;

export function projectFieldWriter(projectId:string,run:Run,apply:(projectId:string,values:Record<string,unknown>)=>void):ProjectFieldWriter {
  return (group,changes)=>{
    const {fields,feedback}=groups[group];
    let confirmed:Row;
    return run(async()=>{
      confirmed=await api<Row>(`projects/${projectId}`,'PATCH',changes);
    },feedback,{reportInlineError:true,onSaved:()=>{
      apply(projectId,Object.fromEntries(fields.map(field=>[field,confirmed[field]])));
    }});
  };
}
