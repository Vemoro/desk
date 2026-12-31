import { zammadTicketUrl } from '../zammad-ticket-url';
import { z } from 'zod';
import { db, first, rows, type Query } from './db';
import { DeskError } from './errors';
import { integration, integrationStatus, RemoteError } from './remote';
import { ticketId as projectTicketId, zammadHistoryUnavailableCode, zammadRecordId, type zammadMessage, type zammadNoteInput } from './contracts';
import { assertTicketOrigin, assertTicketRevision, projectTicketLink, ticketOriginProblem, ticketSchema, writeTicketLink } from './zammad-ticket-link';

import { assertTicketCreationRevision, clearTicketCreation, readTicketCreation, verifyTicketCreation } from './zammad-ticket-creation';
const attachmentSchema = z.object({ filename:z.string(), id:z.unknown().optional() });
const articleSchema = z.object({ id:zammadRecordId, body: z.string(), subject: z.string().nullable().optional(),
  from: z.string().nullable().optional(), created_at: z.string().optional(), content_type: z.string().optional(),
  attachments: z.array(attachmentSchema).optional() });
const articleMetadata = z.object({
  ticket_id:projectTicketId,
  type:z.string(),
  sender:z.string(),
  internal:z.boolean(),
  reply_to:z.string().nullable().optional(),
  message_id:z.string().nullable().optional(),
});
const emailAddress = z.email().max(254);
const atom = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+";
const dotAtom = `${atom}(?:\\.${atom})*`;
const messageId = z.string().max(998).regex(new RegExp(`^<${dotAtom}@(?:${dotAtom}|\\[[!-Z^-~]*\\])>$`));
type ArticleContext = {
  kind:'unknown'|'internal-note'|'internal'|'other'|'incoming-email'|'outgoing-email';
  sentEmail?:boolean;
  reply?:{recipient:string;subject:string;reference:string};
};
type Outgoing = { id: string; ticket_id: number; status: 'pending'|'unknown'|'sent'|'failed'; attempted_at: Date; attempt_key?: string;
  recipient: string | null; subject: string; body: string; attachment_name: string | null; attachment_data: string | null; in_reply_to: string | null };
const attemptTable=(note:boolean)=>note?'zammad_note_attempts':'outgoing';
const marker = (id: string) => `Desk-Referenz: ${id}`;
const notStored = (status:number,message:string)=>new DeskError(status,message,'zammad_message_not_stored');
const attachmentMissing = ()=>new DeskError(404,'Der Anhang gehört nicht zum aktuellen Ticket oder ist nicht mehr verfügbar.');

function attachmentName(name:string) {
  return name.toWellFormed().replace(/[\p{Cc}/\\]/gu,'_').trim().replace(/^\.+$/,'') || 'Anhang';
}

async function requireNoteAccess(remote:ReturnType<typeof integration>,id:number) {
  try {
    const result=await remote.request(`/mentions?mentionable_type=Ticket&mentionable_id=${id}`);
    if(!z.object({mentions:z.array(z.unknown())}).safeParse(result).success) {
      throw notStored(502,'Zammad hat den Lesezugriff auf Ticket-Erwähnungen nicht bestätigt.');
    }
  } catch(error) {
    if(!(error instanceof RemoteError)) throw error;
    throw notStored(502,'Interne Notizen benötigen in Zammad ein Agenten-Token mit Zugriff auf die Ticketgruppe.');
  }
}

function articleContext(source:unknown, article:z.infer<typeof articleSchema>, ticketId:number):ArticleContext {
  const metadata = articleMetadata.safeParse(source);
  if (!metadata.success || metadata.data.ticket_id !== ticketId) return {kind:'unknown'};
  const fields = metadata.data;
  const sentEmail=fields.type==='email' && (fields.sender==='Agent' || fields.sender==='System');
  if (fields.internal) return {kind:fields.type==='note' ? 'internal-note' : 'internal',sentEmail};
  if (fields.type !== 'email') return {kind:'other'};
  if (sentEmail) return {kind:'outgoing-email',sentEmail};
  if (fields.sender !== 'Customer') return {kind:'unknown'};

  const mailbox = (fields.reply_to?.trim() || article.from?.trim() || '');
  // Accept a single bare address or one address with a simple display name.
  const displayName = mailbox.match(/^(?:"[^"\r\n]*"|[^"<>,;\r\n]+)?\s*<([^<>]+)>$/);
  const recipient = emailAddress.safeParse(displayName ? displayName[1].trim() : mailbox);
  const reference = messageId.safeParse(fields.message_id);
  return {
    kind:'incoming-email',
    reply:recipient.success && reference.success ? {
      recipient:recipient.data,
      subject:article.subject?.trim().replace(/^(re\s*:\s*)+/i,'') || 'Antwort',
      reference:reference.data,
    } : undefined,
  };
}

