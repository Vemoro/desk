import { api } from './client';

const pageSize=200;

export async function loadCursorList<T extends {id:string}>(resource:string,label:string,query?:Record<string,string>):Promise<T[]> {
  const entries:T[]=[];
  const params=new URLSearchParams(query);
  params.set('limit',String(pageSize));
  let cursor='start';
  for(;;) {
    params.set('cursor',cursor);
    const page=await api<T[]>(`${resource}?${params}`);
    entries.push(...page);
    if(page.length<pageSize) return entries;
    const lastId=page[page.length-1].id;
    if(cursor!=='start' && lastId<=cursor) {
      throw new Error(`Desk konnte die ${label} nicht vollständig laden.`);
    }
    cursor=lastId;
  }
}
