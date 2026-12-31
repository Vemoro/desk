import { readFile } from 'node:fs/promises';
import { expect,test,type APIRequestContext,type Locator,type Page,type TestInfo } from '@playwright/test';
import pg from 'pg';
import { holdRoute,project,projectByName,signIn } from './session';

const path='/api/v1/movements';
const pageSize=200;
const itemName='Musterartikel für Teilkorrektur';
const receivedReference='LS-MUSTER-ORIGINAL';
const newReference='LS-MUSTER-NEUER-EINGANG';
const fillerReference=(id:string)=>'LS-MUSTER-'+id.slice(-12);
const correctionAction=';"Korrektur Wareneingang";';
type Movement={id:string;action:string;quantity:number;actor_id:string};

async function seedMovements(count=201) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const [itemId,fillerId,locationId]=Array.from({length:3},()=>crypto.randomUUID());
  const tag=itemId.slice(0,8);
  const id=(index:number)=>itemId.slice(0,24)+String(index).padStart(12,'0');
  await client.connect();
  try {
    await client.query('begin');
    const {rows:[{time,before,total}]}=await client.query<{time:Date;before:number;total:number}>(`
      select stamp as time,count(movements.id) filter(where created_at>=stamp+interval '100002 microseconds')::int as before,
        count(movements.id)::int as total
      from (select date_trunc('day',now())-interval '1 day' as stamp) boundary
      left join movements on true group by stamp`);
    expect(before,'Vor den Testdaten verbleibt Platz auf Seite eins').toBeLessThan(pageSize);
    const beforeCorrection=Math.min(pageSize-before-1,count-2);
    const ids=Array.from({length:count},(_,index)=>id(index+1));
    const correctionId=ids[beforeCorrection];
    const originalId=id(0);
    ids[ids.length-1]=originalId;
    const {rows:accounts}=await client.query<{id:string}>(`
      select id from users where email in ('mira@example.test','noah@example.test') order by email`);
    expect(accounts).toHaveLength(2);
    const [mira,noah]=accounts;
    await client.query("insert into items(id,name,code,kind) values($1,$2,$3,'consumable'),($4,$5,$6,'consumable')",
      [itemId,itemName,tag+'-M',fillerId,'Musterartikel für weitere Eingänge',tag+'-F']);
    await client.query('insert into locations(id,name) values($1,$2)',[locationId,'Musterlager für Teilkorrektur']);
    await client.query(`insert into movements(id,item_id,location_id,actor_id,action,quantity,created_at,delivery_reference)
      values($1,$2,$3,$4,'receive',2,$5::timestamptz+interval '100000 microseconds',$6)`,
    [originalId,itemId,locationId,mira.id,time,receivedReference]);
    await client.query(`insert into movements(id,item_id,location_id,actor_id,action,quantity,created_at,corrects_movement_id,correction_reason)
      values($1,$2,$3,$4,'correct_receive',1,$5::timestamptz+interval '100002 microseconds',$6,'Beim Eingang nachgezählt')`,
    [correctionId,itemId,locationId,mira.id,time,originalId]);
    // The correction shares its timestamp with preceding rows. The next row is one microsecond older,
    // with an ID sorting before the correction, so a millisecond-based cursor would skip it.
    const fillers=ids.flatMap((id,index)=>id===originalId || id===correctionId ? [] : [{id,earlier:index>beforeCorrection,reference:fillerReference(id)}]);
    await client.query(`insert into movements(id,item_id,location_id,actor_id,action,quantity,created_at,delivery_reference)
      select id,$1,$2,$3,'receive',1,$4::timestamptz+
        case when earlier then interval '100001 microseconds' else interval '100002 microseconds' end,reference
      from jsonb_to_recordset($5::jsonb) as row(id uuid,earlier boolean,reference text)`,
    [fillerId,locationId,mira.id,time,JSON.stringify(fillers)]);
    await client.query('commit');
    return {itemId,locationId,originalId,correctionId,ids,total:total+ids.length,noahId:noah.id,
      async corrections() {
        const {rows}=await client.query<{quantity:number}>(
          'select quantity from movements where corrects_movement_id=$1 order by created_at',[originalId]);
        return rows.map(row=>row.quantity);
      },
      async cleanup(taskTitle?:string) {
        try {
          if(taskTitle) await client.query('delete from tasks where name=$1',[taskTitle]);
          await client.query("delete from stock_write_requests where request_data->>'originalId'=$1 or request_data->>'item_id'=$2",
            [originalId,itemId]);
          await client.query('delete from movements where item_id=any($1::uuid[])',[[itemId,fillerId]]);
          await client.query('delete from items where id=any($1::uuid[])',[[itemId,fillerId]]);
          await client.query('delete from locations where id=$1',[locationId]);
        } finally { await client.end(); }
      },
    };
  } catch(error) {
    await client.end();
    throw error;
  }
}

