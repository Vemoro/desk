import { expect,test,type Locator,type Page,type Response } from '@playwright/test';
import pg from 'pg';
import { holdRoute,settleResponse,signIn } from './session';

const pageSize=50;
type TimelineEntry={kind:string;id:string;created_at:string;actor_id:string;status:string};

async function seedHistory(eventCount:number) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contactId=crypto.randomUUID();
  const projectId=crypto.randomUUID();
  const emptyId=crypto.randomUUID();
  const ids=Array.from({length:eventCount},()=>crypto.randomUUID());
  await client.connect();
  try {
    await client.query('begin');
    await client.query('insert into contacts(id,name) values($1,$2)',[contactId,'Muster Auftragsservice']);
    await client.query('insert into projects(id,contact_id,name) values($1,$3,$4),($2,$3,$5)',
      [projectId,emptyId,contactId,'Büroinstallation mit Verlauf','Büroinstallation ohne Verlauf']);
    await client.query(`insert into project_history(id,project_id,actor_id,kind,source,previous_status,status,created_at)
      select event.id,$1,users.id,'stage','desk',
        case when event.position%2=1 then 'planning' else 'inquiry' end,
        case when event.position%2=1 then 'inquiry' else 'planning' end,
        timestamptz '2025-05-12T08:00:00Z' - event.position * interval '1 minute'
      from unnest($2::uuid[]) with ordinality as event(id,position)
      cross join users where users.email='mira@example.test'`,[projectId,ids]);
    await client.query('commit');
  } catch(error) {
    await client.end();
    throw error;
  }
  return {
    projectId,emptyId,keys:ids.map(id=>'stage:'+id),
    async cleanup() {
      try {
        await client.query('delete from projects where contact_id=$1',[contactId]);
        await client.query('delete from contacts where id=$1',[contactId]);
      } finally { await client.end(); }
    },
  };
}

function history(page:Page,projectId:string) {
  const path='/api/v1/projects/'+projectId;
  const isTimeline=(url:URL)=>url.pathname===path+'/activity';
  const table=page.getByRole('table');
  return {
    path,isTimeline,table,heading:page.getByRole('heading',{name:'Projektverlauf',exact:true}),
    open:()=>page.goto('/#projects/'+projectId+'/history'),
    response:()=>page.waitForResponse(response=>response.request().method()==='GET' && isTimeline(new URL(response.url()))),
    older:page.getByRole('button',{name:'Ältere Ereignisse',exact:true}),
    newer:page.getByRole('button',{name:'Neuere Ereignisse',exact:true}),
    retry:page.getByRole('button',{name:'Erneut laden',exact:true}),
  };
}

function expectCursor(response:Response,cursor:string) {
  const url=new URL(response.url());
  expect.soft(url.searchParams.get('limit'),'Der Browser fordert einen zusätzlichen Treffer an').toBe(String(pageSize+1));
  expect.soft(url.searchParams.get('cursor'),'Anker der Browseranfrage').toBe(cursor);
  expect.soft(url.searchParams.has('offset'),'Die Browseranfrage enthält keinen Offset').toBe(false);
}

async function visibleEntries(table:Locator,response:Response,cursor:string) {
  expect(response.status(),await response.text()).toBe(200);
  expectCursor(response,cursor);
  const visible=(await response.json() as TimelineEntry[]).slice(0,pageSize);
  await expect.poll(()=>table.locator('tbody time').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('datetime'))))
    .toEqual(visible.map(event=>event.created_at));
  return visible;
}

const entryKey=(event:TimelineEntry)=>event.kind+':'+event.id;

