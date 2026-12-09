import { api, type Row } from './client';
import { noWrite, type Run } from './widgets';

const feedback={
  details:'Projekt gespeichert.',
  reference:'Verweis gespeichert.',
};
export type ProjectFieldGroup=keyof typeof feedback;
export type ProjectFieldWriter=(group:ProjectFieldGroup,changes:Record<string,string|null>)=>Promise<boolean>;

export function projectFieldWriter(projectId:string,run:Run,pending:Map<string,Promise<void>>,
  apply:(projectId:string,values:Record<string,unknown>)=>void,
):ProjectFieldWriter {
  return (group,changes)=>{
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
    },feedback[group],{reportInlineError:true,onSaved:()=>{
      // An earlier response can contain sibling fields superseded by a newer read.
      apply(projectId,Object.fromEntries(Object.keys(changes).map(field=>[field,confirmed[field]])));
      finish();
    }}).finally(finish);
  };
}