function isMovementPage(url:URL) {
  return url.pathname===path && url.searchParams.has('limit');
}

async function openLedger(page:Page) {
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true}).click();
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
}

function movementRow(ledger:Locator,id:string) {
  return ledger.getByRole('row').filter({has:ledger.page().locator('#bewegung-'+id)});
}

async function downloadCsv(page:Page,ledger:Locator) {
  const event=page.waitForEvent('download');
  await ledger.getByRole('button',{name:'CSV herunterladen',exact:true}).click();
  const csv=await event;
  expect(csv.suggestedFilename()).toBe('lagerbewegungen.csv');
  return readFile((await csv.path())!,'utf8');
}

async function secondAccount(request:APIRequestContext,origin:string) {
  const response=await request.post('/api/v1/login',{
    headers:{Origin:origin},data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
  });
  expect(response.status(),await response.text()).toBe(200);
}

async function submitRemainder(page:Page,original:Locator,originalId:string) {
  const quantity=original.getByLabel('Korrekturmenge');
  await expect(quantity).toHaveAttribute('max','1');
  await quantity.fill('1');
  await original.getByLabel('Begründung').fill('Rest nachgezählt');
  const saved=page.waitForResponse(response=>response.request().method()==='POST'
    && new URL(response.url()).pathname===path+'/'+originalId+'/corrections');
  await original.getByRole('button',{name:'Korrektur buchen',exact:true}).click();
  const response=await saved;
  expect(response.status(),await response.text()).toBe(201);
  expect(await response.json()).toMatchObject({action:'correct_receive',quantity:1,corrects_movement_id:originalId});
}

async function captureLedger(page:Page,ledger:Locator,info:TestInfo) {
  if(process.env.DESK_MOVEMENT_EVIDENCE!=='1') return;
  await ledger.screenshot({path:info.outputPath('projektlager-hell.png'),animations:'disabled'});
  await page.getByRole('button',{name:'Dunkles Design'}).click();
  await ledger.screenshot({path:info.outputPath('projektlager-dunkel.png'),animations:'disabled'});
  await page.getByRole('button',{name:'Helles Design'}).click();
}

