import { readFile } from 'node:fs/promises';
import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { holdRoute,project,signIn } from './session';

const costsPath='/api/v1/costs';
const pageSize=200;
type Cost={id:string;project_id:string|null;source:string;reference:string;name:string;cents:number};

async function seedCosts({planned=30_000,extraProjectCosts=0,targetSource='haben-export'}={}) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contactId=crypto.randomUUID();
  const projectId=crypto.randomUUID();
  const otherId=crypto.randomUUID();
  const emptyId=crypto.randomUUID();
  const tag=projectId.slice(0,8);
  const projectName='Musterinstallation '+tag;
  const marker='000 Musterauftrag '+tag+' ';
  const prefix='PAG-'+tag+'-';
  const labels=['001','002 Ähre','002 Ähre','002 apfel','002 Büro'];
  const target:Cost={id:crypto.randomUUID(),project_id:projectId,source:targetSource,
    reference:prefix+'RE',name:marker+'Abrechnung Montage',cents:50_000};
  const costs:Cost[]=[];
  await client.connect();
  try {
    await client.query('begin');
    const {rows:[{existing}]}=await client.query<{existing:number}>(
      'select count(*)::int as existing from costs where project_id is null');
    const unassigned=pageSize-existing;
    if(unassigned<labels.length) throw new Error('Die Belegfixtures passen nicht auf die erste Seite.');
    costs.push(...Array.from({length:pageSize},(_,index)=>({
      id:projectId.slice(0,24)+String(pageSize-index).padStart(12,'0'),
      project_id:index<unassigned?null:otherId,
      source:index===3?'manual':'haben-export',reference:prefix+String(index+1),
      name:marker+'Materialbeleg '+(labels[index] ?? String(index+1).padStart(3,'0')),cents:1000,
    })),target);
    costs.push(...Array.from({length:extraProjectCosts},(_,index)=>({
      id:crypto.randomUUID(),project_id:projectId,source:'manual',reference:prefix+'E-'+index,
      name:marker+'Sammelbeleg '+index,cents:0,
    })));
    await client.query('insert into contacts (id,name) values ($1,$2)',[contactId,'Musterkontakt '+tag]);
    await client.query('insert into projects (id,name,contact_id) values ($1,$2,$3),($4,$5,$3),($6,$7,$3)',
      [projectId,projectName,contactId,otherId,'Anderes Musterprojekt '+tag,emptyId,'Belegloses Musterprojekt '+tag]);
    await client.query("insert into lines (project_id,kind,name,quantity,unit_cents) values ($1,'buy','Montage',1,$2)",[projectId,planned]);
    await client.query('insert into costs (id,project_id,source,reference,name,cents) '
      +'select id,project_id,source,reference,name,cents from jsonb_to_recordset($1::jsonb) '
      +'as entry(id uuid,project_id uuid,source text,reference text,name text,cents integer)',[JSON.stringify(costs)]);
    await client.query('commit');
  } catch(error) {
    await client.end();
    throw error;
  }
  return {
    costs,target,marker,projectId,projectName,otherId,emptyId,
    async cleanup() {
      try {
        await client.query('delete from costs where id=any($1::uuid[])',[costs.map(cost=>cost.id)]);
        await client.query('delete from lines where project_id=$1',[projectId]);
        await client.query('delete from projects where id=any($1::uuid[])',[[projectId,otherId,emptyId]]);
        await client.query('delete from contacts where id=$1',[contactId]);
      } finally { await client.end(); }
    },
  };
}

function isCostPage(url:URL) {
  return url.pathname===costsPath && url.searchParams.has('limit');
}

function isFirstPage(route:Route) {
  const params=new URL(route.request().url()).searchParams;
  return params.get('cursor')==='start' || (!params.has('cursor') && params.get('offset')==='0');
}

function costPanel(page:Page,name:string) {
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name,exact:true})});
}

function controlling(page:Page) {
  return costPanel(page,'Belegbezogene Ist-Kosten');
}

function metric(page:Page,label:string) {
  return page.locator('.metric').filter({has:page.getByText(label,{exact:true})}).locator('strong');
}

