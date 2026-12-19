import type { RefObject } from 'react';
import type { z } from 'zod';
import { costBatchLimit, type costImportConflictResponse, type CostImportDocument } from '../server/contracts';
import { api, euros, type Row } from './client';
import { loadNamedList } from './named-list-data';
import type { CostPreviewRow } from './cost-csv';
import { Table } from './widgets';

type CostImportConflict=z.infer<typeof costImportConflictResponse>;

export type CostImportPreview={rows:CostPreviewRow[]; costs:Map<string,Row>; projects:Row[]};
type ChangedDocument={line:number;reference:string;current:CostImportDocument|null;proposed:CostImportDocument};
export type CostImportReview={needsCheck:boolean;changes:ChangedDocument[]};

export async function loadCostImportPreview(rows:CostPreviewRow[]):Promise<CostImportPreview> {
  const entries=rows.flatMap(({entry})=>entry ? [{source:entry.source,reference:entry.reference}] : []);
  if(!entries.length || entries.length>costBatchLimit) return {rows,costs:new Map(),projects:[]};
  const [costs,projects]=await Promise.all([
    api<Row[]>('costs/import/preview','POST',{entries}),loadNamedList('projects'),
  ]);
  return {rows,costs:new Map(costs.map(cost=>[cost.reference,cost])),projects};
}

function documentValues(cost:{name:string;cents:number;cost_center?:string}):CostImportDocument {
  return {name:cost.name,cents:cost.cents,cost_center:cost.cost_center??''};
}

export function checkedCostEntries(preview:CostImportPreview) {
  return preview.rows.flatMap(({entry})=>entry ? [{
    ...entry,expected_document:existingDocument(preview,entry.reference),
  }] : []);
}

function existingDocument(preview:CostImportPreview,reference:string) {
  const cost=preview.costs.get(reference);
  return cost ? documentValues({name:cost.name,cents:cost.cents,cost_center:cost.cost_center}) : null;
}

export function initialCostImportReview(preview:CostImportPreview,conflict:CostImportConflict):CostImportReview {
  const changes=preview.rows.flatMap(({entry,line})=>entry?.reference===conflict.reference && entry.source===conflict.source ? [{
    line,reference:entry.reference,current:conflict.current_document,proposed:documentValues(entry),
  }] : []);
  return {needsCheck:true,changes};
}

export function recheckedCostImportReview(previous:CostImportPreview,current:CostImportPreview,review:CostImportReview):CostImportReview {
  const reportedLines=new Set(review.changes.map(change=>change.line));
  const changes=current.rows.flatMap(({entry,line})=>{
    if(!entry) return [];
    const former=existingDocument(previous,entry.reference);
    const now=existingDocument(current,entry.reference);
    if(!reportedLines.has(line) && former?.name===now?.name && former?.cents===now?.cents && former?.cost_center===now?.cost_center) {
      return [];
    }
    return [{line,reference:entry.reference,current:now,proposed:documentValues(entry)}];
  });
  return {needsCheck:false,changes};
}

function DocumentValues({document}:{document:CostImportDocument|null}) {
  if(!document) return <>Kein gespeicherter Beleg</>;
  return <>
    <strong>{document.name}</strong>
    <small>{euros(document.cents)} netto</small>
    <small>Kostenstelle {document.cost_center || '–'}</small>
  </>;
}

export function CostImportReviewNotice({review,titleRef}:{
  review:CostImportReview;titleRef:RefObject<HTMLHeadingElement|null>;
}) {
  return <div className="notice import-review">
    <h4 ref={titleRef} tabIndex={-1}>{review.needsCheck ? 'Import erneut prüfen' : 'Importvorschau aktualisiert'}</h4>
    {review.needsCheck ? <p role="alert">Belegdaten haben sich inzwischen geändert. Desk hat keine Zeile übernommen.</p>
      : <p>Vergleiche die aktuellen Belegdaten mit den vorgeschlagenen Werten und bestätige die Übernahme erneut.</p>}
    {review.changes.length>0 && <Table headers={['CSV-Zeile','Beleg','Gespeichert','Vorgeschlagen']} rows={review.changes.map(change=>({
      key:String(change.line),cells:[change.line,change.reference,
        <DocumentValues document={change.current}/>,<DocumentValues document={change.proposed}/>],
    }))}/>}
  </div>;
}
