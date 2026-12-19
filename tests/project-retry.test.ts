import { expect,test } from 'bun:test';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { projectResponse } from '../src/server/contracts';
import { saveCore } from '../src/server/core';
import { db,rows } from '../src/server/db';
import { required } from '../src/server/errors';

if(!new URL(process.env.DATABASE_URL!).pathname.endsWith('_test')) {
  throw new Error('Tests benötigen eine isolierte DATABASE_URL mit Endung _test.');
}

const endpoint='http://desk.local/api/v1/projects';

async function account(){
  return required(await createAccount({role:'admin',name:'Muster Projektanlage',
    email:`${crypto.randomUUID()}@example.test`,password:'muster-test-passwort'}));
}

function send(token:string,input:object,key?:string,expectedAccount?:string){
  const headers=new Headers({Authorization:`Bearer ${token}`,'Content-Type':'application/json'});
  if(key!==undefined) headers.set('Idempotency-Key',key);
  if(expectedAccount!==undefined) headers.set('Desk-Expected-Account',expectedAccount);
  return handle(new Request(endpoint,{method:'POST',headers,body:JSON.stringify(input)}));
}

async function created(response:Response){
  expect(response.status).toBe(201);
  return projectResponse.parse(await response.json());
}

async function projectsFor(contactId:string){
  return (await rows<{id:string}>(db,'SELECT id FROM projects WHERE contact_id=$1 ORDER BY id',[contactId])).map(row=>row.id);
}

test('Projektanlage speichert je Konto und Schlüssel genau eine unveränderte Antwort',async()=>{
  const owner=await account();
  const other=await account();
  const [writer,reader,otherWriter]=await Promise.all([
    createToken(owner,{label:'Projektanlage schreiben',scope:'write'}),
    createToken(owner,{label:'Projektanlage lesen',scope:'read'}),
    createToken(other,{label:'Zweites Konto',scope:'write'}),
  ]);
  const contact=await saveCore('contacts',{name:'Muster Projektkunde'});
  const key=crypto.randomUUID();
  const input={name:'Muster Werkstatt',contact_id:contact.id,notes:'Rahmen abstimmen',due:'2026-12-18'};

  const [initial,concurrent]=await Promise.all([
    send(writer.token,input,key).then(created),
    send(writer.token,{...input,name:' Muster Werkstatt '},key).then(created),
  ]);
  expect(concurrent).toEqual(initial);
  expect(await projectsFor(contact.id)).toEqual([initial.id]);
  await saveCore('projects',{notes:'Später überarbeitete Notiz'},initial.id);
  expect(await send(writer.token,input,key).then(created)).toEqual(initial);
  expect((await send(writer.token,{...input,notes:'Andere Notiz'},key)).status).toBe(409);
  expect((await send(reader.token,input,key)).status).toBe(403);
  expect((await send(writer.token,input,'ungültiger Schlüssel')).status).toBe(400);
  expect(await projectsFor(contact.id)).toEqual([initial.id]);

  const otherResult=await send(otherWriter.token,input,key).then(created);
  expect(otherResult.id).not.toBe(initial.id);
  expect(await send(otherWriter.token,input,key).then(created)).toEqual(otherResult);
  const newResult=await send(writer.token,input,crypto.randomUUID()).then(created);
  const firstLegacy=await send(writer.token,input).then(created);
  const secondLegacy=await send(writer.token,input).then(created);
  expect(await projectsFor(contact.id)).toEqual([initial.id,otherResult.id,newResult.id,firstLegacy.id,secondLegacy.id].sort());
});

test('Fehlgeschlagene Projektanlage verbraucht ihren Vorgangsschlüssel nicht',async()=>{
  const writer=await createToken(await account(),{label:'Projektanlage mit unbekanntem Kontakt',scope:'write'});
  const contact=await saveCore('contacts',{name:'Muster Korrektur'});
  const key=crypto.randomUUID();
  const input={name:'Muster Einbau',contact_id:contact.id};
  expect((await send(writer.token,{...input,contact_id:crypto.randomUUID()},key)).status).toBe(409);
  expect(await projectsFor(contact.id)).toEqual([]);
  const result=await send(writer.token,input,key).then(created);
  expect(await projectsFor(contact.id)).toEqual([result.id]);
});

test('Projektanlage lehnt ein gewechseltes Konto vor Anlage und Wiederholung ab',async()=>{
  const owner=await account();
  const other=await account();
  const [writer,otherWriter]=await Promise.all([
    createToken(owner,{label:'Ursprüngliches Konto',scope:'write'}),
    createToken(other,{label:'Gewechseltes Konto',scope:'write'}),
  ]);
  const contact=await saveCore('contacts',{name:'Muster Projektkunde beim Kontowechsel'});
  const input={name:'Muster Einbau',contact_id:contact.id};
  const key=crypto.randomUUID();

  const firstDenial=await send(otherWriter.token,input,key,owner.id);
  expect(firstDenial.status).toBe(403);
  expect(await firstDenial.json()).toEqual({
    error:'Das angemeldete Konto hat gewechselt. Melde dich mit dem ursprünglichen Konto an.',
  });
  expect(await projectsFor(contact.id)).toEqual([]);
  const initial=await send(writer.token,input,key,owner.id).then(created);

  expect((await send(otherWriter.token,input,key,owner.id)).status).toBe(403);
  expect(await send(writer.token,input,key,owner.id).then(created)).toEqual(initial);
  expect(await projectsFor(contact.id)).toEqual([initial.id]);
});