async function requireUnusedTicket(transaction:Query,projectId:string,ticketId:number) {
  if (await first(transaction,`SELECT 1 FROM outgoing WHERE project_id=$1 AND ticket_id=$2
    UNION ALL SELECT 1 FROM zammad_note_attempts WHERE project_id=$1 AND ticket_id=$2 LIMIT 1`,[projectId,ticketId])) {
    throw new DeskError(409, 'Für dieses Ticket gibt es bereits einen Desk-Sendeversuch.');
  }
}

export async function checkZammadConnection(id: number) {
  const remote = integration('ZAMMAD');
  try {
    const ticket = ticketSchema.safeParse(await remote.request(`/tickets/${id}`));
    if (!ticket.success || ticket.data.id !== id) {
      throw new RemoteError('Zammad hat das Testticket nicht in der erwarteten Form geliefert.');
    }
    await loadArticles(remote, id);
    return { ok:true };
  } catch (error) {
    if (error instanceof RemoteError) {
      if (error.upstream === 401) {
        throw new DeskError(502, 'Zammad-Anmeldung abgelehnt (HTTP 401). Prüfe API-Token und Token-Zugriff sowie gegebenenfalls die vorgeschaltete Anmeldung.');
      }
      if (error.upstream === 403) {
        throw new DeskError(502, 'Zammad-Zugriff auf das Ticket oder den Verlauf verweigert (HTTP 403). Prüfe Token- und Gruppenrechte sowie gegebenenfalls den vorgeschalteten Zugang.');
      }
      if (error.upstream === 404) {
        throw new DeskError(502, 'Zammad findet das Ticket oder den Verlauf nicht.');
      }
    }
    throw error;
  }
}

export async function linkTicket(projectId:string,link:number,options:{creationRevision?:string;expectedUnlinked?:true}={}) {
  const remote = integration('ZAMMAD');
  return db.begin(async (transaction) => {
    const current=await projectTicketLink(projectId,transaction);
    const creation=await readTicketCreation(projectId,transaction);
    if(options.expectedUnlinked && (current.ticketId || creation)) {
      throw new DeskError(409,'Das Projekt hat inzwischen ein Ticket oder eine offene Ticketanlage. Lade die Ansicht erneut.','zammad_ticket_create_changed');
    }
    assertTicketCreationRevision(creation,options.creationRevision,remote);
    if (current.ticketId) {
      assertTicketOrigin(current,remote.origin);
      if (current.ticketId!==link) await requireUnusedTicket(transaction,projectId,current.ticketId);
    }
    const result=await remote.request(`/tickets/${link}`);
    const ticket=ticketSchema.parse(result);
    if (ticket.id !== link) {
      throw new RemoteError('Zammad hat eine abweichende Ticket-ID geliefert.');
    }
    if(creation) await verifyTicketCreation(creation,remote,link,result);
    const revision=current.ticketId===ticket.id ? current.revision :
      (await writeTicketLink(transaction,projectId,{ticketId:ticket.id,origin:remote.origin})).revision;
    if(creation) await clearTicketCreation(projectId,creation.id,transaction);
    return {...ticket,revision,url:zammadTicketUrl(remote.origin,ticket.id)};
  });
}

export async function unlinkTicket(projectId: string, expectedId: number, revision:string) {
  return db.begin(async (transaction) => {
    const current=await projectTicketLink(projectId,transaction);
    assertTicketRevision(current,revision);
    if (current.ticketId!==expectedId) throw new DeskError(409,'Die Ticketverknüpfung hat sich geändert.','zammad_ticket_link_changed');
    await requireUnusedTicket(transaction,projectId,expectedId);
    await writeTicketLink(transaction,projectId,null);
    return { ok:true };
  });
}

type AttemptSummary=Pick<Outgoing,'id'|'status'|'recipient'|'subject'|'attempted_at'>;

export class ZammadHistoryUnavailable extends DeskError {
  constructor(message:string,public readonly revision:string,public readonly outgoing:AttemptSummary[]) {
    super(502,message,zammadHistoryUnavailableCode);
  }
}

