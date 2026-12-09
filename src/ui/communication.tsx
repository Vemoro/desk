import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { api, type Row } from './client';
import { SendingAttempts, TicketActivity } from './communication-history';
import { DraftActions } from './communication-draft';
import { draftAttemptRow, isTicketConflict, ticketDelivery, type Conversation, useSendingAttempt, useTicketConversation, type RequestZammad } from './communication-delivery';
import { TicketEditors, useTicketComposer, useNoteFocusAfterSave } from './communication-editor';
import { articleInitials, plainText, useAttachmentDownloads } from './communication-articles';
import { ZammadTicketActions } from './zammad-ticket-actions';
import { ConfirmDialog, FormDialog, Panel, type Confirmation, type Run } from './widgets';
import { ProjectEditForm } from './project-edit-form';
import type { ProjectFieldWriter } from './project-field-write';

function ExternalReference({project,title,button,open}:{project:Row;title:string;
  button:RefObject<HTMLButtonElement|null>;open:(trigger:HTMLButtonElement)=>void;
}) {
  return <Panel title="Externer Vorgang">
    <div className="panel-body communication-reference">
      {project.external_link && <a href={project.external_link} target="_blank" rel="noreferrer">Vorgang öffnen</a>}
      {project.communication_note && <p>{project.communication_note}</p>}
      {!project.external_link && !project.communication_note && <p className="subtle">Kein externer Verweis hinterlegt.</p>}
      <button ref={button} type="button" onClick={event=>open(event.currentTarget)}>{title}</button>
    </div>
  </Panel>;
}

export function Communication({project,zammad,run,writeFields}:{project:Row;zammad:boolean;run:Run;writeFields:ProjectFieldWriter}) {
  const workspace=useRef<HTMLElement>(null);
  const referenceButton=useRef<HTMLButtonElement>(null);
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  const ticket=project.zammad_ticket_id ?? null;
  const previousTicket=useRef(ticket);
  useEffect(()=>{
    if(previousTicket.current!==ticket && !trigger) workspace.current?.focus({preventScroll:true});
    previousTicket.current=ticket;
  },[ticket,trigger]);

  const title=project.external_link || project.communication_note?'Verweis bearbeiten':'Verweis hinzufügen';
  const reference=<ExternalReference project={project} title={title} button={referenceButton} open={setTrigger}/>;
  return <>
    {!zammad && !ticket ? <div className="communication-layout">
      <Panel title="Kommunikation"><div className="panel-body"><p className="subtle">Zammad ist nicht eingerichtet. Du kannst einen externen Vorgang hinterlegen.</p></div></Panel>
      {reference}
    </div> : <ZammadCommunication key={project.id+':'+ticket+':'+(project.zammad_ticket_revision ?? '')}
      project={project} zammad={zammad} run={run} reference={reference} zammadPanel={workspace}/>}
    {trigger && <FormDialog title={title} trigger={trigger} fallbackFocus={referenceButton} dismiss={()=>setTrigger(undefined)}>{save=>
      <ProjectEditForm group="reference" caption="Verweis speichern" write={writeFields} saveInDialog={save} fields={[
        {name:'external_link',label:'Vorgangslink',type:'url',value:project.external_link},
        {name:'communication_note',label:'Kommunikationsnotiz',type:'textarea',value:project.communication_note},
      ]}/>
    }</FormDialog>}
  </>;
}

