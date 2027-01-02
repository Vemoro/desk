import { expect, test } from 'bun:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { z } from 'zod';
import { handle } from '../src/server/api';
import { createAccount,createToken } from '../src/server/auth';
import { saveCore } from '../src/server/core';
import { db } from '../src/server/db';

function* entries(value:unknown,path=''): Generator<[string,unknown]> {
  yield [path,value];
  if(!value || typeof value!=='object') return;
  for(const [key,child] of Object.entries(value)) {
    yield* entries(child,`${path}/${key.replaceAll('~','~0').replaceAll('/','~1')}`);
  }
}

async function specificationErrors(specification:Record<string,unknown>) {
  const byPath=new Map(entries(specification));
  const errors:string[]=[];
  for(const [path,value] of byPath) {
    if(!path.endsWith('/$ref') || typeof value!=='string') continue;
    try {
      if(value.startsWith('#') && byPath.has(decodeURIComponent(value.slice(1)))) continue;
    } catch {}
    errors.push(`${path}: Ungültige Referenz ${value}`);
  }
  if(errors.length) return errors;

  const result=await new Validator({allErrors:true}).validate(specification);
  if(!result.valid) {
    if(!Array.isArray(result.errors)) return [`/: ${result.errors}`];
    return result.errors.map(error=>`${error.instancePath||'/'}: ${error.message}`);
  }

  // Das OpenAPI-Dokumentschema prüft keine Schlüsselwörter der eingebetteten JSON-Schemata.
  const schemas=new Ajv2020({allErrors:true});
  for(const [path,schema] of byPath) {
    if(!/\/(?:content\/[^/]+|parameters\/\d+)\/schema$|^\/components\/schemas\/[^/]+$/.test(path)) continue;
    if(!schemas.validateSchema(schema as object|boolean)) {
      for(const error of schemas.errors ?? []) errors.push(`${path}${error.instancePath}: ${error.message}`);
    }
  }
  return errors;
}

async function servedSpecification(): Promise<Record<string,unknown> & {info:{title?:string}}> {
  const response=await handle(new Request('http://desk.local/api/v1/openapi.json'));
  expect(response.status).toBe(200);
  return response.json();
}

test('Der ausgelieferte API-Vertrag entspricht dem Schema seiner OpenAPI-Version',async()=>{
  expect(await specificationErrors(await servedSpecification())).toEqual([]);
});

test('OpenAPI beschreibt Projekt-PATCH mit optionalen Ausgangswerten und einem Feldkonflikt',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1projects~1{id}/patch';
  const input=route+'/requestBody/content/application~1json/schema';
  const expected=byPath.get(input+'/properties/expected_fields');
  expect(expected).toMatchObject({type:'object',properties:{notes:{type:'string'},invoice_ref:{type:'string'}}});
  expect(byPath.get(input+'/required')??[]).not.toContain('expected_fields');
  const conflict=route+'/responses/409/content/application~1json/schema/anyOf/0/properties';
  expect(byPath.get(conflict+'/code')).toMatchObject({const:'project_fields_conflict'});
  expect(byPath.get(conflict+'/current_fields')).toMatchObject({type:'object',minProperties:1});
});

test('OpenAPI beschreibt den optionalen Ausgangsstatus und den aktuellen Status beim Konflikt',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1projects~1{id}~1stage/patch';
  const input=route+'/requestBody/content/application~1json/schema';
  expect(byPath.get(input+'/properties/expected_stage')).toMatchObject({type:'string',enum:expect.arrayContaining(['offered','confirmed'])});
  expect(byPath.get(input+'/required')).toEqual(['stage']);
  const conflict=route+'/responses/409/content/application~1json/schema/anyOf/0/properties';
  expect(byPath.get(conflict+'/code')).toMatchObject({const:'project_stage_conflict'});
  expect(byPath.get(conflict+'/current_stage')).toMatchObject({type:'string'});
});

test('OpenAPI beschreibt Positionsänderungen mit fakultativer Vorbedingung und Konfliktwerten',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1lines~1{id}/patch';
  const input=route+'/requestBody/content/application~1json/schema';
  expect(byPath.get(input+'/properties/expected_fields')).toMatchObject({type:'object',properties:{
    kind:{enum:['buy','sell']},name:{type:'string'},quantity:{type:'integer'},unit_cents:{type:'integer'},
  }});
  expect(byPath.get(input+'/required')??[]).not.toContain('expected_fields');
  const conflict=route+'/responses/409/content/application~1json/schema/properties';
  expect(byPath.get(conflict+'/code')).toMatchObject({const:'calculation_fields_conflict'});
  expect(byPath.get(conflict+'/current_fields')).toMatchObject({type:'object',minProperties:1});
});

test('OpenAPI beschreibt Konflikte mit Referenzen beim Haben-Angebotsabgleich',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const conflict='/paths/~1projects~1{id}~1haben-offer/post/responses/409/content/application~1json/schema';
  expect(byPath.get(conflict+'/properties/code')).toMatchObject({const:'haben_offer_reference_conflict'});
  expect(byPath.get(conflict+'/required')).toEqual(['error']);
});

test('OpenAPI beschreibt die gemeinsame Vorbedingung für Reservierungs-Einzelaktionen',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1reservations~1{id}/patch';
  const body=route+'/requestBody/content/application~1json/schema';
  expect(byPath.get(body+'/required')).toEqual(['status']);
  expect(byPath.get(body+'/properties/expected')).toMatchObject({
    required:['status','period_revision'],additionalProperties:false,
  });
  expect(byPath.get(route+'/responses/409/content/application~1json/schema/properties/code'))
    .toMatchObject({const:'reservation_status_conflict'});
});

test('OpenAPI beschreibt das Entfernen einer vollständig bestätigten Kalkulationsposition',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1lines~1{id}~1remove/post';
  const input=route+'/requestBody/content/application~1json/schema';
  expect(byPath.get(input+'/required')).toEqual(['expected_fields']);
  expect(byPath.get(input+'/properties/expected_fields')).toMatchObject({
    required:['kind','name','quantity','unit_cents'],additionalProperties:false,
  });
  expect(byPath.get(route+'/responses/200/content/application~1json/schema/required')).toEqual(['id']);
  expect(byPath.has(route+'/responses/404')).toBe(true);
  expect(byPath.get(route+'/responses/409/content/application~1json/schema/properties/code'))
    .toMatchObject({const:'calculation_fields_conflict'});
  expect(byPath.get(route+'/responses/409/content/application~1json/schema/properties/current_fields/required'))
    .toEqual(['kind','name','quantity','unit_cents']);
  expect(byPath.has('/paths/~1lines~1{id}/delete')).toBe(true);
});

