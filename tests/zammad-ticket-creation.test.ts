import { expect,test } from 'bun:test';
import { createAccount,createToken } from '../src/server/auth';
import { db } from '../src/server/db';
import { handle } from '../src/server/api';
import { saveCore } from '../src/server/core';
import { projectTicketLink } from '../src/server/zammad-ticket-link';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');

const ticketInput={title:'Büroinstallation',customer:'kunde@example.test',note:'Termin noch abstimmen.'};
type Ticket = {id:number;note:string;preferences?:Record<string,string>};
type StubArticle={id:number;body:string};
type StubPost = (ticket:Ticket)=>Response|Promise<Response>;

async function checkTicketCreation(check:(fixture:Awaited<ReturnType<typeof ticketFixture>>)=>Promise<void>) {
  const fixture=await ticketFixture();
  try { await check(fixture); }
  finally { await fixture.close(); }
}

async function ticketFixture() {
  const staff=(await createAccount({email:crypto.randomUUID()+'@example.test',name:'Musterperson',
    password:'muster-test-passwort',role:'admin'}))!;
  const write=await createToken(staff,{label:'Ticketanlage schreiben',scope:'write'});
  const read=await createToken(staff,{label:'Ticketanlage lesen',scope:'read'});
  const contact=await saveCore('contacts',{name:'Musterkontakt'});
  const project=await saveCore('projects',{name:'Musterauftrag',contact_id:contact.id});
  const prior={url:process.env.ZAMMAD_URL,token:process.env.ZAMMAD_TOKEN};
  const requests:string[]=[];
  const base=600000000+Math.trunc(Math.random()*100000000);
  const known=new Map<number,Ticket>();
  const articles=new Map<number,StubArticle[]>();
  const returned=(id:number)=>Response.json({id,number:String(id),title:ticketInput.title},{status:201});
  let posts=0;
  let replyToLogin:()=>Response|Promise<Response>=()=>Response.json({id:42});
  let replyToPost:StubPost=ticket=>{
    known.set(ticket.id,ticket);
    return returned(ticket.id);
  };
  const server=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(request){
    const path=new URL(request.url).pathname;
    requests.push(request.method+' '+path);
    if(request.method==='GET' && path==='/api/v1/users/me') return replyToLogin();
    if(request.method==='POST' && path==='/api/v1/tickets') {
      const body=await request.json() as {article:{body:string;internal:boolean;type:string};preferences:Record<string,string>};
      if (!body.article.internal || body.article.type!=='note') throw new Error('Die Erstnotiz ist intern.');
      return replyToPost({id:base+ ++posts,note:body.article.body,preferences:body.preferences});
    }
    const match=path.match(/^\/api\/v1\/(tickets|ticket_articles\/by_ticket)\/(\d+)$/);
    const ticket=match && known.get(Number(match[2]));
    if(!ticket) return new Response(null,{status:404});
    if(match[1]==='tickets') return Response.json({id:ticket.id,number:String(ticket.id),title:ticketInput.title,preferences:ticket.preferences});
    const notes=articles.get(ticket.id) ?? [{id:50,body:ticket.note}];
    return Response.json(notes.map(note=>({...note,ticket_id:ticket.id,type:'note',sender:'Agent',internal:true})));
  }});
  process.env.ZAMMAD_URL=server.url.origin;
  process.env.ZAMMAD_TOKEN='muster-zammad-token';
  async function call(suffix:string,body?:object,token=write.token) {
    return handle(new Request('http://desk.local/api/v1/projects/'+project.id+'/zammad/'+suffix,{
      method:body?'POST':'GET',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      ...(body && {body:JSON.stringify(body)}),
    }));
  }
  async function close() {
    server.stop(true);
    if(prior.url===undefined) delete process.env.ZAMMAD_URL; else process.env.ZAMMAD_URL=prior.url;
    if(prior.token===undefined) delete process.env.ZAMMAD_TOKEN; else process.env.ZAMMAD_TOKEN=prior.token;
    await db.unsafe('DELETE FROM projects WHERE id=$1',[project.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
    await db.unsafe('DELETE FROM api_tokens WHERE id IN ($1,$2)',[write.id,read.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[staff.id]);
  }
  return {close,call,create:(body=ticketInput)=>call('tickets',body),link:(id:number,revision?:string)=>call('link',{id,creation_revision:revision}),
    status:async()=>await (await call('ticket-creation',undefined,read.token)).json(),
    writeToken:write.token,readToken:read.token,known,articles,base,returned,requests,projectId:project.id,
    postCount:()=>posts,replyToLogin:(reply:()=>Response|Promise<Response>)=>{replyToLogin=reply;},replyWith:(reply:StubPost)=>{replyToPost=reply;}};
}

test('Eine unlesbare Antwort nach externer Anlage löst keinen zweiten Ticket-POST aus',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(ticket=>{
      f.known.set(ticket.id,ticket);
      return new Response('synthetic malformed JSON',{status:201});
    });
    const first=await f.create();
    expect(first.status).toBe(502);
    expect(await first.json()).toMatchObject({code:'zammad_ticket_create_pending'});
    expect((await projectTicketLink(f.projectId)).ticketId).toBeNull();
    expect((await f.create()).status).toBe(409);
    expect(f.postCount()).toBe(1);
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    expect((await f.call('link',{id:f.base+1},f.readToken)).status).toBe(403);
    const {revision}=await f.status();
    const stored=f.known.get(f.base+1)!;
    expect(stored.note).toMatch(/^Termin noch abstimmen\.\n\nDesk-Ticketanlage [0-9a-f-]{36}$/);
    f.known.set(f.base+2,{id:f.base+2,note:ticketInput.note});
    expect((await f.link(f.base+2,revision)).status).toBe(409);
    expect(stored.note).not.toContain(revision);
    const link=await f.link(stored.id,revision);
    expect(link.status).toBe(201);
    expect(await link.json()).toMatchObject({id:stored.id});
    expect(await f.status()).toEqual({state:'idle'});
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(stored.id);
  });
});