test('Zuordnung zwischen Belegseiten erhält Ist-Kosten, Teilsumme und CSV',async({page,request,baseURL},info)=>{
  const data=await seedCosts();
  try {
    const origin=new URL(baseURL!).origin;
    const login=await request.post('/api/v1/login',{
      headers:{Origin:origin},
      data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
    });
    expect(login.status(),await login.text()).toBe(200);
    const pages:Cost[][]=[];
    await page.route(isCostPage,async route=>{
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      pages.push(await response.json() as Cost[]);
      if(isFirstPage(route)) {
        const change=await request.patch(costsPath+'/'+data.costs[0].id,{
          headers:{Origin:origin},data:{
            project_id:data.otherId,expected_assignment:{project_id:null,auto_assignment_blocked:false},
          },
        });
        expect(change.ok(),await change.text()).toBe(true);
        expect(await change.json()).toMatchObject({project_id:data.otherId});
      }
      await route.fulfill({response});
    });
    await signIn(page);
    expect(pages).toHaveLength(0);
    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    await expect(costPanel(page,'Belege und Zuordnung').getByRole('navigation',{name:'Belegseiten'})).toBeVisible();
    await page.unroute(isCostPage);
    expect(pages[0]).toHaveLength(pageSize);
    const ids=new Set(data.costs.map(cost=>cost.id));
    const received=pages.flat().map(cost=>cost.id).filter(id=>ids.has(id));
    expect.soft(received.toSorted(),'Alle erstellten Belege müssen genau einmal ankommen').toEqual([...ids].sort());

    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    const global=costPanel(page,'Belege und Zuordnung');
    const search=global.getByRole('searchbox',{name:'Belege suchen'});
    const source=global.getByLabel('Quelle filtern');
    const assignment=global.getByLabel('Zuordnung filtern');
    const refs=global.locator('tbody tr td:first-child');
    await search.fill(data.marker);
    const pagesControl=global.getByRole('navigation',{name:'Belegseiten'});
    const next=pagesControl.getByRole('button',{name:'Weiter'});
    await expect(pagesControl).toContainText('Belege 1–50 von 201');
    const ordered=await refs.allTextContents();
    for(let offset=50;offset<data.costs.length;offset+=50) {
      await next.click();
      await expect(pagesControl).toContainText(`Belege ${offset+1}–${Math.min(offset+50,data.costs.length)} von 201`);
      ordered.push(...await refs.allTextContents());
    }
    expect(ordered).toHaveLength(201);
    expect(ordered.indexOf(data.costs[4].reference)).toBeGreaterThanOrEqual(0);
    expect(ordered.indexOf(data.target.reference)).toBeGreaterThan(ordered.indexOf(data.costs[4].reference));
    await assignment.selectOption('unassigned');
    await search.fill(data.marker+'Materialbeleg 002');
    await expect.soft(refs).toHaveText([data.costs[2],data.costs[1],data.costs[3],data.costs[4]].map(cost=>cost.reference),{timeout:1000});
    await source.selectOption('manual');
    await expect(refs).toHaveText([data.costs[3].reference]);
    await source.selectOption('haben-export');
    await assignment.selectOption('assigned');
    await search.fill(data.target.reference);
    await expect.soft(refs).toHaveText([data.target.reference],{timeout:1000});
    await expect.soft(global.getByRole('combobox',{name:'Projekt für '+data.target.reference,exact:true}))
      .toHaveValue(data.projectName,{timeout:1000});

    const projectPages:Cost[][]=[];
    await page.route(isCostPage,async route=>{
      expect(new URL(route.request().url()).searchParams.get('project_id')).toBe(data.projectId);
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      projectPages.push(await response.json() as Cost[]);
      await route.fulfill({response});
    });
    await project(page,data.projectName);
    await page.getByRole('link',{name:'Controlling',exact:true}).click();
    await expect(metric(page,'Einkauf geplant')).toHaveText('300,00 €');
    await info.attach('Controlling',{body:JSON.stringify(await page.locator('.metric strong').allTextContents()),contentType:'application/json'});
    await expect.soft(metric(page,'Ist-Kosten')).toHaveText('500,00 €',{timeout:1000});
    await expect.soft(metric(page,'Abweichung')).toHaveText('200,00 €',{timeout:1000});
    const panel=controlling(page);
    await panel.getByRole('searchbox',{name:'Belege suchen'}).fill(data.target.reference);
    await expect.soft(panel.locator('.cost-subtotal')).toHaveText('500,00 €',{timeout:1000});
    const download=panel.getByRole('button',{name:'Ist-Kosten der Auswahl als CSV herunterladen',exact:true});
    await expect(download).toBeEnabled({timeout:1500});
    expect(projectPages).toEqual([[expect.objectContaining(data.target)]]);
    const downloaded=page.waitForEvent('download');
    await download.click();
    expect(await readFile((await (await downloaded).path())!,'utf8')).toBe(
      '\uFEFFBelegreferenz;Bezeichnung;Quelle;Netto in Euro\r\n'
      +`"${data.target.reference}";"${data.target.name}";"haben-export";500,00`,
    );
  } finally { await data.cleanup(); }
});

