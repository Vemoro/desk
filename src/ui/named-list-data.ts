import { api, type Row } from './client';

type NamedRow = Row & { name: string };
const pageSize=200;
const nameOrder=new Intl.Collator('de-DE');

export async function loadNamedList(resource:'contacts'|'projects'):Promise<NamedRow[]> {
  const entries:NamedRow[]=[];
  let cursor='start';
  for(;;) {
    const page=await api<NamedRow[]>(`${resource}?limit=${pageSize}&cursor=${encodeURIComponent(cursor)}`);
    entries.push(...page);
    if(page.length<pageSize) break;
    const lastId=page[page.length-1].id;
    if(cursor!=='start' && lastId<=cursor) {
      const list=resource==='contacts'?'Kontaktliste':'Projektliste';
      throw new Error(`Desk konnte die ${list} nicht vollständig laden.`);
    }
    cursor=lastId;
  }
  return entries.sort((left,right)=>nameOrder.compare(left.name,right.name) || left.id.localeCompare(right.id,'de-DE'));
}
