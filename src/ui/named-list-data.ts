import { api, type Row } from './client';
import { loadCursorList } from './cursor-list-data';

type NamedRow = Row & { name: string };
type CalculationLine = NamedRow & { kind: 'buy' | 'sell' };
type ActualCost = NamedRow & { project_id: string | null };
const listLabels={
  contacts:'Kontaktliste',projects:'Projektliste',items:'Artikelliste',locations:'Lagerorte',
  lines:'Kalkulationspositionen',costs:'Ist-Kosten',
} as const;
const nameOrder=new Intl.Collator('de-DE');

function compareNames(left:NamedRow,right:NamedRow) {
  return nameOrder.compare(left.name,right.name) || left.id.localeCompare(right.id,'de-DE');
}

export async function loadNamedList(resource:'contacts'|'projects'|'items'|'locations',expectedAccount?:string) {
  return (await loadCursorList<NamedRow>(resource,listLabels[resource],undefined,'id',undefined,expectedAccount)).sort(compareNames);
}

export async function loadCalculationLines(projectId:string,signal:AbortSignal) {
  return (await loadCursorList<CalculationLine>('lines',listLabels.lines,{project_id:projectId},'id',signal)).sort((left,right)=>
    left.kind.localeCompare(right.kind,'de-DE') || compareNames(left,right));
}

export async function loadActualCosts(signal?:AbortSignal,projectId?:string) {
  const query:Record<string,string>={include:'haben-links'};
  if(projectId!==undefined) query.project_id=projectId;
  return (await loadCursorList<ActualCost>('costs',listLabels.costs,query,'id',signal)).sort((left,right)=>
    Number(Boolean(left.project_id))-Number(Boolean(right.project_id)) || compareNames(left,right));
}

export function loadUnassignedCosts(signal:AbortSignal) {
  return api<{count:number}>('costs/unassigned-count','GET',undefined,undefined,undefined,signal);
}