function ZammadCommunication({project,zammad,run,reference,zammadPanel}:{
  project:Row; zammad:boolean; run:Run; reference:ReactNode; zammadPanel:RefObject<HTMLElement|null>;
}) {
  const ticketId=project.zammad_ticket_id ? Number(project.zammad_ticket_id) : null;
  const revision:string|null=project.zammad_ticket_revision ?? null;
  const [confirmation,setConfirmation]=useState<Confirmation>();
  const [search,setSearch]=useState('');
  const {loadedConversation,setConversation,problem,loading,refresh,outgoingKey,blockLink,canUseLink}=useTicketConversation(project.id,ticketId,revision,zammad,
    current=>attempt.confirmLoadedAttempt(current));
  const composer=useTicketComposer(zammadPanel);
  const attempt=useSendingAttempt(setConversation,composer.resetComposer);
  const {draft,locked,draftStatus}=attempt;
  const {reply,replyTo,forward,quote}=composer;
  useNoteFocusAfterSave(composer,locked);
  const request:RequestZammad=async (suffix,input)=>{
    try {
      return await api('projects/'+project.id+'/zammad/'+suffix,'POST',input);
    } catch (error) {
      if (isTicketConflict(error)) blockLink(error.message);
      throw error;
    }
  };
  const ticket=zammad ? loadedConversation?.ticket : undefined;
  const actionRevision=zammad && canUseLink ? revision : null;
  const pendingDelivery=confirmation?.actionKey.startsWith(outgoingKey);
  useEffect(()=>{
    if (!actionRevision && pendingDelivery) setConfirmation(undefined);
  },[actionRevision,pendingDelivery]);
  const attachmentDownloads=useAttachmentDownloads(ticket?.revision);
  const {sendMessage,recoverDraft}=ticketDelivery({attempt,request,refresh,run,ticketId,revision:actionRevision});
  const draftAttempt=draft.current;
  const listedAttempt=loadedConversation?.outgoing.find(entry=>entry.id===draftAttempt?.id);
  const savedDraft=draftAttempt && draftStatus && !listedAttempt ? draftAttemptRow(draftAttempt,draftStatus) : undefined;
  const currentAttempt=listedAttempt ?? savedDraft;
  const conversation=savedDraft ? {
    ...loadedConversation,outgoing:[savedDraft,...(loadedConversation?.outgoing ?? [])],
  } : loadedConversation;
  const draftActions=<DraftActions attempt={attempt} listedStatus={currentAttempt?.status} recoverDraft={recoverDraft}/>;
  const articles=useMemo(()=>(zammad ? loadedConversation?.articles ?? [] : []).map(article=>({
    ...article,
    subject:article.subject || 'Nachricht',
    body:article.content_type==='text/html' ? plainText(article.body) : article.body,
  })),[loadedConversation,zammad]);
  const updatedReply=reply && articles.find(article=>article.id===reply.id)?.reply;
  const forwarding=reply?.forwardBody!==undefined;
  const replyChanged=Boolean(reply && !forwarding && loadedConversation?.ticket && (!updatedReply || updatedReply.recipient!==reply.recipient));
  const canCommunicate=Boolean(actionRevision);
  const requester=articles.find(article=>article.kind==='incoming-email' && article.from)?.from;

  return <div className={ticketId && zammad ? 'communication-layout communication-ticket' : 'communication-layout'}>
    <Panel title={ticket?.title || 'Kommunikation'} subtitle={ticket ? 'Zammad-Ticket #'+ticket.number : undefined} focusRef={zammadPanel}
      headingIcon={requester ? <span className="communication-avatar communication-requester" aria-hidden="true">{articleInitials(requester)}</span> : undefined}
      action={ticketId && zammad ? <button type="button" onClick={()=>void refresh()}>Verlauf aktualisieren</button> : undefined}>
      <div className="panel-body communication-workspace">
        {!ticketId ? <ZammadTicketActions projectId={project.id} request={request} run={run}/> : <>
          <TicketActivity loading={loading} problem={problem} articles={articles} hasTicket={Boolean(ticket)}
            search={search} setSearch={setSearch} attachmentDownloads={attachmentDownloads} projectId={project.id} ticketId={ticketId} revision={ticket?.revision}
            replyId={reply?.id} forwarding={forwarding} locked={locked} replyTo={replyTo} forward={forward} quote={quote}>
            <SendingAttempts entries={conversation?.outgoing ?? []} attempt={attempt} request={request} refresh={refresh}
              run={run} outgoingKey={outgoingKey} setConfirmation={setConfirmation} revision={actionRevision ?? undefined}/>
          </TicketActivity>
          {canCommunicate && <TicketEditors composer={composer} locked={locked} updatedReply={updatedReply} replyChanged={replyChanged}
            forwarding={forwarding} draftNote={draft.current?.note} draftActions={draftActions} sendMessage={sendMessage}/>}
        </>}
      </div>
    </Panel>
    <TicketDetails ticketId={ticketId} revision={revision} projectId={project.id} ticket={ticket} zammad={zammad} failed={Boolean(problem)}
      conversation={conversation} request={request} setConfirmation={setConfirmation}>{reference}</TicketDetails>
    {confirmation && (!pendingDelivery || actionRevision) && <ConfirmDialog confirmation={confirmation} run={run}
      dismiss={()=>setConfirmation(undefined)} fallbackFocus={zammadPanel}/>}
  </div>;
}

function TicketDetails({ticketId,revision,projectId,ticket,zammad,failed,conversation,request,setConfirmation,children}:{
  ticketId:number|null; revision:string|null; projectId:string; ticket:Conversation['ticket']; zammad:boolean; failed:boolean;
  conversation:{outgoing:Conversation['outgoing']}|null; request:RequestZammad;
  setConfirmation:(confirmation:Confirmation)=>void; children:ReactNode;
}) {
  const unlinkHint=useId();
  const waiting=zammad && !conversation && !failed;
  return <aside className="communication-details" aria-label="Vorgangsdetails">
    {ticketId && <Panel title="Ticketdetails">
      <div className="panel-body communication-reference communication-ticket-details">
        {ticket ? <a href={ticket.url} target="_blank" rel="noreferrer">Ticket {ticket.number} öffnen</a> : <p className="subtle">Ticket-ID {ticketId}</p>}
        {conversation?.outgoing.length ? <p className="subtle">
          Die Verknüpfung bleibt bestehen, weil für dieses Ticket Sendeversuche vorliegen.
        </p> : <button type="button" className="danger" disabled={waiting || !revision}
          aria-describedby={waiting?unlinkHint:undefined}
          onClick={event=>setConfirmation({
            actionKey:'zammad-unlink:'+projectId+':'+ticketId,
            title:'Ticketverknüpfung lösen',
            description:'Die Zuordnung zu Zammad-Ticket '+(ticket?.number ?? ticketId)+' wird aus dem Projekt entfernt. Das Ticket bleibt in Zammad erhalten.',
            actionLabel:'Verknüpfung lösen',danger:true,
            trigger:event.currentTarget,
            submit:()=>request('unlink',{id:ticketId,revision}),
            feedback:'Ticketverknüpfung gelöst.',
          })}>Ticketverknüpfung lösen</button>}
        {waiting && <p id={unlinkHint} className="subtle">Die Verknüpfung lässt sich lösen, sobald der Ticketverlauf geprüft ist.</p>}
      </div>
    </Panel>}
    {children}
  </aside>;
}