test('Nur die nachgewiesene Kundenablehnung gibt den Vorgang für eine korrigierte Anlage frei',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(()=>Response.json({error:"Invalid email '"+ticketInput.customer+"' of customer"},{status:422}));
    const first=await f.create();
    expect(first.status).toBe(422);
    expect(await first.text()).not.toContain(ticketInput.customer);
    expect(await f.status()).toEqual({state:'idle'});
    f.replyWith(ticket=>f.returned(ticket.id));
    const retry=await f.create({...ticketInput,customer:'korrekt@example.test'});
    expect(retry.status).toBe(201);
    expect(await retry.json()).toMatchObject({id:f.base+2});
    expect((await f.create()).status).toBe(409);
    expect(f.postCount()).toBe(2);
  });
});

test('Ein anders begründetes 422 und eine fremde Instanz lassen den offenen Vorgang unangetastet',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(()=>Response.json({error:"Invalid email 'andere@example.test' of customer"},{status:422}));
    expect((await f.create()).status).toBe(502);
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    const original=process.env.ZAMMAD_URL;
    const foreign=Bun.serve({port:0,hostname:'127.0.0.1',fetch(request){
      f.requests.push('foreign: '+request.method);
      return new Response(null,{status:404});
    }});
    try {
      process.env.ZAMMAD_URL=foreign.url.origin;
      expect(await f.status()).toEqual({state:'different-origin'});
      expect((await f.create()).status).toBe(409);
      expect((await f.link(f.base+1)).status).toBe(409);
      expect(f.requests).toEqual(['GET /api/v1/users/me','POST /api/v1/tickets']);
    } finally { foreign.stop(true); process.env.ZAMMAD_URL=original; }
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    expect(f.postCount()).toBe(1);
  });
});

test('Eine zur Laufzeit konkurrierende Anlage sendet keinen zweiten POST und ein 502 bleibt ungeklärt',async()=>{
  await checkTicketCreation(async f=>{
    const entered=Promise.withResolvers<void>();
    const release=Promise.withResolvers<void>();
    f.replyWith(async ticket=>{
      f.known.set(ticket.id,ticket);
      entered.resolve();
      await release.promise;
      return new Response(null,{status:502});
    });
    const request=f.create();
    try {
      await entered.promise;
      expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
      expect((await f.create()).status).toBe(409);
      expect(f.postCount()).toBe(1);
    } finally { release.resolve(); await request; }
    expect((await request).status).toBe(502);
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    expect((await f.link(f.base+1,(await f.status()).revision)).status).toBe(201);
  });
});

test('Ein abgebrochener Zammad-Request lässt die Anlage offen',async()=>{
  await checkTicketCreation(async f=>{
    const fetch=globalThis.fetch;
    try {
      globalThis.fetch=Object.assign(async (input:Parameters<typeof fetch>[0],init?:Parameters<typeof fetch>[1])=>{
        if(new URL(String(input)).origin===process.env.ZAMMAD_URL && init?.method==='POST') {
          throw new DOMException('Synthetischer Verbindungsabbruch','AbortError');
        }
        return fetch(input,init);
      },{preconnect:fetch.preconnect});
      expect((await f.create()).status).toBe(502);
    } finally { globalThis.fetch=fetch; }
    expect((await f.create()).status).toBe(409);
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    expect(f.postCount()).toBe(0);
  });
});

