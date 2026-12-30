import { expect,test } from 'bun:test';

const database=process.env.DATABASE_URL;
if (!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');

const {db,first}=await import('../src/server/db');
const {createAccount,createToken}=await import('../src/server/auth');
const {handle}=await import('../src/server/api');
const {saveCore}=await import('../src/server/core');

test('Zammad bestätigt nur die dokumentierte Artikelanlage für das verknüpfte Ticket',async()=>{
  const suffix=crypto.randomUUID();
  const staff=await createAccount({email:`${suffix}@example.test`,name:'Musterperson',password:'muster-test-passwort',role:'admin'});
  const token=await createToken(staff!,{label:'Artikelanlage prüfen',scope:'write'});
  const contact=await saveCore('contacts',{name:'Musterkontakt'}) as {id:string};
  const project=await saveCore('projects',{name:'Büroinstallation',contact_id:contact.id}) as {id:string};
  const ticket=382047;
  const posted:Array<Record<string,unknown>>=[];
  const confirmedEmail={id:71,ticket_id:ticket,type:'email',sender:'Agent',internal:false};
  const confirmedNote={id:72,ticket_id:ticket,type:'note',sender:'Agent',internal:true};
  let postResponse:Record<string,unknown>=confirmedEmail;
  let postStatus=201;
  let history:Array<Record<string,unknown>>=[];
  const service=Bun.serve({port:0,hostname:'127.0.0.1',async fetch(request){
    const path=new URL(request.url).pathname;
    if(path===`/api/v1/tickets/${ticket}`) return Response.json({id:ticket,number:'1042',title:'Musteranfrage'});
    if(path===`/api/v1/ticket_articles/by_ticket/${ticket}`) return Response.json(history);
    if(path==='/api/v1/mentions') return Response.json({mentions:[]});
    if(path==='/api/v1/ticket_articles' && request.method==='POST') {
      const draft=await request.json() as Record<string,unknown>;
      posted.push(draft);
      return Response.json({body:draft.body,...postResponse},{status:postStatus});
    }
    return new Response(null,{status:404});
  }});
  const previousUrl=process.env.ZAMMAD_URL;
  const previousToken=process.env.ZAMMAD_TOKEN;
  const call=(action:string,body:object)=>handle(new Request(`http://desk.local/api/v1/projects/${project.id}/zammad/${action}`,{
    method:'POST',headers:{Authorization:`Bearer ${token.token}`,'Content-Type':'application/json'},body:JSON.stringify(body),
  }));
  const payload=Buffer.from('%PDF-1.7\nMusterangebot').toString('base64');
  const stored=(id:string)=>first<{status:string;article_id:number|null;attachment_data:string|null}>(db,
    'SELECT status,article_id,attachment_data FROM outgoing WHERE id=$1',[id]);
  try {
    process.env.ZAMMAD_URL=service.url.origin;
    process.env.ZAMMAD_TOKEN='muster-zammad-token';
    const linked=await call('link',{id:ticket});
    expect(linked.status).toBe(201);
    const {revision}=await linked.json() as {revision:string};
    const email=(id:string)=>call('messages',{id,revision,recipient:'muster@example.test',subject:'Musterangebot',
      body:'Angebot anbei',attachment:{name:'Musterangebot.pdf',data:payload}});
    const mismatches=[
      {...confirmedEmail,type:'note',sender:'Customer'},
      {id:71,body:undefined},
      {...confirmedEmail,ticket_id:ticket+1},
      {...confirmedEmail,type:'note'},
      {...confirmedEmail,type:undefined},
      {...confirmedEmail,sender:'Customer'},
      {...confirmedEmail,internal:true},
      {...confirmedEmail,body:'Ältere Antwort\n\nDesk-Referenz: '+crypto.randomUUID()},
    ];
    for(const response of mismatches) {
      postResponse=response;
      const id=crypto.randomUUID();
      const before=posted.length;
      const result=await email(id);
      expect(result.status).toBe(201);
      expect(await result.json()).toMatchObject({status:'unknown'});
      expect(await stored(id)).toEqual({status:'unknown',article_id:null,attachment_data:payload});
      expect(posted.length).toBe(before+1);
    }
    postResponse=confirmedEmail;
    postStatus=200;
    const uncertain=crypto.randomUUID();
    expect(await (await email(uncertain)).json()).toMatchObject({status:'unknown'});
    const body=posted.at(-1)?.body;
    const checkAttempt=()=>call(`outgoing/${uncertain}`,{revision,retry:false});
    history=[{...confirmedEmail,id:75,type:'note',internal:true,body}];
    const count=posted.length;
    expect(await (await checkAttempt()).json()).toMatchObject({status:'unknown'});
    history=[{...confirmedEmail,id:76,internal:true,body}];
    expect(await (await checkAttempt()).json()).toMatchObject({status:'sent'});
    expect(await stored(uncertain)).toEqual({status:'sent',article_id:76,attachment_data:null});
    expect(posted.length).toBe(count);

    postStatus=201;
    const sent=crypto.randomUUID();
    expect(await (await email(sent)).json()).toMatchObject({status:'sent'});
    expect(await stored(sent)).toEqual({status:'sent',article_id:71,attachment_data:null});

    const note=(id:string)=>call('notes',{id,revision,ticketId:ticket,body:'Rückruf erbeten'});
    const mismatchedNotes=[
      {...confirmedNote,internal:false},{...confirmedNote,type:'phone'},{...confirmedNote,ticket_id:ticket+1},
      {...confirmedNote,body:'Andere Notiz\n\nDesk-Referenz: '+crypto.randomUUID()},
    ];
    for(const response of mismatchedNotes) {
      postResponse=response;
      expect(await (await note(crypto.randomUUID())).json()).toMatchObject({status:'unknown'});
    }
    postResponse=confirmedNote;
    const savedNote=crypto.randomUUID();
    expect(await (await note(savedNote)).json()).toMatchObject({status:'sent'});
    expect(await first(db,'SELECT article_id FROM zammad_note_attempts WHERE id=$1',[savedNote])).toEqual({article_id:72});
  } finally {
    if(previousUrl===undefined)delete process.env.ZAMMAD_URL; else process.env.ZAMMAD_URL=previousUrl;
    if(previousToken===undefined)delete process.env.ZAMMAD_TOKEN; else process.env.ZAMMAD_TOKEN=previousToken;
    service.stop(true);
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[token.id]);
  }
});
