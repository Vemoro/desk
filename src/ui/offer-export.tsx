import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { api, ApiError, downloadPositions, euros, type OfferPosition, type Row } from './client';
import { calculationLineCents, formatCalculationTotal } from './calculation-money';
import { noWrite, Table, type Run } from './widgets';
import { HabenOfferDraft } from './haben-offer-draft';

type Preview = {status:'loading'} | {status:'failed'} | {status:'ready';positions:OfferPosition[]};

export function OfferExport({project,customer,haben,run}:{
  project:Pick<Row,'id'>;customer?:{name:string;haben_id?:string};haben:boolean;run:Run;
}) {
  const titleId=useId();
  const dialog=useRef<HTMLDialogElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const closeButton=useRef<HTMLButtonElement>(null);
  const requestVersion=useRef(0);
  const [preview,setPreview]=useState<Preview>({status:'loading'});
  const [canCreate,setCanCreate]=useState(false);
  const positions=preview.status==='ready' ? preview.positions : [];

  useEffect(()=>()=>{requestVersion.current++;},[]);

  function loadPositions() {
    const request=++requestVersion.current;
    setPreview({status:'loading'});
    void run(async isCurrent=>{
      const isOpenRequest=()=>isCurrent() && request===requestVersion.current && dialog.current?.open;
      try {
        const current=await api<OfferPosition[]>('projects/'+project.id+'/offer-positions');
        if(isOpenRequest()) setPreview({status:'ready',positions:current});
      } catch(error) {
        if(!isOpenRequest()) return noWrite;
        if(error instanceof ApiError && error.status===401) throw error;
        setPreview({status:'failed'});
      }
      return noWrite;
    },undefined,{kind:'read'});
  }

  function openPreview() {
    const modal=dialog.current;
    if(!modal || modal.open) return;
    modal.showModal();
    closeButton.current?.focus();
    loadPositions();
  }

  function closePreview() {
    requestVersion.current++;
    dialog.current?.close();
    setPreview({status:'loading'});
    trigger.current?.focus();
  }

  return <>
    <button type="button" ref={trigger} aria-haspopup="dialog" onClick={openPreview}>Angebotspositionen exportieren</button>
    <dialog ref={dialog} className="confirm-dialog offer-preview" aria-labelledby={titleId}
      onCancel={event=>{event.preventDefault();closePreview();}}
      onKeyDown={keepPreviewFocus}>
      <header><h2 id={titleId}>Angebotspositionen</h2></header>
      <div className="offer-preview-body">
        <div className="dialog-content offer-preview-list" tabIndex={positions.length ? 0 : undefined}
          role={positions.length ? 'region' : undefined} aria-label={positions.length ? 'Verkaufspositionen' : undefined}>
          <PreviewContent preview={preview}/>
          {haben && preview.status==='ready' &&
            <HabenOfferDraft projectId={project.id} customer={customer} positions={positions} run={run} onCanCreate={setCanCreate}/>}
        </div>
        <div className="actions">
          <button type="button" ref={closeButton} onClick={closePreview}>Schließen</button>
          {preview.status==='failed'&&<button type="button" onClick={()=>{closeButton.current?.focus();loadPositions();}}>
            Erneut laden
          </button>}
          {positions.length>0&&<button type="button" className={canCreate ? undefined : 'primary'}
            onClick={()=>{downloadPositions(project,positions);closePreview();}}>
            CSV herunterladen
          </button>}
        </div>
      </div>
    </dialog>
  </>;
}

function keepPreviewFocus(event:KeyboardEvent<HTMLDialogElement>) {
  if (event.key!=='Tab') return;
  const fields=event.currentTarget.querySelectorAll<HTMLElement>(
    '[tabindex="0"],button:enabled,input:enabled,select:enabled,a[href]',
  );
  const first=fields[0];
  const last=fields[fields.length-1];
  if ((event.shiftKey && document.activeElement===first) || (!event.shiftKey && document.activeElement===last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}

function PreviewContent({preview}:{preview:Preview}) {
  if(preview.status==='loading') return <p role="status">Angebotspositionen werden geladen …</p>;
  if(preview.status==='failed') return <p role="alert" className="inline-error">Die Angebotspositionen konnten nicht geladen werden.</p>;
  if(!preview.positions.length) return <p role="status">Für dieses Projekt sind keine Verkaufspositionen vorhanden.</p>;
  const total=preview.positions.reduce((sum,row)=>sum+calculationLineCents(row.quantity,row.unit_cents),0n);
  return <>
    <Table numeric={[1,2]} headers={['Position','Menge','Netto je Einheit']} rows={preview.positions.map((row,index)=>({
      key:String(index),cells:[row.name,row.quantity,euros(row.unit_cents)],
    }))}/>
    <p className="offer-preview-total">Netto-Summe <strong>{formatCalculationTotal(total)}</strong></p>
  </>;
}