test('Eine verspätete Zammad-Antwort überschreibt keine zwischenzeitlich entstandene Verknüpfung',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(async ticket=>{
      f.known.set(ticket.id,ticket);
      await db.unsafe('UPDATE projects SET zammad_ticket_id=$2,zammad_ticket_origin=$3,zammad_ticket_revision=gen_random_uuid() WHERE id=$1',
        [f.projectId,f.base+2,process.env.ZAMMAD_URL]);
      return f.returned(ticket.id);
    });
    expect((await f.create()).status).toBe(409);
    await db.unsafe('UPDATE projects SET zammad_ticket_id=NULL,zammad_ticket_origin=NULL,zammad_ticket_revision=NULL WHERE id=$1',[f.projectId]);
    expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
    expect((await f.create()).status).toBe(409);
    expect(f.postCount()).toBe(1);
    expect((await f.link(f.base+1,(await f.status()).revision)).status).toBe(201);
  });
});

test('Ein lokaler Zuordnungskonflikt nach externer Anlage lässt den Vorgang offen',async()=>{
  await checkTicketCreation(async f=>{
    const contact=await saveCore('contacts',{name:'Weiterer Musterkontakt'});
    const other=await saveCore('projects',{name:'Weiterer Musterauftrag',contact_id:contact.id});
    try {
      await db.unsafe(`UPDATE projects SET zammad_ticket_id=$2,zammad_ticket_origin=$3,
        zammad_ticket_revision=gen_random_uuid() WHERE id=$1`,[other.id,f.base+1,process.env.ZAMMAD_URL]);
      const first=await f.create();
      expect(first.status).toBe(502);
      expect(await first.json()).toMatchObject({code:'zammad_ticket_create_pending'});
      expect(await f.status()).toMatchObject({state:'pending',revision:expect.any(String)});
      expect((await f.create()).status).toBe(409);
      expect(f.postCount()).toBe(1);
      expect((await projectTicketLink(other.id)).ticketId).toBe(f.base+1);
      await db.unsafe('DELETE FROM projects WHERE id=$1',[other.id]);
      expect((await f.link(f.base+1,(await f.status()).revision)).status).toBe(201);
    } finally {
      await db.unsafe('DELETE FROM projects WHERE id=$1',[other.id]);
      await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
    }
  });
});

test('Ein nach Wiederherstellung veralteter Anlagenstand darf kein anderes Ticket verknüpfen',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(ticket=>{
      f.known.set(ticket.id,ticket);
      return new Response(null,{status:502});
    });
    expect((await f.create()).status).toBe(502);
    const {revision}=await f.status();
    expect((await f.link(f.base+1)).status).toBe(409);
    expect(f.requests).toEqual(['GET /api/v1/users/me','POST /api/v1/tickets']);
    const recovered=await f.link(f.base+1,revision);
    expect(recovered.status).toBe(201);
    f.known.set(f.base+8,{id:f.base+8,note:ticketInput.note});
    const count=f.requests.length;
    expect((await f.link(f.base+8,revision)).status).toBe(409);
    expect(f.requests).toHaveLength(count);
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(f.base+1);

    const linked=await recovered.json();
    expect((await f.call('unlink',{id:linked.id,revision:linked.revision})).status).toBe(201);
    expect((await f.create()).status).toBe(502);
    const current=(await f.status()).revision;
    expect(current).not.toBe(revision);
    const requestCount=f.requests.length;
    expect((await f.link(f.base+2,revision)).status).toBe(409);
    expect(f.requests).toHaveLength(requestCount);
    expect((await f.link(f.base+2,current)).status).toBe(201);
    expect(f.postCount()).toBe(2);
  });
});

test('Ein beim Zusammenführen verschobener Erstvermerk belegt kein anderes Zammad-Ticket',async()=>{
  await checkTicketCreation(async f=>{
    f.replyWith(ticket=>{
      f.known.set(ticket.id,ticket);
      return new Response('synthetic malformed JSON',{status:201});
    });
    expect((await f.create()).status).toBe(502);
    const {revision}=await f.status();
    const original=f.known.get(f.base+1)!;
    expect(original.preferences?.desk_ticket_creation_id).toBe(original.note.split('\n').at(-1)?.split(' ').at(-1));
    expect(original.preferences?.desk_ticket_creation_id).not.toBe(revision);
    const other=f.base+2;
    f.known.set(other,{id:other,note:'Anderer Vorgang',preferences:{desk_ticket_creation_id:crypto.randomUUID()}});
    f.articles.set(other,[{id:50,body:original.note},{id:60,body:'Notiz des Zieltickets'}]);
    expect((await f.link(other,revision)).status).toBe(409);
    expect((await projectTicketLink(f.projectId)).ticketId).toBeNull();

    // The original ticket can also be the destination of an older, unrelated ticket.
    f.articles.set(original.id,[{id:20,body:'Verschobene ältere Notiz'},{id:50,body:original.note}]);
    const match=await f.link(original.id,revision);
    expect(match.status).toBe(201);
    expect(await match.json()).not.toHaveProperty('preferences');
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(original.id);
    expect(f.postCount()).toBe(1);
  });
});