test('OpenAPI beschreibt den Fortschritt beim Haben-Kontaktimport mit Abruffehler',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const reply='/paths/~1haben~1contacts~1import/post/responses/502/content/application~1json/schema/anyOf';
  expect(byPath.get(reply)).toEqual([
    expect.objectContaining({required:['error','code','imported'],properties:expect.objectContaining({
      imported:expect.objectContaining({type:'integer',exclusiveMinimum:0}),
    })}),
    expect.objectContaining({required:['error']}),
  ]);
});

test('OpenAPI beschreibt lokale Sendeversuche bei nicht verfügbarem Zammad-Verlauf',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const reply='/paths/~1projects~1{id}~1zammad/get/responses/502/content/application~1json/schema';
  expect(byPath.get(reply+'/properties/code')).toMatchObject({const:'zammad_history_unavailable'});
  expect(byPath.get(reply+'/required')).toEqual(expect.arrayContaining(['error','code','revision','outgoing']));
  expect(byPath.get(reply+'/properties/outgoing/items/required')).toEqual(['id','status','recipient','subject','attempted_at']);
});

test('OpenAPI unterscheidet beim Controlling Standardzahlen und exakte Cent-Zeichenketten',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const route='/paths/~1projects~1{id}~1controlling/get';
  expect(byPath.get(route+'/parameters/1')).toMatchObject({
    name:'amount_format',in:'query',required:false,schema:{const:'exact'},
  });
  const response=byPath.get(route+'/responses/200/content/application~1json/schema/anyOf') as Array<{
    required:string[];properties:Record<string,{type:string;pattern?:string}>;
  }>;
  const fields=['planned_buy','planned_sell','actual','difference'];
  expect(response).toHaveLength(2);
  expect(response[0].required).toEqual(fields);
  expect(response[1].required).toEqual(fields);
  for(const field of fields) {
    expect(response[0].properties[field].type).toBe('number');
    expect(response[1].properties[field]).toMatchObject({type:'string',pattern:'^(?:0|-?[1-9][0-9]*)$'});
  }
});

test('OpenAPI beschreibt den eindeutigen Belegschlüssel im Kostenimport',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const schema='/paths/~1costs/post/requestBody/content/application~1json/schema/properties/entries';
  const description=byPath.get(schema+'/description');
  expect(description).toMatch(/Kombination aus Quelle und Belegreferenz.*innerhalb einer Anfrage.*einmal/);
  expect(description).toContain('U+FFFD');
});

test('OpenAPI beschreibt die gezielte Belegabfrage für die Importvorschau',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1costs~1import~1preview/post';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const request=schemas.compile(byPath.get(path+'/requestBody/content/application~1json/schema') as object);
  expect(request({entries:[{source:'haben-export',reference:'B-1'}]})).toBe(true);
  expect(request({entries:[{reference:'B-1'}]})).toBe(false);
  expect(byPath.get(path+'/responses/200/content/application~1json/schema/type')).toBe('array');
  expect(byPath.has(path+'/responses/201/description')).toBe(false);
});

test('OpenAPI beschreibt Anfrage, Ergebnis und Konflikt des geprüften Kostenimports',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1costs~1import~1checked/post';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const request=schemas.compile(byPath.get(path+'/requestBody/content/application~1json/schema') as object);
  const success=schemas.compile(byPath.get(path+'/responses/201/content/application~1json/schema') as object);
  const conflict=schemas.compile(byPath.get(path+'/responses/409/content/application~1json/schema') as object);
  const document={name:'Montagematerial',cents:1200,cost_center:''};
  const entry={source:'Muster',reference:'B-1',...document};
  expect(request({entries:[{...entry,expected_document:null}]})).toBe(true);
  expect(request({entries:[{...entry,expected_document:document}]})).toBe(true);
  expect(request({entries:[entry]})).toBe(false);
  expect(request({entries:[{...entry,expected_document:{name:document.name,cents:document.cents}}]})).toBe(false);
  expect(success([{...entry,id:crypto.randomUUID(),project_id:null,auto_assignment_blocked:false}])).toBe(true);
  const error={error:'Der Beleg wurde inzwischen geändert.',code:'cost_import_conflict',source:'Muster',reference:'B-1'};
  expect(conflict({...error,current_document:document})).toBe(true);
  expect(conflict({...error,current_document:null})).toBe(true);
  expect(conflict(error)).toBe(false);
  expect(conflict({error:'Unzulässige Zuordnung oder ungültiger Wert.'})).toBe(true);
  expect(byPath.get(path+'/security')).toEqual([{secureSession:[]},{session:[]},{token:[]}]);
});

test('OpenAPI beschreibt den optionalen erwarteten Zuordnungsstand für Kosten',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1costs~1{id}/patch/requestBody/content/application~1json/schema';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const validate=schemas.compile(byPath.get(path) as object);
  const project_id=crypto.randomUUID();
  expect(validate({project_id})).toBe(true);
  expect(validate({project_id,expected_assignment:{project_id:null,auto_assignment_blocked:true}})).toBe(true);
  expect(validate({project_id:null,expected_assignment:{project_id,auto_assignment_blocked:false}})).toBe(true);
  expect(validate({project_id,expected_assignment:{project_id:null}})).toBe(false);
  expect(validate({project_id,expected_assignment:{auto_assignment_blocked:false}})).toBe(false);
  expect(validate({project_id,expected_assignment:{project_id:'kein UUID',auto_assignment_blocked:false}})).toBe(false);
});