test('Anmeldung und Projektarbeit warten bei 1700 Lagerbewegungen nicht auf das Lagerjournal',async({page})=>{
  const data=await seedMovements(1700);
  const taskTitle='Material für Journalprüfung '+data.originalId;
  const requestedPages:string[]=[];
  page.on('request',request=>{
    const url=new URL(request.url());
    if(isMovementPage(url)) requestedPages.push(url.searchParams.get('cursor') ?? '');
  });
  try {
    await signIn(page);
    expect(requestedPages,'Die Anmeldung lädt keine Lagerbewegungen').toHaveLength(0);
    const target=await projectByName(page,'Büroinstallation Westflügel');
    await page.goto('/#projects/'+target.id+'/tasks');
    await page.reload();
    const open=page.getByRole('region',{name:'Offen',exact:true});
    await open.getByText('Karte hinzufügen',{exact:true}).click();
    await open.getByLabel('Kartentitel',{exact:true}).fill(taskTitle);
    await open.getByRole('button',{name:'Karte anlegen',exact:true}).click();
    await expect(open.getByRole('button',{name:taskTitle,exact:true})).toBeVisible();
    expect(requestedPages,'Die Kanban-Aktualisierung lädt keine Lagerbewegungen').toHaveLength(0);

    const held=holdRoute();
    await page.route(isMovementPage,held.resolve,{times:1});
    const ledger=await openLedger(page);
    const firstPage=await held.request;
    await expect(page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})).toBeVisible();
    await expect(ledger.getByRole('button',{name:'CSV herunterladen',exact:true})).toBeDisabled();
    await firstPage.fulfill({status:503,json:{error:'Musterfehler beim Journalabruf'}});
    await expect(ledger.getByRole('alert')).toBeVisible();
    await expect(ledger.locator('tbody tr')).toHaveCount(0);
    await ledger.getByRole('button',{name:'Lagerbewegungen erneut laden',exact:true}).click();
    await expect(ledger.getByText(`${data.total} von ${data.total} Bewegungen`,{exact:true})).toBeVisible();
    await expect(ledger.getByRole('button',{name:'CSV herunterladen',exact:true})).toBeEnabled();
    expect(requestedPages.filter(cursor=>cursor==='start')).toHaveLength(2);
  } finally { await data.cleanup(taskTitle); }
});

async function switchAccount(other:Page) {
  await other.goto('/');
  await other.getByRole('heading',{name:'Übersicht',exact:true}).waitFor();
  await other.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(other.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(other,'noah@example.test');
}

test('Ein in einem anderen Tab gewechseltes Konto verwirft den ausstehenden Journalabruf',async({page,context})=>{
  await signIn(page);
  const held=holdRoute();
  await page.route(isMovementPage,held.resolve,{times:1});
  await openLedger(page);
  const previous=await held.request;
  const requestDone=Promise.race([
    page.waitForEvent('requestfinished',request=>request===previous.request()),
    page.waitForEvent('requestfailed',request=>request===previous.request()),
  ]);
  const other=await context.newPage();
  try {
    await switchAccount(other);
    await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
    const oldReference='Musterbeleg aus früherer Sitzung';
    await previous.fulfill({json:[{
      id:crypto.randomUUID(),created_at:'2028-04-30T12:00:00Z',action:'receive',quantity:1,delivery_reference:oldReference,
    }]}).catch(()=>{});
    await requestDone;
    await page.reload();
    await expect(page.getByText('Noah Beispiel',{exact:true})).toBeVisible();
    const ledger=await openLedger(page);
    await expect(ledger.getByRole('button',{name:'CSV herunterladen',exact:true})).toBeEnabled();
    await expect(ledger.getByText(oldReference,{exact:true})).toHaveCount(0);
  } finally { await other.close(); }
});

test('Kontowechsel außerhalb des Projektlagers beendet die vorherige Sitzung vor dem ersten Journalabruf',async({page,context})=>{
  await signIn(page);
  await project(page,'Büroinstallation Westflügel');
  const requests:string[]=[];
  page.on('request',request=>{if(isMovementPage(new URL(request.url()))) requests.push(request.method());});
  const other=await context.newPage();
  try {
    await switchAccount(other);
    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true}).click();
    await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toBeVisible();
    expect(requests).toEqual([]);
  } finally { await other.close(); }
});

