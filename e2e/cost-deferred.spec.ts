import pg from 'pg';
import { expect,test } from '@playwright/test';
import { chooseObject,holdRoute,project,signIn } from './session';

const costList=(url:URL)=>url.pathname==='/api/v1/costs' && url.searchParams.has('cursor');
const countPath='**/api/v1/costs/unassigned-count';

async function withCosts(count:number,run:(reference:string)=>Promise<void>) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) throw new Error('Isolierte Demo-Datenbank erforderlich.');
  const client=new pg.Client({connectionString:database});
  const prefix='DEFERRED-'+crypto.randomUUID();
  await client.connect();
  try {
    await client.query("insert into costs (source,reference,name,cents) select 'muster', $1::text||n, 'Musterbeleg', 1234 from generate_series(1,$2::integer) n",[prefix,count]);
    await run(prefix+'1');
  } finally {
    try { await client.query("delete from costs where source='muster' and reference like $1",[prefix+'%']); }
    finally { await client.end(); }
  }
}

test('Anmeldung und Kanban laden keine Kostenbelege und ein fehlerhafter Zähler bleibt separat',async({page})=>withCosts(1700,async()=>{
  const count=holdRoute();
  let requests=0;
  let counters=0;
  await page.route(costList,route=>{
    requests++;
    return route.fulfill({status:503,json:{error:'Musterfehler im Kostenabruf'}});
  });
  await page.route(countPath,route=>{
    counters++;
    return counters===1?count.resolve(route):route.continue();
  });
  await signIn(page);
  const metric=page.locator('.metric').filter({hasText:'Kosten ohne Zuordnung'});
  const delayed=await count.request;
  await expect(metric).toContainText('Wird geladen');
  await delayed.fulfill({status:503,json:{error:'Musterfehler im Kostenzähler'}});
  await expect(metric).toContainText('Anzahl nicht verfügbar');
  await expect(metric.locator('strong')).toHaveCount(0);
  await metric.getByRole('button',{name:'Kostenanzahl erneut laden'}).click();
  await expect(metric.locator('strong')).toHaveText(/^\d+$/);

  await project(page,'Büroinstallation Westflügel');
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  const open=page.getByRole('region',{name:'Offen',exact:true});
  await open.getByText('Karte hinzufügen',{exact:true}).click();
  await open.getByLabel('Kartentitel',{exact:true}).fill('Musteraufgabe ohne Kostenabruf');
  await open.getByRole('button',{name:'Karte anlegen',exact:true}).click();
  await expect(open.getByText('Musteraufgabe ohne Kostenabruf',{exact:true})).toBeVisible();
  expect(requests).toBe(0);
}));

test('Überholter Zähler bleibt nach gespeicherter Zuordnung und Ansichtswechsel ohne Wirkung',async({page})=>withCosts(1,async reference=>{
  const old=holdRoute();
  let reads=0;
  await page.route(countPath,route=>{
    reads++;
    return reads===1?old.resolve(route):route.continue();
  });
  await signIn(page);
  const previous=await old.request;
  const before=await (await previous.fetch()).json() as {count:number};

  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  await page.getByLabel('Zuordnung filtern').selectOption('unassigned');
  const choice=page.getByRole('combobox',{name:'Projekt für '+reference,exact:true});
  const saved=page.waitForResponse(response=>response.request().method()==='PATCH' && response.url().includes('/api/v1/costs/'));
  await chooseObject(page,choice,'Büroinstallation Westflügel');
  expect((await saved).ok()).toBe(true);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Übersicht',exact:true}).click();
  const metric=page.locator('.metric').filter({hasText:'Kosten ohne Zuordnung'}).locator('strong');
  await expect(metric).toHaveText(String(before.count-1));
  await previous.fulfill({json:before}).catch(()=>{});
  await expect(metric).toHaveText(String(before.count-1));
}));

