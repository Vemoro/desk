import { expect,test } from 'bun:test';
import { db } from '../src/server/db';
import { saveCore } from '../src/server/core';
import { conversations,linkTicket,reviewOutgoing } from '../src/server/zammad';
import { confirmZammadTickets,previewZammadConfirmation } from '../src/server/zammad-legacy-confirmation';
import { assertTicketOrigin,assertTicketRevision,projectTicketLink,writeTicketLink } from '../src/server/zammad-ticket-link';

if (!process.env.DATABASE_URL || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) {
  throw new Error('Isolierte Zammad-Testdatenbank erforderlich.');
}

test('Projekt-Tickets sind je Zammad-Adresse eindeutig und eine Neuverknüpfung erhält einen neuen Stand',async()=>{
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'});
  const ids:string[]=[];
  const a={ticketId:481,origin:'https://zammad-a.example.test'};
  const b={ticketId:481,origin:'https://zammad-b.example.test'};
  try {
    for (const name of ['Muster A','Muster B','Muster Dublette']) {
      const project=await saveCore('projects',{name,contact_id:contact.id});
      ids.push(project.id);
    }
    const [projectA,projectB,duplicate]=ids;
    await db.begin(transaction=>writeTicketLink(transaction,projectA,a));
    await db.begin(transaction=>writeTicketLink(transaction,projectB,b));
    const previous=await projectTicketLink(projectA);
    expect(previous).toMatchObject(a);
    expect(await projectTicketLink(projectB)).toMatchObject(b);
    expect(()=>assertTicketOrigin(previous,b.origin)).toThrow('anderen Zammad-Adresse');
    await expect(db.begin(transaction=>writeTicketLink(transaction,duplicate,b)))
      .rejects.toMatchObject({errno:'23505'});
    await db.begin(transaction=>writeTicketLink(transaction,projectA,null));
    await db.begin(transaction=>writeTicketLink(transaction,projectA,a));
    const reconnected=await projectTicketLink(projectA);
    expect(reconnected).toMatchObject(a);
    expect(reconnected.revision).not.toBe(previous.revision);
    expect(()=>assertTicketRevision(reconnected,previous.revision!)).toThrow('Ticketverknüpfung hat sich geändert');
  } finally {
    await db.unsafe('DELETE FROM projects WHERE id=ANY($1::uuid[])',[ids]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
});

test('Eine fremde Ticketadresse zeigt nur den gespeicherten lokalen Sendeversuch',async()=>{
  const contact=await saveCore('contacts',{name:'Muster Kontakt'});
  const project=await saveCore('projects',{name:'Musterinstallation',contact_id:contact.id});
  const attempt=crypto.randomUUID();
  const original={url:process.env.ZAMMAD_URL,token:process.env.ZAMMAD_TOKEN};
  const previous={ticketId:482,origin:'https://zammad-a.example.test'};
  let requests=0;
  const other=Bun.serve({hostname:'127.0.0.1',port:0,fetch:()=>{
    requests++;
    return new Response(null,{status:404});
  }});
  try {
    await db.begin(transaction=>writeTicketLink(transaction,project.id,previous));
    await db.unsafe(`
      INSERT INTO outgoing(id,project_id,ticket_id,subject,body,recipient,status)
      VALUES ($1,$2,$3,'Musteranfrage','Synthetischer Versand','kontakt@example.test','unknown')
    `,[attempt,project.id,previous.ticketId]);
    process.env.ZAMMAD_URL=`http://127.0.0.1:${other.port}`;
    process.env.ZAMMAD_TOKEN='synthetischer-test-token';
    const snapshot=await conversations(project.id);
    expect(snapshot.articles).toEqual([]);
    expect(snapshot.outgoing).toHaveLength(1);
    expect(snapshot.outgoing[0]).toMatchObject({id:attempt,status:'unknown'});
    expect(snapshot.problem).toBe('Dieses Ticket gehört zu einer anderen Zammad-Adresse.');
    expect(snapshot).not.toHaveProperty('ticket');
    await expect(linkTicket(project.id,previous.ticketId)).rejects.toThrow('anderen Zammad-Adresse');
    const revision=(await projectTicketLink(project.id)).revision!;
    await expect(reviewOutgoing(project.id,attempt,true,revision)).rejects.toThrow('anderen Zammad-Adresse');
    expect(requests).toBe(0);
    process.env.ZAMMAD_URL='https://zammad.example.test/kein-basis-pfad';
    const invalid=await conversations(project.id);
    expect(invalid.articles).toEqual([]);
    expect(invalid.outgoing).toEqual(snapshot.outgoing);
    expect(invalid.problem).toBe('ZAMMAD_URL muss eine HTTPS-Basisadresse sein.');
    delete process.env.ZAMMAD_TOKEN;
    const disabled=await conversations(project.id);
    expect(disabled.articles).toEqual([]);
    expect(disabled.outgoing).toEqual(snapshot.outgoing);
    expect(disabled.problem).toBe('Zammad ist nicht eingerichtet.');
  } finally {
    if (original.url===undefined) delete process.env.ZAMMAD_URL; else process.env.ZAMMAD_URL=original.url;
    if (original.token===undefined) delete process.env.ZAMMAD_TOKEN; else process.env.ZAMMAD_TOKEN=original.token;
    await other.stop(true);
    await db.unsafe('DELETE FROM outgoing WHERE id=$1',[attempt]);
    await db.unsafe('DELETE FROM projects WHERE id=$1',[project.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
});

test('Die administrative Vorschau bestätigt Altzuordnungen vollständig und lässt sich erneut einlesen',async()=>{
  const contact=await saveCore('contacts',{name:'Muster Kontakt zur Altzuordnung'});
  const base=400_000_000+crypto.getRandomValues(new Uint32Array(1))[0]!%100_000_000;
  const projects:string[]=[];
  const origin='https://zammad-muster.example.test';
  try {
    for (const name of ['Musterlager','Büroinstallation','Doppelte Ticket-ID']) {
      projects.push((await saveCore('projects',{name,contact_id:contact.id})).id);
    }
    const [first,second,duplicate]=projects.sort();
    for (const [index,projectId] of [first,second].entries()) {
      await db.unsafe(`UPDATE projects SET zammad_ticket_id=$2,zammad_ticket_revision=gen_random_uuid() WHERE id=$1`,
        [projectId,base+index]);
    }
    await db.begin(transaction=>writeTicketLink(transaction,duplicate,{ticketId:base+1,origin}));
    const preview=await previewZammadConfirmation(origin+'/',[first,second]);
    expect(preview.origin).toBe(origin);

    await expect(confirmZammadTickets(preview)).rejects.toMatchObject({errno:'23505'});
    expect((await projectTicketLink(first)).origin).toBeNull();
    await db.begin(transaction=>writeTicketLink(transaction,duplicate,null));

    await db.unsafe('UPDATE projects SET zammad_ticket_revision=gen_random_uuid() WHERE id=$1',[second]);
    await expect(confirmZammadTickets(preview)).rejects.toThrow('seit der Vorschau geändert');
    expect((await projectTicketLink(first)).origin).toBeNull();
    const current=await previewZammadConfirmation(origin,[first,second]);
    expect(await confirmZammadTickets(current)).toEqual({origin,updated:2});
    expect(await confirmZammadTickets(current)).toEqual({origin,updated:0});
    expect(await projectTicketLink(first)).toMatchObject({origin,revision:current.projects[0].confirmedRevision,ticketId:base});
    expect(await projectTicketLink(second)).toMatchObject({origin,revision:current.projects[1].confirmedRevision,ticketId:base+1});
  } finally {
    await db.unsafe('DELETE FROM projects WHERE id=ANY($1::uuid[])',[projects]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
  }
});