test('Wareneingang zwischen Bewegungsseiten erhält alle IDs, CSV und die buchbare Restkorrektur',async({page,request,baseURL},info)=>{
  const data=await seedMovements();
  try {
    const origin=new URL(baseURL!).origin;
    await secondAccount(request,origin);
    const pages:Movement[][]=[];
    let newReceipt:Movement|undefined;
    await page.route(isMovementPage,async route=>{
      // The next browser request starts after it has consumed the first real response.
      if(pages.length===1 && !newReceipt) {
        expect(pages[0]).toHaveLength(pageSize);
        expect(pages[0].at(-1)?.id).toBe(data.correctionId);
        const saved=await request.post(path,{headers:{Origin:origin},data:{
          action:'receive',item_id:data.itemId,location_id:data.locationId,quantity:1,delivery_reference:newReference,
        }});
        expect(saved.status(),await saved.text()).toBe(201);
        newReceipt=await saved.json() as Movement;
        expect(newReceipt).toMatchObject({action:'receive',quantity:1,actor_id:data.noahId});
      }
      const response=await route.fetch();
      expect(response.status(),await response.text()).toBe(200);
      pages.push(await response.json() as Movement[]);
      await route.fulfill({response});
    });
    await signIn(page);
    expect(pages).toHaveLength(0);
    const ledger=await openLedger(page);
    await expect(ledger.getByText(`${data.total} von ${data.total} Bewegungen`,{exact:true})).toBeVisible();
    await page.unroute(isMovementPage);
    expect(newReceipt).toBeDefined();
    const expected=new Set(data.ids);
    const delivered=pages.flat().map(row=>row.id);
    const fixtureIds=delivered.filter(id=>expected.has(id));
    const duplicates=fixtureIds.filter((id,index)=>fixtureIds.indexOf(id)!==index);
    const missing=data.ids.filter(id=>!fixtureIds.includes(id));
    await info.attach('Bewegungsseiten',{body:JSON.stringify({
      counts:pages.map(rows=>rows.length),fixtureCount:fixtureIds.length,uniqueFixtureCount:new Set(fixtureIds).size,
      correctionCount:fixtureIds.filter(id=>id===data.correctionId).length,duplicates,missing,newReceiptId:newReceipt!.id,
    }),contentType:'application/json'});
    expect.soft(duplicates,'Keine beim Start vorhandene Bewegung wird doppelt geliefert').toEqual([]);
    expect.soft(missing,'Alle beim Start vorhandenen Bewegungen werden geliefert').toEqual([]);
    expect.soft([...new Set(fixtureIds)],'Exakte PostgreSQL-Reihenfolge über die Seitengrenze').toEqual(data.ids);
    expect(delivered).not.toContain(newReceipt!.id);

    await ledger.getByRole('combobox',{name:'Lagerort filtern'}).selectOption(data.locationId);
    const pager=ledger.getByRole('navigation',{name:'Seiten der Lagerbewegungen'});
    const next=pager.getByRole('button',{name:'Weiter'});
    const previous=pager.getByRole('button',{name:'Zurück'});
    const displayed:string[]=[];
    for(const [index,count] of [50,50,50,50,1].entries()) {
      if(index) {
        await next.click();
        await expect(next).toBeFocused();
      }
      await expect(pager).toContainText(`Bewegungen ${index*50+1}–${index*50+count} von 201`);
      await expect(ledger.locator('tbody tr')).toHaveCount(count);
      displayed.push(...await ledger.locator('tbody span[id^="bewegung-"]').evaluateAll(
        anchors=>anchors.map(anchor=>anchor.id.slice('bewegung-'.length))));
    }
    expect(displayed,'Alle 201 gefilterten Bewegungen erscheinen genau einmal').toEqual(data.ids);
    const allMatches=await downloadCsv(page,ledger);
    expect(allMatches.trimEnd().split('\n')).toHaveLength(202);
    expect(allMatches.match(/LS-MUSTER-(?:ORIGINAL|\d{12})/g)).toEqual(data.ids
      .filter(id=>id!==data.correctionId).map(id=>id===data.originalId?receivedReference:fillerReference(id)));
    expect(allMatches).not.toContain(newReference);
    expect(allMatches).not.toContain('Hauptlager');
    await previous.click();
    await expect(previous).toBeFocused();
    const jump=movementRow(ledger,data.correctionId).getByRole('link',{name:/Original vom/});
    await jump.click();
    await expect(movementRow(ledger,data.originalId).locator('#bewegung-'+data.originalId)).toBeFocused();
    await expect(pager).toContainText('Bewegungen 201–201 von 201');
    const original=movementRow(ledger,data.originalId);
    const correction=movementRow(ledger,data.correctionId);
    const search=ledger.getByRole('searchbox',{name:'Lagerbewegungen suchen'});
    await search.fill(itemName);
    await expect.soft(ledger.getByText('2 von '+data.total+' Bewegungen',{exact:true})).toBeVisible({timeout:1500});
    await expect.soft(correction).toHaveCount(1,{timeout:1500});
    await expect(movementRow(ledger,newReceipt!.id)).toHaveCount(0);
    const originalLink=correction.getByRole('link',{name:/Original vom/}).first();
    await expect(originalLink).toHaveAttribute('href','#bewegung-'+data.originalId);
    await originalLink.click();
    await expect(original.locator('#bewegung-'+data.originalId)).toBeFocused();
    const csv=await downloadCsv(page,ledger);
    expect.soft(csv.split(correctionAction)).toHaveLength(2);
    expect(csv).toContain(receivedReference);
    expect(csv).not.toContain(newReference);

    const correct=original.getByRole('button',{name:'Korrigieren',exact:true});
    await expect.soft(correct).toBeVisible({timeout:1500});
    await captureLedger(page,ledger,info);
    if(await correct.isVisible()) {
      await correct.click();
      await submitRemainder(page,original,data.originalId);
      await expect(original.getByText('Vollständig korrigiert',{exact:true})).toBeVisible();
      await expect(original.locator('#bewegung-'+data.originalId)).toBeFocused();
      expect(await data.corrections()).toEqual([1,1]);
    }

    await page.reload();
    await expect(ledger.getByRole('heading',{name:'Lagerbewegungen',exact:true})).toBeVisible();
    await search.fill(itemName);
    await expect(movementRow(ledger,newReceipt!.id)).toContainText(newReference);
    await expect(movementRow(ledger,newReceipt!.id)).toContainText('Noah Beispiel');
    await expect(correction).toHaveCount(1);
    expect(await downloadCsv(page,ledger)).toContain(newReference);
  } finally { await data.cleanup(); }
});