test('OpenAPI beschreibt den aktuellen Zuordnungsstand bei einem Kostenkonflikt',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1costs~1{id}/patch/responses/409/content/application~1json/schema';
  expect(byPath.has(path)).toBe(true);
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const validate=schemas.compile(byPath.get(path) as object);
  const conflict={error:'Die Zuordnung hat sich geändert.',code:'cost_assignment_conflict'};
  expect(validate({...conflict,current_assignment:{project_id:null,auto_assignment_blocked:true}})).toBe(true);
  expect(validate({...conflict,current_assignment:{project_id:crypto.randomUUID(),auto_assignment_blocked:false}})).toBe(true);
  expect(validate(conflict)).toBe(false);
  expect(validate({error:'Unzulässige Zuordnung oder ungültiger Wert.'})).toBe(true);
});

test('OpenAPI beschreibt die optionale Namensvoraussetzung und den aktuellen Lagerortnamen bei einem Konflikt',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1locations~1{id}/patch';
  const requestSchema=byPath.get(path+'/requestBody/content/application~1json/schema');
  const conflictSchema=byPath.get(path+'/responses/409/content/application~1json/schema');
  const schemas=new Ajv2020();
  const validateRequest=schemas.compile(requestSchema as object);
  expect(validateRequest({name:'Werkstatt Westflügel'})).toBe(true);
  expect(validateRequest({name:'Werkstatt Westflügel',expected_name:'Werkstatt'})).toBe(true);
  expect(validateRequest({name:'Werkstatt Westflügel',expected_name:null})).toBe(false);
  expect(validateRequest({expected_name:'Werkstatt'})).toBe(false);
  expect(conflictSchema).toBeDefined();
  const validateConflict=schemas.compile(conflictSchema as object);
  const change={error:'Der Lagerortname wurde geändert.',code:'location_name_conflict'};
  expect(validateConflict({...change,current_name:'Werkstatt Erdgeschoss'})).toBe(true);
  expect(validateConflict(change)).toBe(false);
  expect(validateConflict({...change,current_name:42})).toBe(false);
  expect(validateConflict({error:'Dieser Wert oder diese Zuordnung ist bereits vorhanden.'})).toBe(true);
});

test('OpenAPI beschreibt die optionale Kontaktvoraussetzung mit denselben Feldern wie die Änderungsanfrage',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1contacts~1{id}/patch/requestBody/content/application~1json/schema';
  const schemas=new Ajv2020({strictTypes:true,formats:{email:true}});
  const validate=schemas.compile(byPath.get(path) as object);
  expect(validate({})).toBe(true);
  expect(validate({expected_fields:{}})).toBe(true);
  expect(validate({phone:'+49 30 555 0110'})).toBe(true);

  const current={name:'Kontor Muster',email:'',phone:'+49 30\n555 0100',notes:'Rückruf am Vormittag.'};
  const target={name:'Kontor Muster GmbH',email:'kontakt@example.test',phone:'+49 30 555 0110',notes:''};
  expect(validate({...target,expected_fields:current})).toBe(true);
  for(const [field,value] of Object.entries(target)) {
    const raw=current[field as keyof typeof current];
    expect(validate({[field]:value,expected_fields:{[field]:raw}})).toBe(true);
    expect(validate({[field]:value,expected_fields:{}})).toBe(false);
    expect(validate({expected_fields:{[field]:raw}})).toBe(false);
    expect(validate({[field]:value,expected_fields:{[field]:null}})).toBe(false);
  }
  expect(validate({phone:target.phone,expected_fields:{phone:current.phone,email:current.email}})).toBe(false);
  expect(validate({phone:target.phone,expected_fields:{phone:current.phone,haben_id:''}})).toBe(false);
  expect(validate({phone:target.phone,expected_fields:{phone:current.phone,['__proto__']:'unerwarteter Schlüssel'}})).toBe(false);
});

test('OpenAPI beschreibt die gespeicherten Konfliktfelder in der HTTP-409-Kontaktantwort',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1contacts~1{id}/patch/responses/409/content/application~1json/schema';
  expect(byPath.has(path)).toBe(true);
  const validate=new Ajv2020().compile(byPath.get(path) as object);
  const conflict={error:'Kontaktfelder wurden inzwischen geändert.',code:'contact_fields_conflict'};
  expect(validate({...conflict,current_fields:{notes:''}})).toBe(true);
  expect(validate({...conflict,current_fields:{phone:'+49 30\n555 0100',email:'kontakt@example.test'}})).toBe(true);
  expect(validate(conflict)).toBe(false);
  expect(validate({...conflict,current_fields:{}})).toBe(false);
  expect(validate({...conflict,current_fields:{phone:123}})).toBe(false);
  expect(validate({...conflict,current_fields:{haben_id:'unbekannt'}})).toBe(false);
  expect(validate({...conflict,code:'location_name_conflict',current_fields:{name:'Muster'}})).toBe(false);
});

test('OpenAPI beschreibt Vorgangsschlüssel, erwartetes Konto und Antwort der Projektanlage',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const action='/paths/~1projects/post';
  expect(byPath.get(action+'/parameters')).toEqual([expect.objectContaining({
    name:'Idempotency-Key',in:'header',required:false,
    description:expect.stringMatching(/pro Konto und Endpunkt.*ursprüngliche Antwort.*HTTP 409/),
  }),expect.objectContaining({
    name:'Desk-Expected-Account',in:'header',required:false,
    description:expect.stringMatching(/Konto.*HTTP 403/),
  })]);
  expect(byPath.get(action+'/responses/201/content/application~1json/schema'))
    .toEqual(byPath.get('/paths/~1projects~1{id}/get/responses/200/content/application~1json/schema'));
  expect(byPath.has(action+'/responses/403')).toBe(true);
  expect(byPath.has(action+'/responses/409')).toBe(true);
});

