import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { holdRoute,signIn } from './session';

const linesPath='/api/v1/lines';
const pageSize=200;
type Line={id:string;project_id:string;kind:'buy'|'sell';name:string;quantity:number;unit_cents:number};

async function seedCalculation() {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contactId=crypto.randomUUID();
  const projectId=crypto.randomUUID();
  const otherId=crypto.randomUUID();
  const projectName='Musterkalkulation '+projectId.slice(0,8);
  const marker='000 Musterauftrag '+projectId.slice(0,8)+' ';
  const labels=['001','002 Ähre','002 Ähre','002 apfel','002 Büro'];
  const buys:Line[]=Array.from({length:pageSize+1},(_,index)=>({
    id:projectId.slice(0,24)+String(pageSize+1-index).padStart(12,'0'),
    project_id:projectId,kind:'buy',name:marker+(labels[index] ?? String(index+1).padStart(3,'0')),
    quantity:1,unit_cents:index===1?900:index===2?1100:index===pageSize?50_000:1000,
  }));
  const sale:Line={id:crypto.randomUUID(),project_id:projectId,kind:'sell',name:marker+'Angebot',quantity:2,unit_cents:3750};
  const other:Line={id:crypto.randomUUID(),project_id:otherId,kind:'buy',name:'999 Fremdposition '+projectId.slice(0,8),quantity:3,unit_cents:10_000};
  const lines=[...buys,sale,other];
  await client.connect();
  try {
    await client.query('begin');
    await client.query('insert into contacts (id,name) values ($1,$2)',[contactId,'Musterkontakt '+contactId.slice(0,8)]);
    await client.query('insert into projects (id,name,contact_id) values ($1,$2,$3),($4,$5,$3)',
      [projectId,projectName,contactId,otherId,'Anderes Musterprojekt '+otherId.slice(0,8)]);
    await client.query('insert into lines (id,project_id,kind,name,quantity,unit_cents) '
      +'select id,project_id,kind,name,quantity,unit_cents from jsonb_to_recordset($1::jsonb) '
      +'as entry(id uuid,project_id uuid,kind text,name text,quantity integer,unit_cents integer)',[JSON.stringify(lines)]);
    await client.query('commit');
  } catch(error) {
    await client.end();
    throw error;
  }
  return {
    buys,sale,other,lines,marker,projectId,projectName,
    async cleanup() {
      try {
        await client.query('delete from lines where project_id=any($1::uuid[])',[[projectId,otherId]]);
        await client.query('delete from projects where id=any($1::uuid[])',[[projectId,otherId]]);
        await client.query('delete from contacts where id=$1',[contactId]);
      } finally { await client.end(); }
    },
  };
}

function isLinePage(url:URL) {
  return url.pathname===linesPath && url.searchParams.has('limit');
}

function isFirstPage(route:Route) {
  const params=new URL(route.request().url()).searchParams;
  return params.get('cursor')==='start' || (!params.has('cursor') && params.get('offset')==='0');
}

function calculation(page:Page) {
  return page.getByRole('region',{name:'Kalkulation',exact:true});
}

function totals(page:Page) {
  return calculation(page).getByRole('group',{name:'Kalkulationssummen'}).locator('strong');
}

test('Umbenennung zwischen Positionsseiten erhält Kalkulation und Controlling',async({page,request,baseURL},info)=>{
  const data=await seedCalculation();
  try {
    const origin=new URL(baseURL!).origin;
    const login=await request.post('/api/v1/login',{
      headers:{Origin:origin},
      data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
    });
    expect(login.status(),await login.text()).toBe(200);
    const pages:Line[][]=[];
    await page.route(isLinePage,async route=>{
      expect(new URL(route.request().url()).searchParams.get('project_id')).toBe(data.projectId);
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      pages.push(await response.json() as Line[]);
      if(isFirstPage(route)) {
        const change=await request.patch(linesPath+'/'+data.buys[0].id,{
          headers:{Origin:origin},data:{name:'Zulieferung '+data.buys[0].name},
        });
        expect(change.ok(),await change.text()).toBe(true);
      }
      await route.fulfill({response});
    });
    await signIn(page);
    expect(pages).toHaveLength(0);
    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
    await page.getByRole('button',{name:data.projectName,exact:true}).click();
    await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
    await expect(totals(page).first()).toBeVisible();
    await page.unroute(isLinePage);
    expect(pages[0]).toHaveLength(pageSize);
    const ids=new Set([...data.buys,data.sale].map(line=>line.id));
    const received=pages.flat().map(line=>line.id).filter(id=>ids.has(id));
    expect.soft(received.toSorted(),'Alle erstellten Positionen müssen genau einmal ankommen').toEqual([...ids].sort());
    await info.attach('Kalkulationssummen',{body:JSON.stringify(await totals(page).allTextContents()),contentType:'application/json'});
    await expect.soft(totals(page)).toHaveText(['2.500,00 €','75,00 €'],{timeout:1000});
    const panel=calculation(page);
    const ordered=panel.getByRole('row').filter({hasText:data.marker+'002'}).getByRole('cell').and(panel.locator('td:nth-child(4)'));
    await expect.soft(ordered).toHaveText(['11,00 €','9,00 €','10,00 €','10,00 €'],{timeout:1000});
    await expect(panel.getByRole('row').last().getByRole('cell').first()).toHaveText('Verkauf');
    await expect(panel.getByText(data.other.name,{exact:true})).toHaveCount(0);

    await page.getByRole('link',{name:'Controlling',exact:true}).click();
    const buy=page.locator('.metric').filter({hasText:'Einkauf geplant'}).locator('strong');
    const sell=page.locator('.metric').filter({hasText:'Verkauf geplant'}).locator('strong');
    await expect(buy).toBeVisible();
    await info.attach('Controlling',{body:JSON.stringify([await buy.innerText(),await sell.innerText()]),contentType:'application/json'});
    await expect.soft(buy).toHaveText('2.500,00 €',{timeout:1000});
    await expect(sell).toHaveText('75,00 €');
  } finally { await data.cleanup(); }
});