test('Projektverlauf hält die Leseposition nach einem Statuswechsel durch ein zweites Konto',async({page,request,baseURL},info)=>{
  const data=await seedHistory(101);
  try {
    await signIn(page);
    const headers={Origin:new URL(baseURL!).origin};
    const login=await request.post('/api/v1/login',{headers,data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD}});
    expect(login.status(),await login.text()).toBe(200);
    const actor=await request.get('/api/v1/me');
    expect(actor.status()).toBe(200);
    const {id:actorId}=await actor.json();
    const view=history(page,data.projectId);

    const firstResponse=view.response();
    await view.open();
    const first=await visibleEntries(view.table,await firstResponse,'start');
    expect(first.map(entryKey)).toEqual(data.keys.slice(0,50));
    await expect(view.newer).toBeDisabled();

    const changed=await request.patch(view.path+'/stage',{headers,data:{stage:'planning'}});
    expect(changed.status(),await changed.text()).toBe(200);
    expect(await changed.json()).toMatchObject({stage:'planning'});

    const secondResponse=view.response();
    await view.older.focus();
    await expect(view.older).toBeFocused();
    await page.keyboard.press('Enter');
    const second=await visibleEntries(view.table,await secondResponse,data.keys[49]);
    await expect.soft(view.heading).toBeFocused({timeout:1500});

    const thirdResponse=view.response();
    await view.newer.focus();
    await page.keyboard.press('Tab');
    await expect(view.older).toBeFocused();
    await page.keyboard.press('Space');
    const third=await visibleEntries(view.table,await thirdResponse,data.keys[99]);
    await expect(view.older).toBeDisabled();

    const displayed=[...first,...second,...third].map(entryKey);
    const unique=new Set(displayed);
    const duplicates=displayed.filter((key,index)=>displayed.indexOf(key)<index);
    const missing=data.keys.filter(key=>!unique.has(key));
    await info.attach('Verlauf beim Wechsel zu älteren Ereignissen',{contentType:'application/json',body:JSON.stringify({
      pageCounts:[first.length,second.length,third.length],
      firstTwoPageCount:first.length+second.length,
      firstTwoPageUniqueCount:new Set([...first,...second].map(entryKey)).size,
      uniqueCount:unique.size,duplicates,missing,firstPageEnd:entryKey(first.at(-1)!),secondPageStart:entryKey(second[0]),
    })});
    expect.soft(duplicates,'Jedes vorhandene Ereignis erscheint nur einmal').toEqual([]);
    expect.soft(missing,'Alle beim Öffnen vorhandenen Ereignisse bleiben erreichbar').toEqual([]);
    expect.soft(displayed,'Die drei sichtbaren Seiten erhalten die Reihenfolge aller 101 Ereignisse').toEqual(data.keys);

    const backResponse=view.response();
    await view.newer.click();
    const back=await visibleEntries(view.table,await backResponse,data.keys[49]);
    expect(back.map(entryKey)).toEqual(second.map(entryKey));

    const latestResponse=view.response();
    await view.newer.click();
    const latest=await visibleEntries(view.table,await latestResponse,'start');
    expect(latest[0]).toMatchObject({kind:'stage',actor_id:actorId,status:'planning'});
    await expect(view.table.locator('tbody tr').first()).toContainText('Anfrage → Planung');
    await expect(view.table.locator('tbody tr').first()).toContainText('Noah Beispiel');
    expect(latest.slice(1).map(entryKey)).toEqual(data.keys.slice(0,49));

    const nextResponse=view.response();
    await view.older.click();
    const next=await visibleEntries(view.table,await nextResponse,data.keys[48]);
    expect(next.map(entryKey)).toEqual(data.keys.slice(49,99));

    const reloadResponse=view.response();
    await page.reload();
    const reloaded=await visibleEntries(view.table,await reloadResponse,'start');
    expect(reloaded.map(entryKey)).toEqual(latest.map(entryKey));
    await expect(view.newer).toBeDisabled();
  } finally { await data.cleanup(); }
});