test('OpenAPI beschreibt bestätigte Aufgaben und Kalkulationswerte bei der Projektanlage',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const action='/paths/~1projects/post';
  const body='/requestBody/content/application~1json/schema';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success,date:true,uri:true}});
  const validate=schemas.compile(byPath.get(action+body) as object);
  const ordinary={name:'Zweite Büroinstallation',contact_id:crypto.randomUUID()};
  const source_project_id=crypto.randomUUID();
  const card={id:crypto.randomUUID(),name:'Abnahme planen'};
  const line={id:crypto.randomUUID(),kind:'buy',name:'Montagematerial',quantity:2,unit_cents:725};
  expect(validate(ordinary)).toBe(true);
  expect(validate({...ordinary,preparation:{source_project_id,cards:[card]}})).toBe(true);
  expect(validate({...ordinary,preparation:{source_project_id,lines:[line]}})).toBe(true);
  expect(validate({...ordinary,preparation:{source_project_id,cards:[card],lines:[line]}})).toBe(true);
  expect(validate({...ordinary,preparation:{source_project_id}})).toBe(false);
  expect(validate({...ordinary,preparation:{source_project_id,cards:[],lines:[]}})).toBe(false);
  expect(validate({...ordinary,preparation:{source_project_id,cards:[{...card,status:'done'}]}})).toBe(false);
  expect(validate({...ordinary,preparation:{source_project_id,lines:[{...line,quantity:0}]}})).toBe(false);
  expect(byPath.has('/paths/~1projects~1{id}/patch'+body+'/properties/preparation')).toBe(false);
  const conflict=schemas.compile(byPath.get(action+'/responses/409/content/application~1json/schema') as object);
  for(const code of ['kanban_checklist_source_changed','calculation_copy_source_changed']) {
    expect(conflict({error:'Die Quelle hat sich geändert.',code})).toBe(true);
  }
});

test('OpenAPI beschreibt den Vorgangsschlüssel und das erwartete Konto der Kontaktanlage',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const action='/paths/~1contacts/post';
  expect(byPath.get(action+'/parameters')).toEqual([expect.objectContaining({
    name:'Idempotency-Key',in:'header',required:false,
    description:expect.stringMatching(/pro Konto und Endpunkt.*ursprüngliche Antwort.*HTTP 409/),
  }),expect.objectContaining({
    name:'Desk-Expected-Account',in:'header',required:false,
    description:expect.stringMatching(/Konto.*HTTP 403/),
  })]);
  expect(byPath.has(action+'/responses/201')).toBe(true);
  expect(byPath.has(action+'/responses/403')).toBe(true);
  expect(byPath.has(action+'/responses/409')).toBe(true);
});

test('OpenAPI verlangt die angezeigte Haben-Adresse bei einer Konfliktentscheidung',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const action='/paths/~1contacts~1{id}~1haben/post';
  const schemas=new Ajv2020({formats:{uri:true,uuid:true}});
  const input=schemas.compile(byPath.get(action+'/requestBody/content/application~1json/schema') as object);
  const response=schemas.compile(byPath.get(action+'/responses/201/content/application~1json/schema') as object);
  const origin='https://haben.example.test';
  const fields={name:'Musterkontakt',email:'kontakt@example.test',phone:''};
  expect(input({})).toBe(true);
  expect(input({prefer:'desk'})).toBe(false);
  expect(input({prefer:'desk',expected_origin:origin})).toBe(true);
  const link_id=crypto.randomUUID();
  const expected_comparison={desk:fields,haben:fields};
  const confirmed={link_id,prefer:'haben',expected_origin:origin,expected_comparison};
  expect(input(confirmed)).toBe(true);
  expect(input({...confirmed,link_id:undefined})).toBe(false);
  expect(input({...confirmed,prefer:undefined})).toBe(false);
  expect(input({...confirmed,expected_origin:undefined})).toBe(false);
  expect(input({...confirmed,expected_comparison:{desk:fields}})).toBe(false);
  expect(input({...confirmed,expected_comparison:{...expected_comparison,haben:{...fields,unknown:true}}})).toBe(false);
  expect(response({action:'conflict',haben_id:crypto.randomUUID(),origin,desk:fields,haben:fields})).toBe(true);
  expect(response({action:'conflict',haben_id:link_id,origin,desk:fields,haben:fields,comparison_changed:true})).toBe(true);
  expect(response({action:'conflict',haben_id:crypto.randomUUID(),desk:fields,haben:fields})).toBe(false);
});

test('Der API-Vertrag beschreibt Seitennavigation nur für paginierte Listen',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const stockCountHistory='stock~1counts~1{item_id}~1{location_id}~1history';
  const paginated=new Set(['contacts','projects','projects~1{id}~1history','projects~1{id}~1timeline','projects~1{id}~1activity','tasks','lines','locations','items','reservations','planning~1reservations','movements','costs',
    stockCountHistory]);
  for(const [path,value] of byPath){
    const operation=/^\/paths\/~1([^/]+)\/(?:get|post|patch|delete)\/parameters$/.exec(path);
    if(!operation) continue;
    const parameters=(value as {in:string;name:string}[]).filter(parameter=>parameter.in==='query');
    if(path.endsWith('/get/parameters') && paginated.delete(operation[1])){
      const operationPath=path.slice(0,-'/parameters'.length);
      expect(byPath.get(operationPath+'/description')).toMatch(/Reihenfolge.*Änderungen zwischen Seiten/);
      const interval=operation[1]==='planning~1reservations' ? ['from','to'].map(name=>
        expect.objectContaining({name,required:true,schema:expect.objectContaining({type:'string',format:'date-time'})})) : [];
      expect(parameters).toEqual([
        ...interval,
        ...(['contacts','projects','projects~1{id}~1timeline','projects~1{id}~1activity','lines','costs','reservations','planning~1reservations','movements','items','locations',stockCountHistory].includes(operation[1]) ? [
          expect.objectContaining({name:'cursor',required:false,schema:expect.any(Object)}),
        ] : []),
        ...(operation[1]==='costs' ? ['include','project_id'].map(name=>expect.objectContaining({name,required:false})) : []),
        ...(operation[1]==='lines' ? [expect.objectContaining({name:'project_id',required:false})] : []),
        ...(operation[1]==='reservations' ? [expect.objectContaining({name:'include',required:false})] : []),
        ...(operation[1]==='projects~1{id}~1activity' ? [expect.objectContaining({name:'category',required:false})] : []),
        expect.objectContaining({name:'limit',schema:{type:'integer',minimum:1,maximum:200,default:100}}),
        expect.objectContaining({name:'offset',schema:{type:'integer',minimum:0,maximum:1_000_000,default:0}}),
      ]);
    }else{
      expect(parameters.filter(parameter=>parameter.name==='limit' || parameter.name==='offset')).toEqual([]);
    }
  }
  expect(paginated.size).toBe(0);
});