test('Korrekturentwurf und gewählte Seite bleiben beim Blättern und beim Neuabruf erhalten',async({page})=>{
  const data=await seedMovements();
  try {
    await signIn(page);
    const ledger=await openLedger(page);
    await ledger.getByRole('combobox',{name:'Lagerort filtern'}).selectOption(data.locationId);
    const pager=ledger.getByRole('navigation',{name:'Seiten der Lagerbewegungen'});
    const next=pager.getByRole('button',{name:'Weiter'});
    const previous=pager.getByRole('button',{name:'Zurück'});
    for(let i=0;i<4;i++) await next.click();
    await expect(pager).toContainText('Bewegungen 201–201 von 201');
    const original=movementRow(ledger,data.originalId);
    await original.getByRole('button',{name:'Korrigieren',exact:true}).click();
    await original.getByLabel('Begründung').fill('Menge im Musterlager gezählt');
    await previous.click();
    await expect(ledger.locator('tbody tr')).toHaveCount(51);
    await expect(original).toBeHidden();
    await next.click();
    await expect(original.getByLabel('Begründung')).toHaveValue('Menge im Musterlager gezählt');

    const held=holdRoute();
    await page.route(isMovementPage,held.resolve,{times:1});
    await submitRemainder(page,original,data.originalId);
    const firstPage=await held.request;
    await expect(ledger.getByText('Lagerbewegungen werden geladen …',{exact:false})).toBeVisible();
    await previous.click();
    await expect(previous).toBeFocused();
    const filter=ledger.getByRole('combobox',{name:'Lagerort filtern'});
    await filter.focus();
    const response=await firstPage.fetch();
    await firstPage.fulfill({response});
    await expect(pager).toContainText('Bewegungen 151–200 von 202');
    await expect(filter).toBeFocused();
    expect(await data.corrections()).toEqual([1,1]);
  } finally { await data.cleanup(); }
});
for(const keepFilterFocus of [false,true]) {
  const name=keepFilterFocus?'Ein fokussierter Filter behält bei einem Seitenwechsel seinen Fokus':
    'Nach einer Korrektur folgt der Fokus dem Original über die Seitengrenze';
  test(name,async({page})=>{
    const data=await seedMovements(50);
    try {
      await signIn(page);
      const ledger=await openLedger(page);
      const filter=ledger.getByRole('combobox',{name:'Lagerort filtern'});
      await filter.selectOption(data.locationId);
      const pager=ledger.getByRole('navigation',{name:'Seiten der Lagerbewegungen'});
      await expect(pager).toHaveCount(0);
      const original=movementRow(ledger,data.originalId);
      await original.getByRole('button',{name:'Korrigieren',exact:true}).click();
      const held=holdRoute();
      await page.route(isMovementPage,held.resolve,{times:1});
      await submitRemainder(page,original,data.originalId);
      const firstPage=await held.request;
      if(keepFilterFocus) await filter.focus();
      const response=await firstPage.fetch();
      await firstPage.fulfill({response});
      if(keepFilterFocus) {
        await expect(pager).toContainText('Bewegungen 1–50 von 51');
        await expect(filter).toBeFocused();
      } else {
        await expect(pager).toContainText('Bewegungen 51–51 von 51');
        await expect(original.locator('#bewegung-'+data.originalId)).toBeFocused();
      }
      expect(await data.corrections()).toEqual([1,1]);
    } finally { await data.cleanup(); }
  });
}
test('Eine abgelehnte ausgeblendete Korrektur zeigt ihren Fehler oberhalb der Tabelle',async({page})=>{
  const data=await seedMovements();
  try {
    await signIn(page);
    const ledger=await openLedger(page);
    await ledger.getByRole('combobox',{name:'Lagerort filtern'}).selectOption(data.locationId);
    const pager=ledger.getByRole('navigation',{name:'Seiten der Lagerbewegungen'});
    for(let i=0;i<4;i++) await pager.getByRole('button',{name:'Weiter'}).click();
    const original=movementRow(ledger,data.originalId);
    await original.getByRole('button',{name:'Korrigieren',exact:true}).click();
    await original.getByLabel('Begründung').fill('Menge im Musterlager gezählt');
    const held=holdRoute();
    await page.route(path+'/'+data.originalId+'/corrections',held.resolve,{times:1});
    await original.getByRole('button',{name:'Korrektur buchen',exact:true}).click();
    const request=await held.request;
    const previous=pager.getByRole('button',{name:'Zurück'});
    await previous.click();
    await expect(ledger.getByText('Eine ausgeblendete Korrektur wird noch gebucht.')).toBeVisible();
    await request.fulfill({status:409,json:{error:'Musterkonflikt bei der Korrektur'}});
    await expect(ledger.getByRole('alert')).toContainText('Musterkonflikt bei der Korrektur');
    await expect(previous).toBeFocused();
    await pager.getByRole('button',{name:'Weiter'}).click();
    await expect(original.getByLabel('Begründung')).toHaveValue('Menge im Musterlager gezählt');
    await expect(original.getByRole('alert')).toContainText('Musterkonflikt bei der Korrektur');
    expect(await data.corrections()).toEqual([1]);
  } finally { await data.cleanup(); }
});
test('Fehler und doppelte IDs auf Bewegungsfolgeseiten erhalten die letzte vollständige Ansicht',async({page})=>{
  const data=await seedMovements();
  try {
    await signIn(page);
    const ledger=await openLedger(page);
    await ledger.getByRole('searchbox',{name:'Lagerbewegungen suchen'}).fill(itemName);
    const original=movementRow(ledger,data.originalId);
    const correct=original.getByRole('button',{name:'Korrigieren',exact:true});
    await expect(ledger.getByText('2 von '+data.total+' Bewegungen',{exact:true})).toBeVisible();
    const before=await downloadCsv(page,ledger);
    expect(before.split(correctionAction)).toHaveLength(2);
    let correctionPosts=0;
    page.on('request',request=>{
      if(request.method()==='POST' && new URL(request.url()).pathname===path+'/'+data.originalId+'/corrections') {
        correctionPosts++;
      }
    });
    let answeredPages=0;
    let failure:'http'|'duplicate'='http';
    let firstPage:Movement[]=[];
    await page.route(isMovementPage,async route=>{
      if(answeredPages===1) {
        answeredPages++;
        await route.fulfill(failure==='http'
          ? {status:503,json:{error:'Musterfehler auf Bewegungsfolgeseite.'}}
          : {json:[firstPage.at(-1)]});
        return;
      }
      const response=await route.fetch();
      expect(response.status(),await response.text()).toBe(200);
      firstPage=await response.json() as Movement[];
      expect(firstPage).toHaveLength(pageSize);
      answeredPages++;
      await route.fulfill({response});
    });

    await correct.click();
    await submitRemainder(page,original,data.originalId);
    const notice=ledger.getByRole('alert').filter({hasText:'Die angezeigten Bewegungen können veraltet sein.'});
    const retry=ledger.getByRole('button',{name:'Lagerbewegungen erneut laden',exact:true});
    async function expectPreviousSnapshot() {
      await expect(notice).toBeVisible();
      await expect(notice).toContainText('Die Änderung wurde gespeichert.');
      await expect(ledger.getByText('2 von '+data.total+' Bewegungen',{exact:true})).toBeVisible();
      await expect(correct).toBeVisible();
      expect(await downloadCsv(page,ledger)).toBe(before);
    }
    await expectPreviousSnapshot();
    expect(answeredPages).toBe(2);
    expect(await data.corrections()).toEqual([1,1]);

    failure='duplicate';
    answeredPages=0;
    const repeated=page.waitForResponse(response=>isMovementPage(new URL(response.url()))
      && new URL(response.url()).searchParams.get('cursor')!=='start'
      && new URL(response.url()).searchParams.get('offset')!=='0');
    await retry.click();
    expect(await (await repeated).json()).toEqual([firstPage.at(-1)]);
    await expect(retry).toBeEnabled();
    await expectPreviousSnapshot();
    expect(answeredPages).toBe(2);

    await page.unroute(isMovementPage);
    await retry.click();
    await expect(notice).toBeHidden();
    await expect(ledger.getByText('3 von '+(data.total+1)+' Bewegungen',{exact:true})).toBeVisible();
    await expect(original.getByText('Vollständig korrigiert',{exact:true})).toBeVisible();
    await expect(original.locator('#bewegung-'+data.originalId)).toBeFocused();
    expect((await downloadCsv(page,ledger)).split(correctionAction)).toHaveLength(3);
    expect(correctionPosts).toBe(1);
    expect(await data.corrections()).toEqual([1,1]);
  } finally { await data.cleanup(); }
});

