import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

const database=process.env.DATABASE_URL;
if(!database || !new URL(database).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

async function account() {
  return required(await createAccount({role:'admin',name:'Muster Kontaktanlage',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
}

function send(token:string,input:object,key?:string,expectedAccount?:string) {
  const headers=new Headers({Authorization:`Bearer ${token}`,'Content-Type':'application/json'});
  if(key!==undefined) headers.set('Idempotency-Key',key);
  if(expectedAccount!==undefined) headers.set('Desk-Expected-Account',expectedAccount);
  return handle(new Request('http://desk.local/api/v1/contacts',{method:'POST',headers,body:JSON.stringify(input)}));
}

async function created(response:Response) {
  expect(response.status).toBe(201);
  return await response.json() as {
    id:string; name:string; email:string; phone:string; notes:string; haben_id:string|null;
  };
}

async function contactsNamed(name:string) {
  return (await rows<{id:string}>(db,'SELECT id FROM contacts WHERE name=$1 ORDER BY id',[name])).map(row=>row.id);
}

test('Parallele Kontaktanlage mit normalisierten Angaben legt je Konto und Schlüssel einen Kontakt an',async()=>{
  const owner=await account();
  const [writer,secondWriter]=await Promise.all([
    createToken(owner,{label:'Kontaktanlage schreiben',scope:'write'}),
    createToken(owner,{label:'Kontaktanlage wiederholen',scope:'write'}),
  ]);
  const key=crypto.randomUUID();
  const input={name:`Muster ${crypto.randomUUID()}`,email:'kontakt@example.test',phone:'+49 30 555 0100',notes:'Rahmen abstimmen'};
  const padded={...input,name:` ${input.name} `,phone:` ${input.phone} `,notes:` ${input.notes} `};

  const [initial,concurrent]=await Promise.all([
    send(writer.token,input,key).then(created),
    send(secondWriter.token,padded,key).then(created),
  ]);
  expect(concurrent).toEqual(initial);
  expect(initial).toEqual({...input,id:expect.any(String),haben_id:null});
  expect(await contactsNamed(input.name)).toEqual([initial.id]);

  await db.unsafe('UPDATE contacts SET notes=$2 WHERE id=$1',[initial.id,'Später überarbeitete Notiz']);
  expect(await send(writer.token,input,key).then(created)).toEqual(initial);
  expect((await send(writer.token,{...input,notes:'Andere Notiz'},key)).status).toBe(409);
  expect(await contactsNamed(input.name)).toEqual([initial.id]);
});

test('Andere Konten und Kontaktanlagen ohne Schlüssel erzeugen eigene Kontakte',async()=>{
  const [owner,other]=await Promise.all([account(),account()]);
  const [writer,otherWriter]=await Promise.all([
    createToken(owner,{label:'Kontaktanlage eigenes Konto',scope:'write'}),
    createToken(other,{label:'Kontaktanlage zweites Konto',scope:'write'}),
  ]);
  const key=crypto.randomUUID();
  const input={name:`Muster ${crypto.randomUUID()}`};
  const initial=await send(writer.token,input,key,owner.id).then(created);
  expect((await send(otherWriter.token,input,key,owner.id)).status).toBe(403);
  expect(await contactsNamed(input.name)).toEqual([initial.id]);
  const otherResult=await send(otherWriter.token,input,key).then(created);
  expect(otherResult.id).not.toBe(initial.id);
  expect(await send(otherWriter.token,input,key).then(created)).toEqual(otherResult);
  const firstUnkeyed=await send(writer.token,input).then(created);
  const secondUnkeyed=await send(writer.token,input).then(created);
  expect(await contactsNamed(input.name)).toEqual([initial.id,otherResult.id,firstUnkeyed.id,secondUnkeyed.id].sort());
});

test('Ungültige Schlüssel und Kontaktdaten lassen sich ohne Anlage korrigieren',async()=>{
  const writer=await createToken(await account(),{label:'Kontaktanlage korrigieren',scope:'write'});
  const key=crypto.randomUUID();
  const input={name:`Muster ${crypto.randomUUID()}`};
  for(const invalidKey of ['', 'zwei Wörter', 'a'.repeat(129)]) {
    expect((await send(writer.token,input,invalidKey)).status).toBe(400);
  }
  const invalidInput={...input,email:'keine Mailadresse'};
  expect((await send(writer.token,invalidInput,key)).status).toBe(400);
  expect(await contactsNamed(input.name)).toEqual([]);
  const result=await send(writer.token,input,key).then(created);
  expect((await send(writer.token,invalidInput,key)).status).toBe(400);
  expect(await contactsNamed(input.name)).toEqual([result.id]);
});

test('Wiederholung einer Kontaktanlage benötigt ein aktives Konto mit Schreibzugriff',async()=>{
  const owner=await account();
  const [writer,reader]=await Promise.all([
    createToken(owner,{label:'Kontaktanlage schreiben',scope:'write'}),
    createToken(owner,{label:'Kontaktanlage lesen',scope:'read'}),
  ]);
  const key=crypto.randomUUID();
  const input={name:`Muster ${crypto.randomUUID()}`};
  const initial=await send(writer.token,input,key).then(created);
  expect((await send(reader.token,input,key)).status).toBe(403);
  await db.unsafe('UPDATE users SET blocked=true WHERE id=$1',[owner.id]);
  expect((await send(writer.token,input,key)).status).toBe(401);
  expect(await contactsNamed(input.name)).toEqual([initial.id]);
});