test('OpenAPI beschreibt Bewegungsreihenfolge und Fortsetzung mit derselben Reihenfolge',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1movements/get';
  expect(byPath.get(operation+'/description')).toMatch(/Reihenfolge \(Zeitpunkt absteigend, ID[\s)]/);
  const parameters=byPath.get(operation+'/parameters') as {name:string;in:string;required?:boolean;schema:{description?:string}}[];
  const cursor=parameters.find(parameter=>parameter.name==='cursor');
  expect(cursor?.in).toBe('query');
  expect(cursor?.required).toBe(false);
  expect(cursor?.schema.description).toMatch(/zeitpunkt absteigend.*ID aufsteigend.*letzte Bewegungs-ID.*offset muss 0/i);
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const valid=schemas.compile(cursor!.schema);
  expect(valid('start')).toBe(true);
  expect(valid(crypto.randomUUID())).toBe(true);
  expect(valid('unbekannt')).toBe(false);
  expect(byPath.has(operation+'/responses/400')).toBe(true);
});

test('OpenAPI beschreibt die optionale Fortsetzung für Artikel und Lagerorte',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  for(const collection of ['items','locations']){
    const operation=`/paths/~1${collection}/get`;
    const parameters=byPath.get(operation+'/parameters') as {name:string;in:string;required?:boolean;schema:{description?:string}}[];
    const cursor=parameters.find(parameter=>parameter.name==='cursor');
    expect(cursor,collection).toMatchObject({in:'query',required:false});
    expect(cursor?.schema.description).toMatch(/eintrags-id.*start.*letzte ID.*offset.*0/i);
    expect(byPath.get(operation+'/description')).toMatch(/Name, ID ohne cursor/);
    const validate=schemas.compile(cursor!.schema);
    expect(validate('start')).toBe(true);
    expect(validate(crypto.randomUUID())).toBe(true);
    expect(validate('')).toBe(false);
    expect(validate('unbekannt')).toBe(false);
    expect(byPath.has(operation+'/responses/400')).toBe(true);
  }
});

test('OpenAPI beschreibt Projektverlaufscursor und behält die bisherigen Listenverträge bei',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1projects~1{id}~1timeline/get';
  const history='/paths/~1projects~1{id}~1history/get';
  type Parameter = {name:string;in:string;required?:boolean;schema:{description?:string}};
  const parameters=(path:string)=>byPath.get(path+'/parameters') as Parameter[];
  const cursor=parameters(operation).find(parameter=>parameter.name==='cursor');
  expect(cursor).toMatchObject({in:'query',required:false});
  expect(cursor?.schema.description).toMatch(/start.*Ereignisart.*UUID.*offset.*0.*projektfremd.*400/i);
  expect(byPath.get(operation+'/description')).toMatch(/Zeitpunkt absteigend.*Ereignisart.*ID/i);
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const valid=schemas.compile(cursor!.schema);
  const id=crypto.randomUUID();
  for (const value of ['start',...['stage','reservation','reservation_period','movement'].map(kind=>kind+':'+id)]) {
    expect(valid(value),value).toBe(true);
  }
  for (const value of ['',id,'unbekannt:'+id,'stage:unbekannt','stage:'+id+':extra']) {
    expect(valid(value),value).toBe(false);
  }
  expect(byPath.has(operation+'/responses/400')).toBe(true);
  expect(parameters(history).some(parameter=>parameter.name==='cursor')).toBe(false);
  for (const path of [operation,history]) {
    expect(byPath.get(path+'/responses/200/content/application~1json/schema/type')).toBe('array');
  }
});

test('OpenAPI beschreibt den Cursor und die unveränderte Antwort der Kalkulationsliste',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1lines/get';
  const path=operation+'/responses/200/content/application~1json/schema';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const parameters=byPath.get(operation+'/parameters') as {name:string;required?:boolean;schema:object}[];
  const cursor=parameters.find(parameter=>parameter.name==='cursor');
  expect(cursor?.required).toBe(false);
  const validCursor=schemas.compile(cursor!.schema);
  expect(validCursor('start')).toBe(true);
  expect(validCursor(crypto.randomUUID())).toBe(true);
  expect(validCursor('unbekannt')).toBe(false);

  const project=parameters.find(parameter=>parameter.name==='project_id');
  expect(project?.required).toBe(false);
  const validProject=schemas.compile(project!.schema);
  expect(validProject(crypto.randomUUID())).toBe(true);
  expect(validProject('unbekannt')).toBe(false);
  expect(byPath.has(operation+'/responses/404')).toBe(true);

  const properties=byPath.get(path+'/items/properties') as Record<string,unknown>;
  expect(Object.keys(properties ?? {}).sort()).toEqual(['id','kind','name','project_id','quantity','unit_cents']);
  const valid=schemas.compile(byPath.get(path) as object);
  const line={id:crypto.randomUUID(),project_id:crypto.randomUUID(),kind:'buy',name:'Muster Einkauf',quantity:2,unit_cents:50000};
  expect(valid([])).toBe(true);
  expect(valid([line,{...line,kind:'sell',unit_cents:0}])).toBe(true);
  expect(valid([{...line,kind:'unbekannt'}])).toBe(false);
  expect(valid([{...line,project_id:undefined}])).toBe(false);
});