test('Fehler auf einer Positionsfolgeseite zeigt keine Teilsumme und erlaubt erneutes Laden',async({page})=>{
  const data=await seedCalculation();
  try {
    await signIn(page);
    await page.goto('/#projects/'+data.projectId+'/planning');
    await expect(totals(page)).toHaveText(['2.500,00 €','75,00 €']);
    await page.route(isLinePage,route=>isFirstPage(route)
      ? route.continue()
      : route.fulfill({status:503,json:{error:'Musterfehler auf Positionsfolgeseite'}}));
    await page.reload();
    await expect(calculation(page).getByRole('alert')).toContainText('Kalkulationspositionen konnten nicht vollständig geladen werden.');
    await expect(totals(page)).toHaveCount(0);
    await expect(page.getByRole('heading',{name:data.projectName,exact:true})).toBeVisible();
    await page.unroute(isLinePage);
    await calculation(page).getByRole('button',{name:'Kalkulationspositionen erneut laden'}).click();
    await expect(totals(page)).toHaveText(['2.500,00 €','75,00 €']);
    await expect(calculation(page).locator('tbody tr')).toHaveCount(pageSize+2);
  } finally { await data.cleanup(); }
});

test('Bestätigte Eingaben überstehen einen fehlerhaften Positionsabruf nach dem Speichern',async({page})=>{
  const data=await seedCalculation();
  try {
    await signIn(page);
    await page.goto('/#projects/'+data.projectId+'/planning');
    await expect(totals(page)).toHaveText(['2.500,00 €','75,00 €']);
    const line=data.buys[0];
    const row=calculation(page).getByRole('row').filter({has:page.getByText(line.name,{exact:true})});
    await row.getByText('Position bearbeiten',{exact:true}).press('Enter');
    const price=row.getByLabel('Einzelpreis netto in Euro');
    const quantity=row.getByLabel('Menge');
    const save=row.getByRole('button',{name:'Position aktualisieren'});
    const writes:unknown[]=[];
    page.on('request',request=>{
      if(request.method()==='PATCH' && new URL(request.url()).pathname===linesPath+'/'+line.id) writes.push(request.postDataJSON());
    });
    let failPage=true;
    let firstRead=true;
    const held=holdRoute();
    const failure={status:503,json:{error:'Musterfehler auf der Positionsfolgeseite'}};
    await page.route(isLinePage,route=>{
      if(!failPage || isFirstPage(route)) return route.continue();
      if(firstRead) {
        firstRead=false;
        return held.resolve(route);
      }
      return route.fulfill(failure);
    });
    await price.fill('12,35');
    await save.press('Enter');
    const pending=await held.request;
    await expect(page.getByText('Position aktualisiert.',{exact:true})).toBeVisible();
    await expect(price).toHaveValue('12,35');
    await pending.fulfill(failure);
    await expect(calculation(page).getByRole('alert')).toContainText('Die angezeigten Planwerte können veraltet sein.');
    await expect(totals(page)).toHaveText(['2.500,00 €','75,00 €']);
    await expect(price).toHaveValue('12,35');

    await quantity.fill('2');
    await save.press('Enter');
    await expect(quantity).toHaveValue('2');
    await expect(calculation(page).getByRole('button',{name:'Kalkulationspositionen erneut laden'})).toBeVisible();
    await expect(price).toHaveValue('12,35');
    expect(writes).toEqual([{unit_cents:1235,expected_fields:{unit_cents:1000}},{quantity:2,expected_fields:{quantity:1}}]);
    failPage=false;
    await calculation(page).getByRole('button',{name:'Kalkulationspositionen erneut laden'}).click();
    await expect(totals(page)).toHaveText(['2.514,70 €','75,00 €']);
    await expect(calculation(page).getByRole('alert')).toHaveCount(0);
    expect(writes).toEqual([{unit_cents:1235,expected_fields:{unit_cents:1000}},{quantity:2,expected_fields:{quantity:1}}]);
    await page.getByRole('link',{name:'Controlling',exact:true}).click();
    await expect(page.locator('.metric').filter({hasText:'Einkauf geplant'}).locator('strong')).toHaveText('2.514,70 €');
  } finally { await data.cleanup(); }
});
