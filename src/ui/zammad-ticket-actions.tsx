import { useEffect,useEffectEvent,useId,useRef,useState } from 'react';
import type { z } from 'zod';
import { zammadTicketCreationLoginCode, type zammadTicketCreationStatus } from '../server/contracts';
import { api,ApiError } from './client';
import type { RequestZammad } from './communication-delivery';
import { Form,FormDialog,noWrite,type Run } from './widgets';

type DialogState={kind:'link';trigger:HTMLButtonElement;creationRevision?:string}|{kind:'create';trigger:HTMLButtonElement};
type CreationStatus=z.infer<typeof zammadTicketCreationStatus>;
type View=CreationStatus|{state:'loading'|'unavailable'};

const messages:Partial<Record<View['state'],string>>={
  pending:'Desk hat keine eindeutige Antwort erhalten. Suche das Ticket in Zammad und verknüpfe es über seine Ticket-ID.',
  'different-origin':'Die offene Ticketanlage gehört zu einer anderen Zammad-Adresse. Lass die ursprüngliche Verbindung wiederherstellen.',
  loading:'Stand der Ticketanlage wird geladen …',
  unavailable:'Der Stand der Ticketanlage konnte nicht geladen werden.',
};

export function ZammadTicketActions({projectId,request,run}:{projectId:string;request:RequestZammad;run:Run}) {
  const [dialog,setDialog]=useState<DialogState>();
  const [view,setView]=useState<View>({state:'loading'});
  const linkButton=useRef<HTMLButtonElement>(null);
  const focusLinkAfterCreate=useRef(false);
  const hint=useId();
  const statusPath='projects/'+projectId+'/zammad/ticket-creation';
  const {state}=view;
  const canLink=state==='idle' || state==='pending';
  const dialogTitle=dialog?.kind==='link'?'Ticket verknüpfen':'Ticket anlegen';

  async function loadStatus() {
    return api<CreationStatus>(statusPath);
  }

  async function refresh(active:()=>boolean=()=>true) {
    try {
      const state=await loadStatus();
      if(active()) setView(state);
    } catch(error) {
      if(!active()) return;
      if(error instanceof ApiError && error.status===401) {
        await run(()=>Promise.reject(error),undefined,{kind:'read'});
      } else setView({state:'unavailable'});
    }
  }
  const load=useEffectEvent(refresh);
  useEffect(()=>{
    let active=true;
    void load(()=>active);
    return ()=>{active=false;};
  },[projectId]);

  useEffect(()=>{
    if(!dialog && focusLinkAfterCreate.current && state==='pending') {
      focusLinkAfterCreate.current=false;
      linkButton.current?.focus();
    }
  },[dialog,state]);

  function submitCreate(input:unknown) {
    return run(async current=>{
      try {
        return await request('tickets',input);
      } catch(error) {
        if(error instanceof ApiError && (error.status===401 || error.code===zammadTicketCreationLoginCode)) throw error;
        const status=await loadStatus().catch(loadError=>{
          if(loadError instanceof ApiError && loadError.status===401) throw loadError;
          return {state:'unavailable'} as const;
        });
        if(!current()) return noWrite;
        setView(status);
        if(status.state==='idle') throw error;
        focusLinkAfterCreate.current=status.state==='pending';
        return noWrite;
      }
    },'Ticket angelegt.',{reportInlineError:true});
  }

  return <>
    <div className="communication-empty">
      {state==='idle' && <p>Mit diesem Projekt ist noch kein Zammad-Ticket verknüpft.</p>}
      {state==='pending' && <p><strong>Ticketanlage ungeklärt</strong></p>}
      {messages[state] && <p role="status">{messages[state]}</p>}
      {(canLink || state==='unavailable') && <div className="actions">
        {canLink && <button type="button" className="primary" ref={linkButton}
          onClick={event=>setDialog({kind:'link',trigger:event.currentTarget,creationRevision:view.state==='pending'?view.revision:undefined})}>Ticket verknüpfen</button>}
        {state==='idle' && <button type="button" onClick={event=>setDialog({kind:'create',trigger:event.currentTarget})}>Ticket anlegen</button>}
        {state==='unavailable' && <button type="button" onClick={()=>void refresh()}>Stand erneut laden</button>}
      </div>}
    </div>
    {dialog && <FormDialog title={dialogTitle} trigger={dialog.trigger} dismiss={()=>setDialog(undefined)} fallbackFocus={linkButton}>{save=>
      dialog.kind==='link' ? <>
        <p id={hint} className="subtle communication-dialog-hint">Die Ticket-ID steht am Ende der Ticketadresse in Zammad.</p>
        <Form caption="Ticket verknüpfen" fields={[
          {name:'id',label:'Ticket-ID',type:'number',min:1,required:true,describedBy:hint},
        ]} submit={v=>save(()=>run(()=>request('link',{
          id:Number(v.id),...(dialog.creationRevision ? {creation_revision:dialog.creationRevision} : {expected_unlinked:true}),
        }),'Ticket verknüpft.',{reportInlineError:true}))}/>
      </>
      : <Form caption="Ticket anlegen" fields={[
        {name:'title',label:'Betreff',required:true},{name:'customer',label:'Kunden-E-Mail',type:'email',required:true},
        {name:'note',label:'Interne Notiz',type:'textarea',required:true},
      ]} submit={v=>save(()=>submitCreate(v))}/>
    }</FormDialog>}
  </>;
}
