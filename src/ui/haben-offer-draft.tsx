import { useEffect, useEffectEvent, useId, useRef, useState, type FormEvent } from 'react';
import type { z } from 'zod';
import type { habenOfferTransferView } from '../server/haben-offer-drafts';
import { api, ApiError, euros, type OfferPosition } from './client';
import { Field } from './field';
import { noWrite, Table, type Run } from './widgets';

type View=z.infer<typeof habenOfferTransferView>;
const transferMessage:Partial<Record<View['state'],string>>={
  pending:'Desk hat noch keine eindeutige Antwort erhalten. Prüfe in Haben, ob der Entwurf vorhanden ist. Wurde er dort gelöscht, kann eine Wiederholung einen neuen Entwurf anlegen.',
  linked:'Das Haben-Angebot ist mit diesem Projekt verknüpft.',
  review:'Prüfe das vorhandene Angebot in Haben. Wenn es zum Projekt gehört, kannst du es im Projektüberblick unter „Haben-Angebot“ verknüpfen.',
  missing:'Das gespeicherte Angebot wurde in Haben nicht gefunden.',
};
const retryMessage:Record<NonNullable<View['retryBlocker']>,string>={
  notConfigured:'Haben ist derzeit nicht eingerichtet. Lass die ursprüngliche Verbindung wiederherstellen, um die Übergabe abzugleichen.',
  differentOrigin:'Die konfigurierte Haben-Adresse wurde geändert. Der Abgleich ist mit der ursprünglichen Adresse möglich.',
};

export function HabenOfferDraft({projectId,customer,positions,run,onCanCreate}:{
  projectId:string;customer:{name:string;haben_id?:string}|undefined;positions:OfferPosition[];run:Run;
  onCanCreate:(available:boolean)=>void;
}) {
  const [view,setView]=useState<View>();
  const [problem,setProblem]=useState('');
  const [pending,setPending]=useState(false);
  const sending=useRef(false);
  const path='projects/'+projectId+'/haben-offer-draft';
  const editable=view?.state==='ready' || view?.state==='rejected';
  const canCreate=editable && !view?.customerOriginProblem && view?.customerId!=null && customer?.haben_id===view.customerId &&
    positions.length>0 && positions.length<=200;
  useEffect(()=>{
    onCanCreate(canCreate);
    return ()=>onCanCreate(false);
  },[canCreate,onCanCreate]);
  const load=useEffectEvent(async(active:()=>boolean)=>{
    await run(async current=>{
      try {
        const status=await api<View>(path);
        if (active() && current()) setView(status);
      } catch (error) {
        if (error instanceof ApiError && error.status===401) throw error;
        if (active() && current()) setProblem('Der Stand der Haben-Übergabe konnte nicht geladen werden.');
      }
      return noWrite;
    },undefined,{kind:'read'});
  });
  useEffect(()=>{
    let active=true;
    void load(()=>active);
    return ()=>{active=false;};
  },[projectId]);

  async function send(input?:unknown) {
    if (sending.current) return;
    sending.current=true;
    setPending(true);
    setProblem('');
    try {
      await run(async current=>{
        const result=await api<View>(input ? path : path+'/retry','POST',input ?? {});
        if (current()) setView(result);
        return result;
      },undefined,{reportInlineError:true});
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Die Haben-Übergabe konnte nicht abgeschlossen werden.');
      await run(async current=>{
        try {
          const status=await api<View>(path);
          if (current()) setView(status);
        } catch (refreshError) {
          if (refreshError instanceof ApiError && refreshError.status===401) throw refreshError;
        }
        return noWrite;
      },undefined,{kind:'read'});
    } finally {
      sending.current=false;
      setPending(false);
    }
  }

  if ((!view || view.state==='disabled') && !problem) return null;
  const showConfirmed=view && view.confirmedPositions.length>0;
  return <section className="haben-offer-draft" aria-label="Haben-Angebotsentwurf">
    <h3>Entwurf in Haben</h3>
    {problem && <p role="alert" className="inline-error">{problem}</p>}
    {view && transferMessage[view.state] && <p role="status">{transferMessage[view.state]}</p>}
    {view?.retryBlocker && <p>{retryMessage[view.retryBlocker]}</p>}
    {view?.customerOriginProblem && <p>{view.customerOriginProblem}</p>}
    {editable && !view.customerOriginProblem && <OfferConfirmation view={view} positions={positions} customer={customer} pending={pending} send={send}/>}
    {showConfirmed && <ConfirmedOffer view={view}/>}
    {view?.url && <a href={view.url} target="_blank" rel="noreferrer">Angebot in Haben öffnen</a>}
    {showConfirmed && !view.retryBlocker && !view.customerOriginProblem && <div className="actions">
      <button type="button" disabled={pending} onClick={()=>void send()}>
        {view.state==='pending' ? 'Übergabe erneut versuchen' : 'Haben-Stand prüfen'}
      </button>
    </div>}
  </section>;
}

function OfferConfirmation({view,positions,customer,pending,send}:{
  view:View;positions:OfferPosition[];customer:{name:string;haben_id?:string}|undefined;
  pending:boolean;send:(input:unknown)=>Promise<void>;
}) {
  const units=useId();
  if (!view.customerId || customer?.haben_id!==view.customerId) {
    return <p>Verknüpfe den Projektkontakt mit einem Kunden in Haben, um einen Entwurf anzulegen.</p>;
  }
  if (!positions.length || positions.length>200) {
    return <p>Haben benötigt zwischen 1 und 200 Verkaufspositionen. Die CSV kannst du weiterhin herunterladen.</p>;
  }
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data=new FormData(event.currentTarget);
    void send({customerId:view.customerId,origin:view.origin,taxTreatment:view.taxTreatment,
      positions:positions.map((position,index)=>({
      ...position,unit:data.get('unit-'+index),taxRate:Number(data.get('tax-'+index)),
    }))});
  }
  return <form onSubmit={submit}>
    <p>Haben-Kunde <strong>{customer.name}</strong> · {view.origin}</p>
    <p>Prüfe den Entwurf nach der Übergabe in Haben.</p>
    <datalist id={units}>{['Std.','Tag','Monat','Stk.','Psch.','km'].map(unit=><option key={unit} value={unit}/>)}</datalist>
    <fieldset disabled={pending} className="haben-offer-position-fields">
      <legend className="sr-only">Verkaufspositionen bestätigen</legend>
      {positions.map((position,index)=><fieldset key={index} className="haben-offer-position">
        <legend>{position.name}</legend>
        <Field label="Einheit">{labels=><input {...labels} name={'unit-'+index} required maxLength={10} list={units}/>}</Field>
        <Field label="Steuersatz">{labels=><select {...labels} name={'tax-'+index} required defaultValue="">
          <option value="" disabled>Auswählen</option>
          <option value="0">0 %</option>
          {view.taxTreatment==='regulaer' && <><option value="700">7 %</option><option value="1900">19 %</option></>}
        </select>}</Field>
      </fieldset>)}
      <button type="submit" className="primary">Entwurf in Haben anlegen</button>
    </fieldset>
  </form>;
}

function ConfirmedOffer({view}:{view:View}) {
  return <>
    <p>Bestätigte Verkaufspositionen für {view.origin}</p>
    <Table headers={['Position','Menge','Netto je Einheit','Steuersatz']} numeric={[1,2,3]} rows={view.confirmedPositions.map((row,index)=>({
      key:String(index),cells:[row.description,`${row.quantity/1000} ${row.unit}`,euros(row.unitPrice),`${row.taxRate/100} %`],
    }))}/>
  </>;
}