test('OpenAPI beschreibt den Cursor und optionale Haben-Bezüge in der Ist-Kosten-Liste',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1costs/get';
  const path=operation+'/responses/200/content/application~1json/schema';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const parameters=byPath.get(operation+'/parameters') as {name:string;required?:boolean;schema:object}[];
  const cursor=parameters.find(parameter=>parameter.name==='cursor');
  expect(cursor?.required).toBe(false);
  const validCursor=schemas.compile(cursor!.schema);
  expect(validCursor('start')).toBe(true);
  expect(validCursor(crypto.randomUUID())).toBe(true);
  expect(validCursor('unbekannt')).toBe(false);

  const properties=byPath.get(path+'/items/properties') as Record<string,unknown>;
  expect(Object.keys(properties ?? {}).sort()).toEqual([
    'auto_assignment_blocked','cents','cost_center','haben_linked','id','name','project_id','reference','source',
  ]);
  const valid=schemas.compile(byPath.get(path) as object);
  const cost={id:crypto.randomUUID(),project_id:null,source:'haben-export',reference:'M-001',cost_center:'',
    name:'Muster Gutschrift',cents:-500,auto_assignment_blocked:true};
  expect(valid([])).toBe(true);
  expect(valid([cost,{...cost,project_id:crypto.randomUUID(),cents:50000,auto_assignment_blocked:false}])).toBe(true);
  const include=parameters.find(parameter=>parameter.name==='include');
  expect(include?.required).toBe(false);
  expect(schemas.compile(include!.schema)('haben-links')).toBe(true);
  const projectFilter=parameters.find(parameter=>parameter.name==='project_id');
  expect(projectFilter?.required).toBe(false);
  const validProject=schemas.compile(projectFilter!.schema);
  expect(validProject(crypto.randomUUID())).toBe(true);
  expect(validProject('unbekannt')).toBe(false);
  expect(byPath.get('/paths/~1costs/get/responses/404/description')).toBe('Projekt nicht gefunden.');
  expect(valid([{...cost,haben_linked:true}])).toBe(true);
  expect(valid([{...cost,haben_linked:'true'}])).toBe(false);
  expect(valid([{...cost,cents:'500'}])).toBe(false);
  expect(valid([{...cost,auto_assignment_blocked:undefined}])).toBe(false);
});

test('OpenAPI veröffentlicht für Kontaktlisten nur die öffentlichen Felder',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1contacts/get/responses/200/content/application~1json/schema';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const properties=byPath.get(path+'/items/properties') as Record<string,unknown>;
  expect(Object.keys(properties ?? {}).sort()).toEqual(['email','haben_id','id','name','notes','phone']);
  const valid=schemas.compile(byPath.get(path) as object);
  const contact={id:crypto.randomUUID(),name:'Musterkontakt',email:'kontakt@example.test',phone:'',notes:'',haben_id:null};
  expect(valid([contact])).toBe(true);
  expect(valid([{...contact,haben_id:crypto.randomUUID()}])).toBe(true);
  expect(valid([{...contact,haben_export_pending:true}])).toBe(false);
});

test('OpenAPI beschreibt die buchbare Menge und die offene Ausgabe je Reservierung',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1reservations/get';
  const item=operation+'/responses/200/content/application~1json/schema/items';
  const parameters=byPath.get(operation+'/parameters') as {name:string;required?:boolean;schema:object}[];
  const cursor=parameters.find(parameter=>parameter.name==='cursor');
  expect(cursor?.required).toBe(false);
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const validCursor=schemas.compile(cursor!.schema);
  expect(validCursor('start')).toBe(true);
  expect(validCursor(crypto.randomUUID())).toBe(true);
  expect(validCursor('unbekannt')).toBe(false);
  const include=parameters.find(parameter=>parameter.name==='include');
  expect(include?.required).toBe(false);
  expect(schemas.compile(include!.schema)('movement-history')).toBe(true);
  expect(byPath.get(item+'/required')).not.toContain('has_movements');
  expect(byPath.get(item+'/properties/has_movements')).toMatchObject({type:'boolean'});
  expect(byPath.get(item+'/required')).toEqual(expect.arrayContaining(['bookable_quantity','checked_out']));
  expect(byPath.get(item+'/properties/bookable_quantity')).toMatchObject({type:'integer',minimum:0,description:expect.stringContaining('physischem Bestand')});
  expect(byPath.get(item+'/properties/checked_out')).toMatchObject({type:'integer',description:expect.stringContaining('Rückgaben')});
});

test('OpenAPI beschreibt die Vorabprüfung einer Sammelbuchung ohne Vorgangsschlüssel',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const root='/paths/~1projects~1{id}~1reservations';
  const preview=root+'~1preview/post';
  const confirm=root+'~1confirm/post';
  const content='/content/application~1json/schema';
  const body='/requestBody'+content;
  expect(byPath.has(preview+body)).toBe(true);
  expect(byPath.get(preview+body)).toEqual(byPath.get(confirm+body));
  const headers=(byPath.get(preview+'/parameters') as {name:string;in:string}[]).filter(entry=>entry.in==='header');
  expect(headers.map(entry=>entry.name)).toEqual(['Desk-Expected-Account']);
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const success=schemas.compile(byPath.get(preview+'/responses/200'+content) as object);
  expect(success({available:[crypto.randomUUID()],already_firm:[]})).toBe(true);
  expect(success({confirmed:[crypto.randomUUID()],already_firm:[]})).toBe(false);
  expect(byPath.has(preview+'/responses/201/description')).toBe(false);
  const conflict='/responses/409'+content;
  expect(byPath.has(preview+conflict)).toBe(true);
  expect(byPath.get(preview+conflict)).toEqual(byPath.get(confirm+conflict));
});

test('OpenAPI beschreibt den Anhangsdownload mit Kennungen, Zuordnungsstand und Binärantwort',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const operation='/paths/~1projects~1{id}~1zammad~1attachment/get';
  const parameters=(byPath.get(operation+'/parameters') as {in:string}[]).filter(parameter=>parameter.in==='query');
  expect(parameters).toEqual([
    ...['ticket','article','attachment'].map(name=>expect.objectContaining({
      name,required:true,schema:expect.objectContaining({type:'integer',exclusiveMinimum:0}),
    })),
    expect.objectContaining({name:'revision',required:true,schema:expect.objectContaining({type:'string',format:'uuid'})}),
  ]);
  expect(byPath.get(operation+'/responses/200/content/application~1octet-stream/schema')).toEqual({type:'string',format:'binary'});
});

test('Der Zammad-Verlauf erlaubt Artikel- und Anhang-IDs oberhalb der Projekt-Ticketgrenze',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const schema=byPath.get('/paths/~1projects~1{id}~1zammad/get/responses/200/content/application~1json/schema');
  const ajv=new Ajv2020({validateFormats:false});
  const validate=ajv.compile(schema as object);
  const ticket={id:42,number:'1042',title:'Musteranfrage',
    revision:'ce1d8dd5-0828-478a-8203-c77b4a61e033',url:'https://zammad.example.test/'};
  const largeId=2_147_483_648;
  const articles=[{id:largeId,body:'Musteranfrage',kind:'internal-note',attachments:[{id:largeId,filename:'Muster.pdf'}]}];
  expect(validate({ticket,articles,outgoing:[]})).toBe(true);
  expect(validate({ticket:{...ticket,id:largeId},articles,outgoing:[]})).toBe(false);
});

