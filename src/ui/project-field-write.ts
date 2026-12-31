import { projectFieldConflictResponse } from '../server/project-field-contract';
import { api, ApiError, type Row } from './client';
import { noWrite, type Run } from './widgets';

const feedback={
  details:'Projekt gespeichert.',
  reference:'Verweis gespeichert.',
  billing:'Referenzen gespeichert.',
};
type Values=Record<string,string|null>;
export type ProjectFieldGroup=keyof typeof feedback;
export type ProjectFieldWriter=(group:ProjectFieldGroup,changes:Values,expected:Values)=>Promise<boolean>;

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
  return (group,changes,expected)=>{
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
      try {
        confirmed=await api<Row>(`projects/${projectId}`,'PATCH',{...changes,expected_fields:expected});
      } catch(error) {
        if(isCurrent() && error instanceof ApiError && error.status===409) {
          const parsed=projectFieldConflictResponse.safeParse(error.data);
          if(parsed.success) {
            const fields=parsed.data.current_fields;
            apply(before,typeof fields.due==='string' ? {...fields,due:fields.due+'T00:00:00.000Z'} : fields);
          }
        }
        throw error;
      }
    },feedback[group],{reportInlineError:true,onSaved:()=>{
      apply(before,Object.fromEntries(Object.keys(changes).map(field=>[field,confirmed[field]])));
      finish();
    }}).finally(finish);
  };
}