export async function conversations(projectId: string) {
  const link=await projectTicketLink(projectId);
  if (!link.ticketId) return {articles:[],outgoing:[]};
  const readOutgoing=()=>rows<AttemptSummary>(db,`SELECT id,status,recipient,subject,attempted_at FROM outgoing WHERE project_id=$1 AND ticket_id=$2
    UNION ALL SELECT id,status,recipient,subject,attempted_at FROM zammad_note_attempts WHERE project_id=$1 AND ticket_id=$2
    ORDER BY attempted_at DESC LIMIT 30`,[projectId,link.ticketId]);
  if (!integrationStatus().zammad) {
    return {articles:[],outgoing:await readOutgoing(),problem:'Zammad ist nicht eingerichtet.'};
  }
  let remote:ReturnType<typeof integration>;
  try {
    remote=integration('ZAMMAD');
  } catch (error) {
    if (error instanceof DeskError && error.status===503) return {articles:[],outgoing:await readOutgoing(),problem:error.message};
    throw error;
  }
  const problem=ticketOriginProblem(link,remote.origin);
  if (problem) return {articles:[],outgoing:await readOutgoing(),problem};
  try {
    const [ticket, history] = await Promise.all([
      remote.request(`/tickets/${link.ticketId}`),
      loadArticles(remote,link.ticketId),
    ]);
    const parsed=ticketSchema.safeParse(ticket);
    if (!parsed.success) throw new RemoteError('Zammad hat kein gültiges Ticket geliefert.');
    if (parsed.data.id!==link.ticketId) throw new RemoteError('Zammad hat eine abweichende Ticket-ID geliefert.');
    const outgoing=await readOutgoing();
    assertTicketRevision(await projectTicketLink(projectId),link.revision);
    return {ticket:{...parsed.data,revision:link.revision,url:zammadTicketUrl(remote.origin,link.ticketId)},
      articles:history.map(({article})=>article),outgoing};
  } catch(error) {
    if (!(error instanceof RemoteError)) throw error;
    const outgoing=await readOutgoing();
    assertTicketRevision(await projectTicketLink(projectId),link.revision);
    throw new ZammadHistoryUnavailable(error.message,link.revision,outgoing);
  }
}

async function loadArticles(remote: ReturnType<typeof integration>, id: number) {
  const source = await remote.request(`/ticket_articles/by_ticket/${id}`);
  const articles = z.array(articleSchema).safeParse(source);
  if (!Array.isArray(source) || !articles.success) throw new RemoteError('Zammad hat keinen gültigen Nachrichtenverlauf geliefert.');
  const articleTicket=z.object({ticket_id:z.unknown().optional()});
  if (source.some(entry=>{
    const ticket=articleTicket.parse(entry).ticket_id;
    return ticket!==undefined && ticket!==id;
  })) throw new RemoteError('Zammad hat Nachrichten aus einem abweichenden Ticket geliefert.');
  return articles.data.map((article,index)=>{
    const context = articleContext(source[index],article,id);
    const attachments=article.attachments?.map(item=>{
      const identifier=zammadRecordId.safeParse(item.id);
      return {filename:attachmentName(item.filename),...(identifier.success ? {id:identifier.data} : {})};
    });
    return {
      sentEmail:context.sentEmail===true,
      article:{...article,attachments,kind:context.kind,...(context.reply ? {
        reply:{recipient:context.reply.recipient,subject:context.reply.subject},
      } : {})},
    };
  });
}