test('Der API-Vertrag unterscheidet Sitzungen, Token und die Administrationsrolle',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  expect(byPath.get('/components/securitySchemes/session')).toMatchObject({type:'apiKey',in:'cookie',name:'desk-auth.session_token'});
  expect(byPath.get('/components/securitySchemes/secureSession')).toMatchObject({type:'apiKey',in:'cookie',name:'__Secure-desk-auth.session_token'});
  expect(byPath.get('/components/securitySchemes/token')).toMatchObject({
    type:'http',scheme:'bearer',description:expect.stringMatching(/Lese-Token.*Schreib-Token/),
  });
  expect(byPath.get('/paths/~1ready/get')).toMatchObject({security:[]});
  const adminOperations=new Set([
    '/paths/~1users/post','/paths/~1users~1{id}~1access/patch','/paths/~1tokens/get','/paths/~1tokens/post','/paths/~1tokens~1{id}/delete',
    '/paths/~1integrations~1zammad~1check/post',
    '/paths/~1integrations~1haben~1check/post',
    '/paths/~1integrations~1haben~1costs~1check/post',
    '/paths/~1integrations~1haben~1costs~1preview/post',
    '/paths/~1integrations~1haben~1costs~1confirm/post',
    '/paths/~1integrations~1haben~1costs~1day/post',
    '/paths/~1integrations~1haben~1costs~1day~1status/get',
  ]);
  const sessions=[{secureSession:[]},{session:[]}];
  const passwordPath='/paths/~1me~1password/patch';
  expect(byPath.get(passwordPath)).toMatchObject({
    security:sessions,description:expect.stringContaining('nur das eigene Konto'),
  });
  for(const [path,operation] of byPath){
    if(!/^\/paths\/[^/]+\/(?:get|post|patch|delete)$/.test(path) || path==='/paths/~1ready/get' || path===passwordPath) continue;
    if(adminOperations.delete(path)){
      expect(operation).toMatchObject({security:sessions,description:expect.stringContaining('Rolle Administration')});
    }else{
      expect(operation).toMatchObject({security:[...sessions,{token:[]}]});
    }
  }
  expect(adminOperations.size).toBe(0);
});

test('OpenAPI veröffentlicht die gültigen Jahres-, Offset- und Präzisionsgrenzen der Wochenplanung',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const parameters=byPath.get('/paths/~1planning~1reservations/get/parameters') as {name:string;required?:boolean;schema:object}[];
  const ajv=new Ajv2020({formats:{'date-time':true,uuid:(value:string)=>z.uuid().safeParse(value).success}});
  const cursor=parameters.find(parameter=>parameter.name==='cursor');
  expect(cursor?.required).toBe(false);
  const validCursor=ajv.compile(cursor!.schema);
  expect(validCursor('start')).toBe(true);
  expect(validCursor(crypto.randomUUID())).toBe(true);
  expect(validCursor('unbekannt')).toBe(false);
  for (const name of ['from','to']) {
    const valid=ajv.compile(parameters.find(parameter=>parameter.name===name)!.schema);
    expect(valid('0001-01-01T00:00:00Z')).toBe(true);
    expect(valid('9999-12-31T23:59:59.123456+15:59')).toBe(true);
    expect(valid('0000-01-01T00:00:00Z')).toBe(false);
    expect(valid('2028-05-21T23:00:00.1234567Z')).toBe(false);
    expect(valid('2028-05-21T23:00:00+16:00')).toBe(false);
  }
});

test('Projektliste und Projektdetail entsprechen den ausgelieferten JSON-Schemata',async()=>{
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_test')) throw new Error('Isolierte Testdatenbank erforderlich.');
  const byPath=new Map(entries(await servedSpecification()));
  const schemas=new Ajv2020({allErrors:true,formats:{
    uuid:(value:string)=>z.uuid().safeParse(value).success,
    'date-time':(value:string)=>z.iso.datetime().safeParse(value).success,
    uri:(value:string)=>URL.canParse(value),
  }});
  const responseSuffix='/get/responses/200/content/application~1json/schema';
  const listSchema=byPath.get('/paths/~1projects'+responseSuffix) as object;
  const detailSchema=byPath.get('/paths/~1projects~1{id}'+responseSuffix) as object;
  const validateList=schemas.compile(listSchema);
  const validateDetail=schemas.compile(detailSchema);
  const actor=await createAccount({email:crypto.randomUUID()+'@example.test',name:'Muster OpenAPI',role:'admin',password:'muster-test-passwort'});
  if(!actor) throw new Error('Testkonto konnte nicht angelegt werden.');
  const token=await createToken(actor,{label:'Projektantworten',scope:'read'});
  const contact=await saveCore('contacts',{name:'Muster Auftragsservice'}) as {id:string};
  async function read(path:string) {
    const response=await handle(new Request('http://desk.local/api/v1'+path,{headers:{Authorization:`Bearer ${token.token}`}}));
    expect(response.status).toBe(200);
    return response.json();
  }
  try {
    const first=await saveCore('projects',{name:'Musterauftrag ohne Angebot',contact_id:contact.id}) as {id:string};
    const second=await saveCore('projects',{name:'Büroinstallation',contact_id:contact.id,due:'2032-05-17'}) as {id:string};
    const offerId=crypto.randomUUID();
    const linkedOffer={status:'offen',url:`https://haben.example.test/angebote/${offerId}`,invoiceLink:null,fetchedAt:'2032-04-01T08:00:00.000Z'};
    await db.unsafe(`UPDATE projects SET haben_offer_id=$1,haben_offer=($2::text)::jsonb,zammad_ticket_id=42,
      zammad_ticket_revision=gen_random_uuid(),stage=$3 WHERE id=$4`,
      [offerId,JSON.stringify(linkedOffer),'offered',second.id]);
    const plain=await read('/projects/'+first.id);
    const linked=await read('/projects/'+second.id);
    expect(plain).toMatchObject({due:null,haben_offer_id:null,haben_offer:null,zammad_ticket_id:null});
    expect(linked).toMatchObject({due:'2032-05-17T00:00:00.000Z',haben_offer_id:offerId,haben_offer:linkedOffer,zammad_ticket_id:42,stage:'offered'});
    expect(validateDetail(plain)).toBeTrue();
    expect(validateDetail(linked)).toBeTrue();
    const missingField={...plain};
    delete missingField.haben_offer;
    expect(validateDetail(missingField)).toBeFalse();
    const list=await read('/projects?limit=200');
    expect(list).toEqual(expect.arrayContaining([plain,linked]));
    expect(validateList(list)).toBeTrue();
    const empty=await read('/projects?offset=1000000');
    expect(empty).toEqual([]);
    expect(validateList(empty)).toBeTrue();
  } finally {
    await db.unsafe('DELETE FROM projects WHERE contact_id=$1',[contact.id]);
    await db.unsafe('DELETE FROM contacts WHERE id=$1',[contact.id]);
    await db.unsafe('DELETE FROM api_tokens WHERE id=$1',[token.id]);
    await db.unsafe('DELETE FROM users WHERE id=$1',[actor.id]);
  }
});

