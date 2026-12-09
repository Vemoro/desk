import { api, type Row } from './client';
import { noWrite, type Run } from './widgets';

const feedback={
  details:'Projekt gespeichert.',
  reference:'Verweis gespeichert.',
};
export type ProjectFieldGroup=keyof typeof feedback;
export type ProjectFieldWriter=(group:ProjectFieldGroup,changes:Record<string,string|null>)=>Promise<boolean>;

export function applyConfirmedProjectFields(projects:Row[],id:string,before:Row|undefined,confirmed:Record<string,unknown>) {
  const current=projects.find(project=>project.id===id);
  if(!current || !before) return projects;
  // Keep newly loaded field values while waiting for the post-write refresh.
  const values=Object.fromEntries(Object.entries(confirmed).filter(([field])=>current[field]===before[field]));
  if(!Object.keys(values).length) return projects;
  return projects.map(project=>project===current?{...project,...values}:project);
}

export function projectFieldWriter(projectId:string,run:Run,pending:Map<string,Promise<void>>,
  read:()=>Row|undefined, apply:(before:Row|undefined,values:Record<string,unknown>)=>void,
):ProjectFieldWriter {
  return (group,changes)=>{
    const key=`${projectId}:${group}`;
    const previous=pending.get(key);
    let release!:()=>void;
    const promise=new Promise<void>(resolve=>{release=resolve;});
    pending.set(key,promise);
    let before:Row|undefined;
    let confirmed:Row;

    function finish() {
      if(pending.get(key)===promise) pending.delete(key);
      release();
    }

    return run(async(isCurrent)=>{
      // Reopening a form must not let an earlier write arrive after its replacement.
      await previous;
      if(!isCurrent()) return noWrite;
      before=read();
      confirmed=await api<Row>(`projects/${projectId}`,'PATCH',changes);
    },feedback[group],{reportInlineError:true,onSaved:()=>{
      apply(before,Object.fromEntries(Object.keys(changes).map(field=>[field,confirmed[field]])));
      finish();
    }}).finally(finish);
  };
}
