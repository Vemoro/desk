import { readFile } from 'node:fs/promises';
import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { project,signIn } from './session';

const costsPath='/api/v1/costs';
const pageSize=200;
type Cost={id:string;project_id:string|null;source:string;reference:string;name:string;cents:number};

async function seedCosts(planned=30_000) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contactId=crypto.randomUUID();
  const projectId=crypto.randomUUID();
  const otherId=crypto.randomUUID();
  const tag=projectId.slice(0,8);
  const projectName='Musterinstallation '+tag;
  const marker='000 Musterauftrag '+tag+' ';
  const prefix='PAG-'+tag+'-';
  const labels=['001','002 Ähre','002 Ähre','002 apfel','002 Büro'];
  const target:Cost={id:crypto.randomUUID(),project_id:projectId,source:'haben-export',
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
    await client.query('insert into contacts (id,name) values ($1,$2)',[contactId,'Musterkontakt '+tag]);
    await client.query('insert into projects (id,name,contact_id) values ($1,$2,$3),($4,$5,$3)',
      [projectId,projectName,contactId,otherId,'Anderes Musterprojekt '+tag]);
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
    costs,target,marker,projectId,projectName,otherId,
    async cleanup() {
      try {
        await client.query('delete from costs where id=any($1::uuid[])',[costs.map(cost=>cost.id)]);
        await client.query('delete from lines where project_id=$1',[projectId]);
        await client.query('delete from projects where id=any($1::uuid[])',[[projectId,otherId]]);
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
    const downloaded=page.waitForEvent('download');
    await download.click();
    expect(await readFile((await (await downloaded).path())!,'utf8')).toBe(
      '\uFEFFBelegreferenz;Bezeichnung;Quelle;Netto in Euro\r\n'
      +`"${data.target.reference}";"${data.target.name}";"haben-export";500,00`,
    );
  } finally { await data.cleanup(); }
});

test('Fehler auf einer Belegfolgeseite zeigt keine Teilsumme und erlaubt erneutes Laden',async({page})=>{
  const data=await seedCosts(10_000);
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
    await expect(panel.locator('tbody tr')).toHaveCount(1);
    const downloading=page.waitForEvent('download');
    await download.click();
    expect(await readFile((await (await downloading).path())!,'utf8')).toContain(data.target.reference);
  } finally { await data.cleanup(); }
});
