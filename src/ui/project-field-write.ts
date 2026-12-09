import { api, type Row } from './client';
import { noWrite, type Run } from './widgets';

const groups={
  details:{fields:['name','contact_id','due','cost_center','notes'],feedback:'Projekt gespeichert.'},
  reference:{fields:['external_link','communication_note'],feedback:'Verweis gespeichert.'},
};
export type ProjectFieldGroup=keyof typeof groups;
export type ProjectFieldWriter=(group:ProjectFieldGroup,changes:Record<string,string|null>)=>Promise<boolean>;

export function projectFieldWriter(projectId:string,run:Run,pending:Map<string,Promise<void>>,
  apply:(projectId:string,values:Record<string,unknown>)=>void,
):ProjectFieldWriter {
  return (group,changes)=>{
    const {fields,feedback}=groups[group];
    const key=`${projectId}:${group}`;
    const previous=pending.get(key);
    let release!:()=>void;
    const promise=new Promise<void>(resolve=>{release=resolve;});
    pending.set(key,promise);
    let confirmed:Row;

    function finish() {
      if(pending.get(key)===promise) pending.delete(key);
      release();
    }

    return run(async(isCurrent)=>{
      // Reopening a form must not let an earlier write arrive after its replacement.
      await previous;
      if(!isCurrent()) return noWrite;
      confirmed=await api<Row>(`projects/${projectId}`,'PATCH',changes);
    },feedback,{reportInlineError:true,onSaved:()=>{
      apply(projectId,Object.fromEntries(fields.map(field=>[field,confirmed[field]])));
      finish();
    }}).finally(finish);
  };
}