export async function downloadAttachment(projectId:string,ticketId:number,articleId:number,attachmentId:number,revision:string,signal:AbortSignal) {
  const link=await projectTicketLink(projectId);
  if(link.ticketId!==ticketId || link.revision!==revision) throw attachmentMissing();
  const remote=integration('ZAMMAD');
  assertTicketOrigin(link,remote.origin);
  try {
    const article=articleSchema.extend({ticket_id:projectTicketId}).safeParse(await remote.request(`/ticket_articles/${articleId}`));
    if(!article.success || article.data.id!==articleId || article.data.ticket_id!==ticketId) throw attachmentMissing();
    const file=article.data.attachments?.find(item=>item.id===attachmentId);
    if(!file) throw attachmentMissing();
    const upstream=await remote.download(`/ticket_attachment/${ticketId}/${articleId}/${attachmentId}`,signal);
    async function requireCurrentLink() {
      const current=await projectTicketLink(projectId);
      if(current.revision!==revision || current.ticketId!==ticketId || current.origin!==link.origin) throw attachmentMissing();
    }
    try {
      await requireCurrentLink();
      if(upstream.status!==200 || !upstream.body) throw new RemoteError('Zammad hat keine vollständige Datei geliefert.');
      const filename=encodeURIComponent(attachmentName(file.filename)).replace(/['()*]/g,character=>
        `%${character.charCodeAt(0).toString(16).toUpperCase()}`);
      let firstChunk=true;
      const checkedBody=upstream.body.pipeThrough(new TransformStream<Uint8Array,Uint8Array>({
        async transform(chunk,controller) {
          if (firstChunk) {
            await requireCurrentLink();
            firstChunk=false;
          }
          controller.enqueue(chunk);
        },
        flush:requireCurrentLink,
      }),{signal});
      return new Response(checkedBody,{headers:{
        'Content-Type':'application/octet-stream',
        'Content-Disposition':`attachment; filename="Anhang"; filename*=UTF-8''${filename}`,
        'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff',
      }});
    } catch(error) {
      await upstream.body?.cancel().catch(()=>{});
      throw error;
    }
  } catch(error) {
    if(error instanceof RemoteError && (error.upstream===403 || error.upstream===404)) throw attachmentMissing();
    throw error;
  }
}

export async function send(projectId: string, input: z.infer<typeof zammadMessage> | z.infer<typeof zammadNoteInput>) {
  const note='ticketId' in input ? input : undefined;
  const message='recipient' in input ? input : undefined;
  const table=attemptTable(Boolean(note));
  const {remote,saved} = await db.begin(async (transaction) => {
    const link=await projectTicketLink(projectId,transaction);
    assertTicketRevision(link,input.revision);
    const {ticketId}=link;
    if (!ticketId) throw notStored(409, 'Zuerst ein Zammad-Ticket verknüpfen.');
    if (note && note.ticketId!==ticketId) throw notStored(409, 'Die Ticketverknüpfung hat sich geändert.');
    const remote = integration('ZAMMAD');
    assertTicketOrigin(link,remote.origin);
    if (await first(transaction,`SELECT 1 FROM ${attemptTable(!note)} WHERE id=$1 AND project_id=$2`,[input.id,projectId])) {
      throw notStored(409,'Diese Vorgangs-ID gehört zu einer anderen Nachrichtenart.');
    }
    if(note) {
      if(await first(transaction,`SELECT 1 FROM ${table} WHERE id=$1 AND project_id=$2`,[input.id,projectId])) return {remote,saved:undefined};
      await requireNoteAccess(remote,ticketId);
    }
    if (message?.attachment && !Buffer.from(message.attachment.data,'base64').subarray(0,5).equals(Buffer.from('%PDF-'))) {
      throw notStored(400, 'Der Anhang muss ein PDF sein.');
    }
    let reference: string | null = null;
    if (message?.replyArticleId !== undefined) {
      const existing = await first(transaction,`SELECT 1 FROM ${table} WHERE id=$1 AND project_id=$2`,[message.id,projectId]);
      if (existing) return {remote,saved:undefined};
      let source:unknown;
      try {
        source = await remote.request(`/ticket_articles/${message.replyArticleId}`);
      } catch (error) {
        if (!(error instanceof RemoteError)) throw error;
        if (error.upstream === 403 || error.upstream === 404) {
          throw notStored(409,'Die Nachricht gehört nicht zum aktuellen Ticket oder ist nicht mehr verfügbar.');
        }
        throw notStored(502,error.message);
      }
      const article = articleSchema.safeParse(source);
      const reply = article.success && article.data.id === message.replyArticleId
        ? articleContext(source,article.data,ticketId).reply : undefined;
      if (!reply || reply.recipient !== message.recipient) {
        throw notStored(409,'Die Nachricht oder ihre Antwortadresse passt nicht zum aktuellen Ticket. Lade den Verlauf erneut.');
      }
      reference = reply.reference;
    }
    const saved = await first<Outgoing>(transaction, `INSERT INTO ${table}(id,project_id,ticket_id,subject,body,recipient,attachment_name,attachment_data,in_reply_to,status)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,'pending') ON CONFLICT(id) DO NOTHING RETURNING *`,
      [input.id,projectId,ticketId,message?.subject ?? 'Interne Notiz',input.body,message?.recipient ?? null,message?.attachment?.name ?? null,message?.attachment?.data ?? null,reference]);
    return {remote,saved};
  });
  if (!saved) return reviewOutgoing(projectId,input.id,false,input.revision,Boolean(note));
  return deliver(remote,saved);
}

export async function reviewOutgoing(projectId: string, id: string, retry: boolean, revision:string, expectedNote?:boolean) {
  const select=(note:boolean)=>`SELECT *,attempted_at::text AS attempt_key FROM ${attemptTable(note)} WHERE id=$1 AND project_id=$2`;
  const query=expectedNote===undefined ? `${select(false)} UNION ALL ${select(true)}` : select(expectedNote);
  const current = await first<Outgoing>(db,query,[id,projectId]);
  if (!current) throw new DeskError(404,'Der Sendeversuch wurde nicht gefunden.','zammad_attempt_not_found');
  const note=current.recipient===null;
  const link=await projectTicketLink(projectId);
  assertTicketRevision(link,revision);
  if (link.ticketId!==current.ticket_id) throw new DeskError(409,'Der Sendeversuch gehört zu einem anderen Ticket.');
  if (current.status === 'sent') return { id, status:'sent' };
  const remote = integration('ZAMMAD');
  assertTicketOrigin(link,remote.origin);
  const match = (await loadArticles(remote,current.ticket_id)).find(({article,sentEmail}) =>
    (note ? article.kind==='internal-note' : sentEmail) && article.body.includes(marker(id)));
  if (match) {
    await updateOutgoing(id,note,'sent',match.article.id);
    return { id,status:'sent' };
  }
  if (!retry) return { id,status:current.status };
  if (current.status !== 'failed' && Date.now() - +current.attempted_at < 60_000) {
    throw new DeskError(409, 'Mindestens eine Minute warten und den Ticketverlauf erneut prüfen.');
  }
  if(note) await requireNoteAccess(remote,current.ticket_id);
  const claimed = await first<Outgoing>(db, `UPDATE ${attemptTable(note)} SET status='pending',attempted_at=now()
    WHERE id=$1 AND status=$2 AND attempted_at=($3::text)::timestamptz RETURNING *`,[id,current.status,current.attempt_key]);
  if (!claimed) throw new DeskError(409, 'Der Sendeversuch wurde inzwischen aktualisiert.');
  return deliver(remote,claimed);
}

const createdArticleSchema=articleMetadata.extend({id:zammadRecordId,body:z.string()});

function confirmedArticleId({data,status}:{data:unknown;status:number},attempt:Outgoing,note:boolean) {
  const article=createdArticleSchema.parse(data);
  if(status!==201 || article.ticket_id!==attempt.ticket_id || article.sender!=='Agent'
    || article.type!==(note?'note':'email') || article.internal!==note
    || article.body.trimEnd().split(/\r?\n/).at(-1)!==marker(attempt.id)) {
    throw new RemoteError('Zammad hat die erwartete Artikelanlage nicht bestätigt.');
  }
  return article.id;
}

async function deliver(remote: ReturnType<typeof integration>, current: Outgoing) {
  const note=current.recipient===null;
  let articleId: number;
  try {
    const result = await remote.requestJson('/ticket_articles','POST',{
      ticket_id:current.ticket_id, subject:current.subject,
      body:`${current.body}\n\n${marker(current.id)}`,sender:'Agent',content_type:'text/plain',
      ...(note ? {type:'note',internal:true} : {type:'email',internal:false,to:current.recipient}),
      ...(current.in_reply_to ? { in_reply_to:current.in_reply_to } : {}),
      ...(current.attachment_name ? { attachments:[{ filename:current.attachment_name,data:current.attachment_data,'mime-type':'application/pdf' }] } : {}),
    });
    articleId = confirmedArticleId(result,current,note);
  } catch (error) {
    const status = error instanceof RemoteError && error.upstream && error.upstream >= 400 && error.upstream < 500 ? 'failed' : 'unknown';
    await updateOutgoing(current.id,note,status);
    return { id:current.id,status };
  }
  await updateOutgoing(current.id,note,'sent',articleId);
  return { id:current.id,status:'sent' };
}

async function updateOutgoing(id: string, note:boolean,status: string, article?: number) {
  await db.unsafe(`UPDATE ${attemptTable(note)} SET status=$2,article_id=$3,
    attachment_data=CASE WHEN $2='sent' THEN NULL ELSE attachment_data END
    WHERE id=$1 AND status<>'sent'`,[id,status,article ?? null]);
}
