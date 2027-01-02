import { api } from './client';

const pageSize=200;

export async function loadCursorList<T extends {id:string}>(resource:string,label:string,query?:Record<string,string>,
  order:'id'|'server'='id',signal?:AbortSignal,expectedAccount?:string):Promise<T[]> {
  const entries:T[]=[];
  const params=new URLSearchParams(query);
  params.set('limit',String(pageSize));
  const seen=order==='server' ? new Set<string>() : undefined;
  const incomplete=()=>new Error(`Desk konnte die ${label} nicht vollständig laden.`);
  let cursor='start';
  for(;;) {
    params.set('cursor',cursor);
    const page=await api<T[]>(`${resource}?${params}`,'GET',undefined,undefined,expectedAccount,signal);
    if(seen) {
      for(const row of page) {
        if(!row.id || row.id==='start' || seen.has(row.id)) throw incomplete();
        seen.add(row.id);
      }
    }
    entries.push(...page);
    if(page.length<pageSize) return entries;
    const lastId=page[page.length-1].id;
    if(order==='id' && cursor!=='start' && lastId<=cursor) throw incomplete();
    cursor=lastId;
  }
}