test.describe('Projektverlauf mit Touch',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844},deviceScaleFactor:2});

  test('Ereignisfilter wechselt zur ersten Seite und behält die Auswahl beim erneuten Laden',async({page})=>{
    const data=await seedHistory(101);
    try {
      await signIn(page);
      const view=history(page,data.projectId);
      const filter=page.getByRole('combobox',{name:'Ereignisart filtern'});
      const first=view.response();
      await view.open();
      await visibleEntries(view.table,await first,'start');
      await expect(filter).toHaveValue('');

      const selected=view.response();
      await filter.focus();
      await page.keyboard.press('ArrowDown');
      const stage=await selected;
      expect(new URL(stage.url()).searchParams.get('category')).toBe('stage');
      await visibleEntries(view.table,stage,'start');
      await expect(filter).toBeFocused();
      const older=view.response();
      await view.older.tap();
      await visibleEntries(view.table,await older,data.keys[49]);

      const slow=holdRoute();
      await page.route(url=>view.isTimeline(url) && url.searchParams.get('category')==='warehouse',slow.resolve);
      await filter.selectOption('warehouse');
      const stale=await slow.request;
      expect(new URL(stale.request().url()).searchParams.get('cursor')).toBe('start');

      await page.route(url=>view.isTimeline(url) && url.searchParams.get('category')==='calculation',route=>route.fulfill({
        status:503,json:{error:'Der Musterverlauf ist vorübergehend nicht verfügbar.'},
      }),{times:1});
      const errorResponse=view.response();
      await filter.selectOption('calculation');
      const failure=await errorResponse;
      expect(failure.status()).toBe(503);
      expectCursor(failure,'start');
      await expect(page.getByRole('alert')).toHaveText('Der Musterverlauf ist vorübergehend nicht verfügbar.');
      await settleResponse(page,stale,[]);
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(filter).toHaveValue('calculation');

      const retryResponse=view.response();
      await view.retry.tap();
      const retried=await retryResponse;
      expect(retried.url()).toBe(failure.url());
      expect(await retried.json()).toEqual([]);
      await expect(page.getByText('Keine Ereignisse in dieser Kategorie.',{exact:true})).toBeVisible();
      await expect(view.newer).toBeHidden();
      const all=view.response();
      await page.getByRole('button',{name:'Alle Ereignisse',exact:true}).tap();
      const cleared=await all;
      expect(new URL(cleared.url()).searchParams.has('category')).toBe(false);
      await visibleEntries(view.table,cleared,'start');
      await expect(filter).toBeFocused();
    } finally { await data.cleanup(); }
  });

  test('Erneutes Laden behält den Anker und eine volle letzte Seite bietet keine weiteren Ereignisse an',async({page})=>{
    const data=await seedHistory(100);
    try {
      await signIn(page);
      const view=history(page,data.projectId);
      const firstResponse=view.response();
      await view.open();
      const first=await visibleEntries(view.table,await firstResponse,'start');
      expect(first.map(entryKey)).toEqual(data.keys.slice(0,50));

      await page.route(view.isTimeline,route=>route.fulfill({
        status:503,json:{error:'Der Musterverlauf ist vorübergehend nicht verfügbar.'},
      }),{times:1});
      const failureResponse=view.response();
      await view.older.tap();
      const failure=await failureResponse;
      expect(failure.status()).toBe(503);
      expectCursor(failure,data.keys[49]);
      await expect(view.retry).toBeVisible();
      await expect(page.getByRole('alert')).toHaveText('Der Musterverlauf ist vorübergehend nicht verfügbar.');

      const retryResponse=view.response();
      await view.retry.tap();
      const repeated=await retryResponse;
      expect(repeated.url()).toBe(failure.url());
      const second=await visibleEntries(view.table,repeated,data.keys[49]);
      expect(second.map(entryKey)).toEqual(data.keys.slice(50));
      await expect.soft(view.heading).toBeFocused({timeout:1500});
      await expect(view.older).toBeDisabled();
      await expect(view.retry).toBeHidden();

      const backResponse=view.response();
      await view.newer.tap();
      expect((await visibleEntries(view.table,await backResponse,'start')).map(entryKey)).toEqual(first.map(entryKey));

      const empty=history(page,data.emptyId);
      const emptyResponse=empty.response();
      await empty.open();
      const response=await emptyResponse;
      expect(response.status(),await response.text()).toBe(200);
      expectCursor(response,'start');
      expect(await response.json()).toEqual([]);
      await expect(page.getByText('Noch keine Einträge.',{exact:true})).toBeVisible();
      await expect(empty.older).toBeHidden();
      await expect(empty.newer).toBeHidden();
    } finally { await data.cleanup(); }
  });
});