test('Letzter vollständiger Journalstand übersteht Ansichtswechsel und Serverfehler nach einer Buchung',async({page})=>{
  const data=await seedMovements();
  try {
    await signIn(page);
    const ledger=await openLedger(page);
    const original=movementRow(ledger,data.originalId);
    const correct=original.getByRole('button',{name:'Korrigieren',exact:true});
    await ledger.getByRole('searchbox',{name:'Lagerbewegungen suchen'}).fill(itemName);
    await expect(correct).toBeVisible();
    const before=await downloadCsv(page,ledger);
    await page.route(isMovementPage,route=>route.fulfill({status:503}));
    await correct.click();
    await submitRemainder(page,original,data.originalId);
    const notice=ledger.getByRole('alert');
    await expect(notice).toContainText('Die Änderung wurde gespeichert.');

    await project(page,'Büroinstallation Westflügel');
    const failedReload=page.waitForResponse(response=>isMovementPage(new URL(response.url())) && response.status()===503);
    await openLedger(page);
    await failedReload;
    await expect(notice).toContainText('Die angezeigten Bewegungen können veraltet sein.');
    await expect(correct).toBeVisible();
    expect(await downloadCsv(page,ledger)).toBe(before);

    await correct.click();
    await original.getByLabel('Korrekturmenge').fill('1');
    await original.getByLabel('Begründung').fill('Musterprüfung eines alten Journalstands');
    const rejected=page.waitForResponse(response=>response.request().method()==='POST'
      && new URL(response.url()).pathname===path+'/'+data.originalId+'/corrections');
    await original.getByRole('button',{name:'Korrektur buchen',exact:true}).click();
    expect((await rejected).status()).toBe(409);
    expect(await data.corrections()).toEqual([1,1]);
  } finally { await data.cleanup(); }
});