test('Die OpenAPI-Prüfung meldet den Pfad eines fehlenden Pflichtelements',async()=>{
  const invalid=structuredClone(await servedSpecification());
  delete invalid.info.title;
  expect(await specificationErrors(invalid)).toEqual(expect.arrayContaining([
    expect.stringMatching(/^\/info: .*title/),
  ]));
});

test('Die OpenAPI-Prüfung meldet den Pfad eines ungültigen JSON-Schema-Schlüsselworts',async()=>{
  const invalid=structuredClone(await servedSpecification());
  const ticket='/paths/~1projects~1{id}~1zammad~1link/post/requestBody/content/application~1json/schema/properties/id';
  const schema=new Map(entries(invalid)).get(ticket) as Record<string,unknown>;
  schema.exclusiveMinimum=true;
  expect(await specificationErrors(invalid)).toEqual(expect.arrayContaining([
    expect.stringContaining(ticket+'/exclusiveMinimum:'),
  ]));
});

test('Die OpenAPI-Prüfung meldet den Quellpfad einer nicht auflösbaren Referenz',async()=>{
  const invalid=structuredClone(await servedSpecification());
  const path='/paths/~1contacts/post/responses';
  const responses=new Map(entries(invalid)).get(path) as Record<string,unknown>;
  responses['201']={$ref:'#/components/responses/Missing'};
  expect(await specificationErrors(invalid)).toEqual([
    path+"/201/$ref: Ungültige Referenz #/components/responses/Missing",
  ]);
});

test('OpenAPI beschreibt die optionalen Ausgangswerte und Kartenfeldkonflikte',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const path='/paths/~1tasks~1{id}/patch';
  const compiler=new Ajv2020({strictTypes:true,formats:{uuid:true,date:true}});
  const request=compiler.compile(byPath.get(path+'/requestBody/content/application~1json/schema') as object);
  expect(request({due:'2028-05-20'})).toBe(true);
  expect(request({due:'2028-05-20',expected_fields:{due:null}})).toBe(true);
  expect(request({due:'2028-05-20',expected_fields:{}})).toBe(false);
  expect(request({expected_fields:{due:null}})).toBe(false);
  expect(request({status:'done',expected_fields:{status:'todo',name:'Abnahme'}})).toBe(false);
  expect(request({name:'Abnahme',expected_fields:{name:'Abnahme ',description:'Alter Entwurf'}})).toBe(false);
  const conflict=compiler.compile(byPath.get(path+'/responses/409/content/application~1json/schema') as object);
  const payload={error:'Kartenfelder wurden inzwischen geändert.',code:'task_fields_conflict'};
  expect(conflict({...payload,current_fields:{due:null,status:'review'}})).toBe(true);
  expect(conflict({...payload,current_fields:{}})).toBe(false);
  expect(conflict({...payload,current_fields:{project_id:'unerwartet'}})).toBe(false);
  expect(conflict({error:'Die Zuordnung ist ungültig.'})).toBe(true);
});

test('OpenAPI führt Kalkulationsänderungen nur im neuen Projektverlauf',async()=>{
  const byPath=new Map(entries(await servedSpecification()));
  const response='/get/responses/200/content/application~1json/schema';
  const prefix='/paths/~1projects~1{id}~1';
  const schemas=new Ajv2020({formats:{uuid:(value:string)=>z.uuid().safeParse(value).success,'date-time':true}});
  const validate=schemas.compile(byPath.get(prefix+'activity'+response) as object);
  const event={
    id:crypto.randomUUID(),created_at:'2028-05-17T11:00:00Z',actor_id:null,actor_name:null,
    kind:'calculation',source:'desk',status:'deleted',previous_status:null,reservation_id:null,
    resource_name:null,inventory_number:null,location_name:null,quantity:null,correction_reason:null,
    period_change:null,calculation_change:{
      line_id:crypto.randomUUID(),before:{kind:'buy',name:'Montagematerial',quantity:1,unit_cents:12995},after:null,
    },
  };
  expect(validate([event])).toBe(true);
  for(const path of ['history','timeline']) {
    const schema=byPath.get(prefix+path+response);
    expect(JSON.stringify(schema)).not.toContain('calculation_change');
    expect(schemas.compile(schema as object)([event])).toBe(false);
  }
  const cursorSchema=(operation:string)=>{
    const parameters=byPath.get(prefix+operation+'/get/parameters') as {name:string;schema:object}[];
    return parameters.find(parameter=>parameter.name==='cursor')!.schema;
  };
  const calculationCursor='calculation:'+event.id;
  expect(schemas.compile(cursorSchema('activity'))(calculationCursor)).toBe(true);
  expect(schemas.compile(cursorSchema('timeline'))(calculationCursor)).toBe(false);
  const parameters=(path:string)=>byPath.get(prefix+path+'/get/parameters') as {name:string;required:boolean;schema:object}[];
  const category=parameters('activity').find(parameter=>parameter.name==='category');
  expect(category?.required).toBe(false);
  expect(category?.schema).toMatchObject({type:'string',enum:['stage','planning','warehouse','calculation']});
  for(const path of ['history','timeline']) expect(parameters(path).map(parameter=>parameter.name)).not.toContain('category');
});
