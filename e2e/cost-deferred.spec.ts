import { expect,test } from '@playwright/test';
import { chooseObject,holdRoute,project,signIn } from './session';

const costList=(url:URL)=>url.pathname==='/api/v1/costs' && url.searchParams.has('cursor');
const countPath='**/api/v1/costs/unassigned-count';

test('Anmeldung und Kanban laden keine Kostenbelege und ein fehlerhafter Zähler bleibt separat',async({page})=>{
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
  await page.getByText('Karte hinzufügen',{exact:true}).click();
  await page.getByLabel('Kartentitel',{exact:true}).fill('Musteraufgabe ohne Kostenabruf');
  await page.getByRole('button',{name:'Karte anlegen',exact:true}).click();
  await expect(page.getByText('Musteraufgabe ohne Kostenabruf',{exact:true})).toBeVisible();
  expect(requests).toBe(0);
});

test('Überholter Zähler bleibt nach gespeicherter Zuordnung und Ansichtswechsel ohne Wirkung',async({page})=>{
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
  const choice=page.getByRole('combobox',{name:/^Projekt für /}).first();
  const saved=page.waitForResponse(response=>response.request().method()==='PATCH' && response.url().includes('/api/v1/costs/'));
  await chooseObject(page,choice,'Büroinstallation Westflügel');
  expect((await saved).ok()).toBe(true);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Übersicht',exact:true}).click();
  const metric=page.locator('.metric').filter({hasText:'Kosten ohne Zuordnung'}).locator('strong');
  await expect(metric).toHaveText(String(before.count-1));
  await previous.fulfill({json:before}).catch(()=>{});
  await expect(metric).toHaveText(String(before.count-1));
});

test('Kostenzähler verwendet dieselben Zugriffsrechte wie die Belegliste',async({browser,baseURL})=>{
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
      if(email) {
        const costs=await (await context.request.get('/api/v1/costs')).json() as {project_id:string|null}[];
        expect(await result.json()).toEqual({count:costs.filter(row=>row.project_id===null).length});
      }
    } finally { await context.close(); }
  }
});