test('Projektbelege bleiben nach Seitenfehler, Wiederholung und neuer Zuordnung konsistent',async({page,baseURL})=>{
  const data=await seedCosts({planned:10_000,extraProjectCosts:200});
  try {
    await signIn(page);
    await page.route(isCostPage,route=>isFirstPage(route)
      ? route.continue()
      : route.fulfill({status:503,json:{error:'Musterfehler auf Belegfolgeseite'}}));
    await page.goto('/#projects/'+data.projectId+'/finance');
    const panel=controlling(page);
    await expect(panel.getByRole('alert')).toHaveText('Ist-Kosten konnten nicht vollständig geladen werden.');
    await expect(metric(page,'Einkauf geplant')).toHaveText('100,00 €');
    await expect(metric(page,'Ist-Kosten')).toHaveText('–');
    await expect(metric(page,'Abweichung')).toHaveText('–');
    await expect(panel.locator('.cost-subtotal')).toHaveCount(0);
    const download=panel.getByRole('button',{name:'Ist-Kosten der Auswahl als CSV herunterladen',exact:true});
    await expect(download).toBeDisabled();
    await page.unroute(isCostPage);
    await panel.getByRole('button',{name:'Ist-Kosten erneut laden'}).click();
    await expect(metric(page,'Ist-Kosten')).toHaveText('500,00 €');
    await expect(metric(page,'Abweichung')).toHaveText('400,00 €');
    await expect(panel.getByRole('navigation',{name:'Belegseiten'})).toContainText('Belege 1–50 von 201');
    await panel.getByLabel('Kostenquelle filtern').selectOption('haben-export');
    await panel.getByRole('searchbox',{name:'Belege suchen'}).fill(data.target.reference);
    await expect(panel.locator('tbody tr')).toHaveCount(1);
    await expect(panel.locator('.cost-subtotal')).toHaveText('500,00 €');
    const downloading=page.waitForEvent('download');
    await download.click();
    expect(await readFile((await (await downloading).path())!,'utf8')).toContain(data.target.reference);

    const assigned=await page.request.patch(costsPath+'/'+data.target.id,{
      headers:{Origin:new URL(baseURL!).origin},
      data:{project_id:data.otherId,expected_assignment:{project_id:data.projectId,auto_assignment_blocked:false}},
    });
    expect(assigned.ok(),await assigned.text()).toBe(true);
    await page.reload();
    await expect(metric(page,'Ist-Kosten')).toHaveText('0,00 €');
    await expect(panel.getByRole('navigation',{name:'Belegseiten'})).toContainText('Belege 1–50 von 200');
    await expect(panel.locator('option[value="haben-export"]')).toHaveCount(0);
  } finally { await data.cleanup(); }
});

test('Projektwechsel blendet frühere Belegquellen und Haben-Hinweise sofort aus',async({page})=>{
  const data=await seedCosts({targetSource:'haben-api'});
  const firstHash=`#projects/${data.projectId}/finance`;
  const emptyHash=`#projects/${data.emptyId}/finance`;
  const navigate=(hash:string)=>page.evaluate(value=>{location.hash=value;},hash);
  const inProject=(projectId:string)=>(url:URL)=>isCostPage(url) && url.searchParams.get('project_id')===projectId;
  try {
    await signIn(page);
    await navigate(firstHash);
    const panel=controlling(page);
    const habenHint=panel.getByText('Haben liefert gebuchten Aufwand, einschließlich Gegenbuchungen.');
    const habenOption=panel.locator('option[value="haben-api"]');
    await expect(habenHint).toBeVisible();
    await expect(habenOption).toHaveCount(1);

    const held=holdRoute();
    await page.route(inProject(data.emptyId),held.resolve,{times:1});
    await navigate(emptyHash);
    const pending=await held.request;
    await expect(panel.getByText('Ist-Kosten werden geladen …')).toBeVisible();
    await expect(habenHint).toHaveCount(0);
    await expect(habenOption).toHaveCount(0);
    await pending.fulfill({status:503,json:{error:'Musterfehler beim Projektwechsel'}});
    await expect(panel.getByRole('alert')).toBeVisible();
    await expect(habenHint).toHaveCount(0);
    await expect(habenOption).toHaveCount(0);
    await panel.getByRole('button',{name:'Ist-Kosten erneut laden'}).click();
    await expect(metric(page,'Ist-Kosten')).toHaveText('0,00 €');

    const late=holdRoute();
    await page.route(inProject(data.projectId),late.resolve,{times:1});
    await navigate(firstHash);
    const previous=await late.request;
    const finished=Promise.race([
      page.waitForEvent('requestfinished',request=>request===previous.request()),
      page.waitForEvent('requestfailed',request=>request===previous.request()),
    ]);
    await navigate(emptyHash);
    await expect(metric(page,'Ist-Kosten')).toHaveText('0,00 €');
    const delivered=await previous.fulfill({json:[data.target]}).then(()=>true,()=>false);
    const request=await finished;
    if(!delivered) expect(request.failure()?.errorText).toContain('ERR_ABORTED');
    await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    await expect(metric(page,'Ist-Kosten')).toHaveText('0,00 €');
    await expect(habenHint).toHaveCount(0);
    await expect(panel.locator('tbody tr')).toHaveCount(0);
    await expect(panel.getByRole('button',{name:'Ist-Kosten der Auswahl als CSV herunterladen'})).toBeDisabled();
  } finally { await data.cleanup(); }
});
