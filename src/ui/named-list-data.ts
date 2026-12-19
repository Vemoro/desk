import { api, type Row } from './client';

type NamedRow = Row & { name: string };
type CalculationLine = NamedRow & { kind: 'buy' | 'sell' };
const listLabels={contacts:'Kontaktliste',projects:'Projektliste',lines:'Kalkulationspositionen'} as const;
const pageSize=200;
const nameOrder=new Intl.Collator('de-DE');

async function loadCursorList<T extends NamedRow>(resource:keyof typeof listLabels):Promise<T[]> {
  const entries:T[]=[];
  let cursor='start';
  for(;;) {
    const page=await api<T[]>(`${resource}?limit=${pageSize}&cursor=${encodeURIComponent(cursor)}`);
    entries.push(...page);
    if(page.length<pageSize) break;
    const lastId=page[page.length-1].id;
    if(cursor!=='start' && lastId<=cursor) {
      throw new Error(`Desk konnte die ${listLabels[resource]} nicht vollständig laden.`);
    }
    cursor=lastId;
  }
  return entries;
}

function compareNames(left:NamedRow,right:NamedRow) {
  return nameOrder.compare(left.name,right.name) || left.id.localeCompare(right.id,'de-DE');
}

export async function loadNamedList(resource:'contacts'|'projects') {
  return (await loadCursorList<NamedRow>(resource)).sort(compareNames);
}

export async function loadCalculationLines() {
  return (await loadCursorList<CalculationLine>('lines')).sort((left,right)=>
    left.kind.localeCompare(right.kind,'de-DE') || compareNames(left,right));
}