test('Ein Kontowechsel in einem anderen Tab verwirft den ausstehenden Kostenabruf',async({page,context})=>{
  await signIn(page);
  const old=holdRoute();
  await page.route(costList,old.resolve);
  await page.getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  const previous=await old.request;
  const other=await context.newPage();
  try {
    await other.goto('/');
    await other.getByRole('heading',{name:'Übersicht',exact:true}).waitFor();
    await other.getByRole('button',{name:'Abmelden',exact:true}).click();
    await expect(other.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
    await signIn(other,'noah@example.test');
    await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
    await previous.fulfill({json:[{id:'muster',source:'manual',reference:'ALT-1',name:'Beleg aus früherer Sitzung',project_id:null,cents:1000}]}).catch(()=>{});
    await expect(page.getByText('Beleg aus früherer Sitzung',{exact:true})).toHaveCount(0);
    await page.unroute(costList,old.resolve);
    const password=process.env.DESK_DEMO_PASSWORD!;
    await page.getByLabel('E-Mail').fill('mira@example.test');
    await page.getByLabel('Passwort').fill(password);
    await page.getByRole('button',{name:'Anmelden',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Ist-Kosten',exact:true})).toBeVisible();
    await expect(page.getByLabel('Zuordnung filtern')).toBeEnabled();
  } finally { await other.close(); }
});

test('Kostenzähler verwendet dieselben Zugriffsrechte wie die Belegliste',async({browser,baseURL})=>withCosts(220,async()=>{
  const origin=new URL(baseURL!).origin;
  for(const email of [null,'mira@example.test','noah@example.test']) {
    const context=await browser.newContext({baseURL});
    try {
      if(email) {
        const login=await context.request.post('/api/v1/login',{headers:{Origin:origin},
          data:{email,password:process.env.DESK_DEMO_PASSWORD}});
        expect(login.status()).toBe(200);
      }
      const result=await context.request.get('/api/v1/costs/unassigned-count');
      expect(result.status()).toBe(email?200:401);
      expect((await context.request.get('/api/v1/costs')).status()).toBe(email?200:401);
      if(email) {
        let cursor='start';
        let count=0;
        for(;;) {
          const page=await context.request.get('/api/v1/costs',{params:{cursor,limit:200}});
          expect(page.status()).toBe(200);
          const costs=await page.json() as {id:string;project_id:string|null}[];
          count+=costs.filter(row=>row.project_id===null).length;
          if(costs.length<200) break;
          cursor=costs[costs.length-1].id;
        }
        expect(count).toBeGreaterThanOrEqual(220);
        expect(await result.json()).toEqual({count});
      }
    } finally { await context.close(); }
  }
}));

test('Controlling lädt die Planwerte getrennt und wiederholt einen fehlgeschlagenen Abruf',async({page})=>withCosts(1,async reference=>{
  const projectName='Büroinstallation Westflügel';
  await signIn(page);
  await page.getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  const choice=page.getByRole('combobox',{name:'Projekt für '+reference,exact:true});
  await expect(choice).toBeVisible();
  await page.route('**/api/v1/costs/*',route=>route.fulfill({status:409,json:{
    error:'Musterkonflikt',code:'cost_assignment_conflict',
    current_assignment:{project_id:null,auto_assignment_blocked:true},
  }}),{times:1});
  await page.route('**/api/v1/lines?*',route=>route.fulfill({status:503,json:{error:'Musterfehler im Planabruf'}}),{times:1});
  await chooseObject(page,choice,projectName);
  await expect(page.getByText('Musterfehler im Planabruf',{exact:true})).toHaveCount(0);
  await project(page,projectName);
  await page.getByRole('link',{name:'Controlling',exact:true}).click();
  const deviation=page.locator('.metric').filter({hasText:'Abweichung'}).locator('strong');
  await expect(deviation).toHaveText('–');
  await page.getByRole('button',{name:'Kalkulationspositionen erneut laden'}).click();
  await expect(deviation).toHaveText(/€/);
}));
