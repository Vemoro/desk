import type { RefObject } from 'react';
import type { HabenCostDayResponse } from '../server/haben-cost-day-contract';
import { habenCostPageSize, type HabenCostPreview } from '../server/haben-cost-preview-contract';
import { calendarDate } from './client';
import { HabenPreviewRows } from './haben-cost-preview-rows';
import type { ObjectOption } from './object-choice';

type PreviewProps = {projects:ObjectOption[]; heading:RefObject<HTMLHeadingElement|null>};

export function HabenPreview({preview,projects,heading}:PreviewProps & {preview:HabenCostPreview}) {
  return <section className="haben-cost-preview">
    <h3 ref={heading} tabIndex={-1}>Vorschau der Buchungszeilen</h3>
    <p className="subtle">{rowCount(preview.rows.length)} · Kostenstelle {preview.dimension.toUpperCase()} · {new URL(preview.origin).host}</p>
    {preview.blockedReason && <p className="inline-error" role="alert">{preview.blockedReason}</p>}
    <HabenPreviewRows rows={preview.rows} dimension={preview.dimension} projects={projects}/>
  </section>;
}

export function HabenDayPreview({preview,projects,heading,offset,disabled,showPage}:PreviewProps & {
  preview:HabenCostDayResponse; offset:number; disabled:boolean; showPage:(offset:number)=>void;
}) {
  const end=offset+preview.rows.length;
  return <section className="haben-cost-preview">
    <h3 ref={heading} tabIndex={-1}>Vorschau der Buchungszeilen</h3>
    <p className="subtle">{calendarDate(preview.day)} · {rowCount(preview.count)} · Kostenstelle {preview.dimension.toUpperCase()} · {new URL(preview.origin).host}</p>
    {preview.blockedReason && <p className="inline-error" role="alert">{preview.blockedReason}</p>}
    {preview.count>habenCostPageSize && <nav aria-label="Vorschauseiten" className="haben-cost-pages">
      <span className="subtle">Zeilen {offset+1}–{end} von {preview.count}</span>
      <div className="actions">
        <button type="button" disabled={disabled || offset===0} onClick={()=>showPage(offset-habenCostPageSize)}>
          Zurück
        </button>
        <button type="button" disabled={disabled || end>=preview.count} onClick={()=>showPage(offset+habenCostPageSize)}>
          Weiter
        </button>
      </div>
    </nav>}
    <HabenPreviewRows rows={preview.rows} dimension={preview.dimension} projects={projects}/>
  </section>;
}

function rowCount(count:number) {
  return `${count} ${count===1?'Zeile':'Zeilen'}`;
}

export function HabenCostProgress({phase,count}:{phase:'prepare'|'verify'|'page'|undefined;count:number}) {
  return <div role="status" className="haben-cost-progress">
    {phase==='prepare' && <p>Tagesvorschau wird vorbereitet. {rowCount(count)} gelesen.</p>}
    {phase==='verify' && <p>Buchungstag wird erneut geprüft. {rowCount(count)} geprüft.</p>}
    {phase==='page' && <p>Vorschauseite wird geladen …</p>}
  </div>;
}
