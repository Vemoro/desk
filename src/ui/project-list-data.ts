import { api, type Row } from './client';

type ListedProject = Row & { name: string };
const projectPageSize=200;
const projectNameOrder=new Intl.Collator('de-DE');

export async function loadProjects():Promise<ListedProject[]> {
  const projects:ListedProject[]=[];
  let cursor='start';
  for(;;) {
    const page=await api<ListedProject[]>(`projects?limit=${projectPageSize}&cursor=${encodeURIComponent(cursor)}`);
    projects.push(...page);
    if(page.length<projectPageSize) break;
    const lastId=page[page.length-1].id;
    if(cursor!=='start' && lastId<=cursor) throw new Error('Desk konnte die Projektliste nicht vollständig laden.');
    cursor=lastId;
  }
  return projects.sort((left,right)=>
    projectNameOrder.compare(left.name,right.name) || left.id.localeCompare(right.id,'de-DE'));
}
