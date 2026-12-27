import type { Row } from './client';

export const assigneeFilters={all:'Alle',me:'Mir zugeordnet',unassigned:'Ohne Zuständigkeit'};

export function matchesAssignee(assignee:string|null|undefined,accountId:string,filter:string) {
  if(filter==='all') return true;
  if(filter==='unassigned') return assignee==null;
  return assignee===(filter==='me' ? accountId : filter);
}

export function projectAssigneeChoices(tasks:Row[],projectId:string,users:Row[],selection:string) {
  const assigned=new Set(tasks.filter(task=>task.project_id===projectId).map(task=>task.assignee_id));
  const options=users.map(({id,name,blocked})=>{
    const normalized=name.replace(/\s+/g,' ').trim();
    return {value:id,label:blocked ? `${normalized} (gesperrt)` : normalized};
  });
  const identities=new Map<string,string[]>();
  for(const {value,label} of options) {
    const matches=identities.get(label) ?? [];
    matches.push(value);
    identities.set(label,matches);
  }
  return options.filter(({value})=>assigned.has(value) || value===selection).map(({value,label})=>{
    const matches=identities.get(label)!;
    if(matches.length===1) return {value,label};
    const prefix=value.slice(0,8);
    const identity=matches.some(other=>other!==value && other.startsWith(prefix)) ? value : prefix;
    return {value,label:`${label} · ${identity}`};
  });
}
