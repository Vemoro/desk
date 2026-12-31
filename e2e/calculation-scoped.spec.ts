import { expect,test } from '@playwright/test';
import pg from 'pg';
import { holdRoute,projectByName,signIn } from './session';

const linesPath='/api/v1/lines';
const projectName='Büroinstallation Westflügel';

test('Anmeldung, Kanban-Direkteinstieg und Kartenanlage laden keine Kalkulationspositionen',async({page})=>{
  const lineRequests:string[]=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(request.method()==='GET' && url.pathname===linesPath) lineRequests.push(url.search);
  });
  await signIn(page);
  expect.soft(lineRequests.splice(0),'Anmeldung auf der Übersicht').toEqual([]);
  const project=await projectByName(page,projectName);
  await page.goto('/#projects/'+project.id+'/tasks');
  await page.reload();
  const open=page.getByRole('region',{name:'Offen',exact:true});
  await expect(open).toBeVisible();
  expect.soft(lineRequests.splice(0),'Wiederherstellung mit Kanban-Direktlink').toEqual([]);
  const title='Musteraufgabe ohne Kalkulationsabruf '+crypto.randomUUID();
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) throw new Error('Isolierte Demo-Datenbank fehlt.');
  try {
    await open.getByText('Karte hinzufügen',{exact:true}).click();
    await open.getByLabel('Kartentitel',{exact:true}).fill(title);
    await open.getByRole('button',{name:'Karte anlegen',exact:true}).click();
    await expect(open.getByRole('button',{name:title,exact:true})).toBeVisible();
    await expect(page.getByText('Karte angelegt.',{exact:true})).toBeVisible();
    expect(lineRequests,'Kartenanlage mit bestätigter Aktualisierung').toEqual([]);
  } finally {
    const client=new pg.Client({connectionString:database});
    await client.connect();
    try { await client.query('delete from tasks where project_id=$1 and name=$2',[project.id,title]); }
    finally { await client.end(); }
  }
});

test('Ein Fehler am Positionsendpunkt blockiert den Kanban-Direkteinstieg nicht',async({page})=>{
  await signIn(page);
  const project=await projectByName(page,projectName);
  await page.route(url=>url.pathname===linesPath,route=>route.fulfill({
    status:503,json:{error:'Musterfehler beim Abruf der Kalkulationspositionen'},
  }));
  await page.goto('/#projects/'+project.id+'/tasks');
  await page.reload();
  await expect(page.getByRole('region',{name:'Offen',exact:true})).toBeVisible();
  await expect(page.getByText('Desk-Daten konnten nicht geladen werden.',{exact:true})).toHaveCount(0);
});

test('Beim Projektwechsel bleibt eine verspätete Kalkulationsseite ohne Wirkung',async({page})=>{
  await signIn(page);
  const first=await projectByName(page,projectName);
  const second=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const pending=holdRoute();
  const scoped=(projectId:string)=>(url:URL)=>url.pathname===linesPath && url.searchParams.get('project_id')===projectId;
  await page.route(scoped(first.id),pending.resolve,{times:1});
  await page.route(scoped(second.id),route=>route.fulfill({json:[{
    id:'eingang-zweites-projekt',project_id:second.id,kind:'buy',name:'Musterposition zweites Projekt',quantity:1,unit_cents:800,
  }]}));
  await page.goto('/#projects/'+first.id+'/planning');
  const request=await pending.request;
  await page.goto('/#projects/'+second.id+'/planning');
  const calculation=page.getByRole('region',{name:'Kalkulation',exact:true});
  await expect(calculation.getByText('Musterposition zweites Projekt',{exact:true})).toBeVisible();
  await request.fulfill({json:[{
    id:'eingang-erstes-projekt',project_id:first.id,kind:'buy',name:'Musterposition erstes Projekt',quantity:1,unit_cents:1250,
  }]}).catch(()=>{});
  await expect(calculation.getByText('Musterposition erstes Projekt',{exact:true})).toHaveCount(0);
  await expect(calculation.getByRole('group',{name:'Kalkulationssummen'}).locator('strong')).toHaveText(['8,00 €','0,00 €']);
});

test('Ein später Positionsabruf aus dem alten Konto wird verworfen',async({page,context})=>{
  await signIn(page);
  const target=await projectByName(page,projectName);
  const held=holdRoute();
  await page.route(url=>url.pathname===linesPath && url.searchParams.get('project_id')===target.id,held.resolve,{times:1});
  await page.goto('/#projects/'+target.id+'/planning');
  const pending=await held.request;
  const other=await context.newPage();
  try {
    await other.goto('/');
    await other.getByRole('button',{name:'Abmelden',exact:true}).click();
    await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await signIn(other,'noah@example.test');
    await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await pending.fulfill({json:[{
      id:'position-frueheres-konto',project_id:target.id,kind:'buy',name:'Musterposition aus früherer Sitzung',quantity:1,unit_cents:800,
    }]}).catch(()=>{});
    await expect(page.getByText('Musterposition aus früherer Sitzung',{exact:true})).toHaveCount(0);
    await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  } finally { await other.close(); }
});