test('Ein altes leeres Browserformular ersetzt weder eine offene Anlage noch ein wiederhergestelltes Ticket',async()=>{
  await checkTicketCreation(async f=>{
    const original=f.base+1;
    const other=f.base+2;
    f.known.set(other,{id:other,note:'Unabhängiger Vorgang'});
    const stale=()=>f.call('link',{id:other,expected_unlinked:true});
    f.replyWith(ticket=>{
      f.known.set(ticket.id,ticket);
      return new Response('synthetic malformed JSON',{status:201});
    });
    expect((await f.create()).status).toBe(502);
    const beforeRecovery=f.requests.length;
    expect((await stale()).status).toBe(409);
    expect(f.requests).toHaveLength(beforeRecovery);
    expect((await f.link(original,(await f.status()).revision)).status).toBe(201);
    const afterRecovery=f.requests.length;
    expect((await stale()).status).toBe(409);
    expect(f.requests).toHaveLength(afterRecovery);
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(original);

    expect((await f.link(other)).status).toBe(201);
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(other);
  });
});

for(const upstream of [401,403]) {
  test('Zammad-Anmeldeablehnung '+upstream+' reserviert keine Ticketanlage',async()=>{
    await checkTicketCreation(async f=>{
      f.replyToLogin(()=>Response.json({error:'Nur für den Stub bestimmt'},{status:upstream}));
      const rejected=await f.create();
      expect(rejected.status).toBe(502);
      const body=await rejected.json();
      expect(body.code).toBe('zammad_ticket_create_login_unavailable');
      expect(body.error).toContain('Zammad-Anmeldung für die Ticketanlage abgelehnt.');
      expect(body.error).not.toContain('Nur für den Stub bestimmt');
      expect(await f.status()).toEqual({state:'idle'});
      expect((await projectTicketLink(f.projectId)).ticketId).toBeNull();
      expect(f.requests).toEqual(['GET /api/v1/users/me']);
      f.replyToLogin(()=>Response.json({id:42}));
      const created=await f.create();
      expect(created.status).toBe(201);
      expect((await projectTicketLink(f.projectId)).ticketId).toBe(f.base+1);
      expect(f.postCount()).toBe(1);
      expect(f.requests).toEqual(['GET /api/v1/users/me','GET /api/v1/users/me','POST /api/v1/tickets']);
    });
  });
}

test('Eine nicht auswertbare Anmeldeprüfung übermittelt keine Ticketdaten',async()=>{
  await checkTicketCreation(async f=>{
    for(const response of [
      () => new Response(null,{status:503}),
      () => new Response('Keine JSON-Antwort',{status:200}),
      () => Response.json({id:0}),
      () => Response.json({id:42},{status:201}),
    ]) {
      f.replyToLogin(response);
      const rejected=await f.create();
      expect(rejected.status).toBe(502);
      expect(await rejected.json()).toMatchObject({code:'zammad_ticket_create_login_unavailable'});
      expect(await f.status()).toEqual({state:'idle'});
    }
    expect(f.requests).toEqual(Array(4).fill('GET /api/v1/users/me'));
    expect(f.postCount()).toBe(0);
    expect((await projectTicketLink(f.projectId)).ticketId).toBeNull();
  });
});

test('Zwei erfolgreiche Anmeldeprüfungen reservieren zusammen nur eine Ticketanlage',async()=>{
  await checkTicketCreation(async f=>{
    const checked=Promise.withResolvers<void>();
    let checks=0;
    f.replyToLogin(async()=>{
      if(++checks===2) checked.resolve();
      await checked.promise;
      return Response.json({id:42});
    });
    const results=await Promise.all([f.create(),f.create()]);
    expect(results.map(result=>result.status).sort()).toEqual([201,409]);
    expect(checks).toBe(2);
    expect(f.postCount()).toBe(1);
    expect((await projectTicketLink(f.projectId)).ticketId).toBe(f.base+1);
  });
});
