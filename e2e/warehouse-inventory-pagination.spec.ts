import { expect,test,type APIRequestContext,type Locator,type Page } from '@playwright/test';
import pg from 'pg';
import { signIn } from './session';

const pageSize=200;
const resources=['items','locations'] as const;
type Resource=(typeof resources)[number];
type Entry={id:string;name:string};
type InventoryPage={cursor:string|null;offset:string|null;rows:Entry[]};

function fixtureId(resource:Resource,position:number) {
  const prefix=resource==='items'?'3491':'3492';
  return '00000000-0000-4000-8000-'+prefix+String(position).padStart(8,'0');
}

async function seedInventory() {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const baseEntries=(resource:Resource,label:string)=>Array.from({length:201},(_,index)=>{
    const position=String(index+1).padStart(3,'0');
    return {id:fixtureId(resource,index+1),name:'0000 Muster'+label+' '+position};
  });
  const sortNames=['Zubehör','Teil 2','Teil 10','Änderung'];
  const items=[
    ...baseEntries('items','artikel').map((entry,index)=>({...entry,code:'DESK349-'+String(index+1).padStart(3,'0')})),
    ...[...sortNames,'Teil 2'].map((name,index)=>({
      id:fixtureId('items',202+index),name,code:'DESK349-SORT-'+(5-index),
    })),
  ];
  const locations=[
    ...baseEntries('locations','lager'),
    // Both spellings compare equal under the German collator, but satisfy the SQL unique constraint.
    ...[...sortNames,'A\u0308nderung'].map((name,index)=>({id:fixtureId('locations',202+index),name})),
  ];
  const target={item:items[200],location:locations[200]};
  await client.connect();
  try {
    await client.query('begin');
    await client.query(`insert into items(id,name,code,kind)
      select id,name,code,'consumable' from jsonb_to_recordset($1) as entry(id uuid,name text,code text)`,[JSON.stringify(items)]);
    await client.query(`insert into locations(id,name)
      select id,name from jsonb_to_recordset($1) as entry(id uuid,name text)`,[JSON.stringify(locations)]);
    await client.query(`insert into movements(item_id,location_id,actor_id,action,quantity)
      select $1,$2,id,'receive',5 from users where email='noah@example.test'`,[target.item.id,target.location.id]);
    const before={
      items:(await client.query<Entry>('select id,name from items order by id')).rows,
      locations:(await client.query<Entry>('select id,name from locations order by id')).rows,
    };
    await client.query('commit');
    return {items,locations,target,before,async cleanup(){
      try {
        await client.query('delete from movements where item_id=$1',[target.item.id]);
        await client.query('delete from items where id=any($1::uuid[])',[items.map(entry=>entry.id)]);
        await client.query('delete from locations where id=any($1::uuid[])',[locations.map(entry=>entry.id)]);
      } finally { await client.end(); }
    }};
  } catch(error) {
    await client.end();
    throw error;
  }
}

function isInventoryPage(resource:Resource) {
  return (url:URL)=>url.pathname==='/api/v1/'+resource && url.searchParams.has('limit');
}

async function rename(request:APIRequestContext,headers:{Origin:string},resource:Resource,id:string,name:string) {
  const response=await request.patch('/api/v1/'+resource+'/'+id,{headers,data:{name}});
  expect(response.status(),await response.text()).toBe(200);
  expect(await response.json()).toMatchObject({id,name});
}

function warehouse(page:Page) {
  const stock=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Bestand je Lagerort',exact:true})});
  const receive=page.locator('details').filter({has:page.locator('summary').getByText('Wareneingang',{exact:true})});
  return {
    stock,receive,
    search:stock.getByRole('searchbox',{name:'Bestand suchen',exact:true}),
    filter:stock.getByRole('combobox',{name:'Lagerort filtern',exact:true}),
    article:receive.getByRole('combobox',{name:'Artikel',exact:true}),
    location:receive.getByRole('combobox',{name:'Lagerort',exact:true}),
    open:()=>page.goto('/#warehouse'),
    openReceive:()=>page.getByRole('heading',{name:'Projektlager',exact:true})
      .locator('..').getByRole('button',{name:'Wareneingang erfassen',exact:true}).click(),
  };
}

function stockCells(stock:Locator) {
  return stock.locator('tbody').getByRole('cell');
}

const germanNames=new Intl.Collator('de-DE');
function compareNames(first:Entry,second:Entry) {
  return germanNames.compare(first.name,second.name) || (first.id<second.id?-1:Number(first.id>second.id));
}

function optionIds(control:Locator) {
  return control.locator('option').evaluateAll(options=>options.map(option=>(option as HTMLOptionElement).value).filter(Boolean));
}

test('Projektlager behält Artikel und Lagerorte bei Umbenennungen zwischen zwei Seiten',async({page,request,baseURL},info)=>{
  const data=await seedInventory();
  try {
    const headers={Origin:new URL(baseURL!).origin};
    const login=await request.post('/api/v1/login',{headers,data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD}});
    expect(login.status(),await login.text()).toBe(200);
    const names={items:'ZZZ Artikel umbenannt',locations:'ZZZ Lagerort umbenannt'};
    const collected:Record<Resource,InventoryPage[]>={items:[],locations:[]};
    for(const resource of resources) {
      await page.route(isInventoryPage(resource),async route=>{
        const pages=collected[resource];
        if(pages.length===1) await rename(request,headers,resource,data[resource][0].id,names[resource]);
        const response=await route.fetch();
        expect(response.status(),await response.text()).toBe(200);
        const params=new URL(route.request().url()).searchParams;
        pages.push({cursor:params.get('cursor'),offset:params.get('offset'),rows:await response.json() as Entry[]});
        await route.fulfill({response});
      });
    }

    await signIn(page);
    for(const resource of resources) {
      await page.unroute(isInventoryPage(resource));
      const pages=collected[resource];
      expect(pages).toHaveLength(2);
      expect(pages[0].rows).toHaveLength(pageSize);
      expect(pages[0].rows[0]).toMatchObject(data[resource][0]);
      expect(pages[0].rows.map(row=>row.id)).not.toContain(data[resource][200].id);
      const ids=pages.flatMap(part=>part.rows.map(row=>row.id));
      const duplicates=ids.filter((id,index)=>ids.indexOf(id)<index);
      const missing=data.before[resource].map(entry=>entry.id).filter(id=>!ids.includes(id));
      await info.attach(resource,{contentType:'application/json',body:JSON.stringify({
        pageCounts:pages.map(part=>part.rows.length),duplicates,missing,
        cursors:pages.map(part=>part.cursor),offsets:pages.map(part=>part.offset),
      })});
      expect.soft(duplicates,resource+' enthält jede ID höchstens einmal').toEqual([]);
      expect.soft(missing,resource+' enthält alle zu Beginn vorhandenen IDs').toEqual([]);
      expect.soft(ids,resource+' wird in UUID-Reihenfolge geladen').toEqual(data.before[resource].map(entry=>entry.id));
      expect.soft(pages.map(part=>part.cursor)).toEqual(['start',pages[0].rows.at(-1)!.id]);
      expect.soft(pages.map(part=>part.offset)).toEqual([null,null]);
    }

    const view=warehouse(page);
    await view.open();
    await expect(view.stock.getByRole('columnheader').nth(2)).toHaveText('Physisch');
    await view.search.fill(data.target.item.code);
    await expect.soft(stockCells(view.stock))
      .toHaveText([data.target.item.name,data.target.location.name,'5','0','5'],{timeout:1500});

    await view.openReceive();
    const expectedLocations=data.before.locations.toSorted(compareNames).map(entry=>entry.id);
    expect.soft(await optionIds(view.location)).toEqual(expectedLocations);
    expect.soft(await optionIds(view.filter)).toEqual(expectedLocations);
    await view.article.press('Enter');
    const dialog=page.getByRole('dialog',{name:'Artikel wählen'});
    const pickerSearch=dialog.getByRole('searchbox',{name:'Einträge suchen'});
    await expect(pickerSearch).toBeFocused();
    await pickerSearch.fill('DESK349-SORT-');
    const results=dialog.getByRole('list',{name:'Einträge'}).getByRole('button');
    const sortItems=data.items.filter(entry=>entry.code.startsWith('DESK349-SORT-')).sort(compareNames);
    await expect.soft(results.locator('small')).toHaveText(sortItems.map(entry=>entry.code));
    await pickerSearch.fill(data.target.item.code);
    await expect.soft(results.locator('strong')).toHaveText(data.target.item.name,{timeout:1500});
    await pickerSearch.press('Enter');
    await expect.soft(view.article).toHaveAttribute('data-choice-value',data.target.item.id,{timeout:1500});
    await page.keyboard.press('Escape');
    const boundaryOption=view.location.locator('option[value="'+data.target.location.id+'"]');
    await expect.soft(boundaryOption).toHaveCount(1,{timeout:1500});
    if(await boundaryOption.count()) {
      await view.location.selectOption(data.target.location.id);
      await expect(view.location).toHaveValue(data.target.location.id);
    }

    await page.reload();
    await view.openReceive();
    await expect(view.location.locator('option[value="'+data.locations[0].id+'"]')).toHaveText(names.locations);
    await expect(view.filter.locator('option[value="'+data.locations[0].id+'"]')).toHaveText(names.locations);
    await view.article.press('Enter');
    await pickerSearch.fill(data.items[0].code);
    await expect(results.locator('strong')).toHaveText(names.items);
  } finally { await data.cleanup(); }
});

for(const resource of resources) {
  test(`Ladefehler für ${resource} erhält den Bestand und erlaubt erneutes Laden`,async({page})=>{
    const data=await seedInventory();
    try {
      await signIn(page);
      const view=warehouse(page);
      await view.open();
      await view.search.fill(data.target.item.code);
      const cells=stockCells(view.stock);
      await expect(cells).toHaveText([data.target.item.name,data.target.location.name,'5','0','5']);
      await view.openReceive();
      await view.article.press('Enter');
      const pickerSearch=page.getByRole('dialog').getByRole('searchbox',{name:'Einträge suchen'});
      await pickerSearch.fill(data.target.item.code);
      await pickerSearch.press('Enter');
      await view.location.selectOption(data.target.location.id);

      const calls:(string|null)[]=[];
      let failed=false;
      await page.route(isInventoryPage(resource),route=>{
        calls.push(new URL(route.request().url()).searchParams.get('cursor'));
        if(calls.length===2 && !failed) {
          failed=true;
          return route.fulfill({status:503,json:{error:'Musterfehler auf der Folgeseite'}});
        }
        return route.continue();
      });
      await view.receive.getByRole('button',{name:'Wareneingang buchen',exact:true}).press('Enter');
      const refresh=page.getByRole('button',{name:'Ansicht aktualisieren',exact:true});
      await expect(refresh).toBeVisible();
      await expect(cells).toHaveText([data.target.item.name,data.target.location.name,'5','0','5']);
      await expect(view.stock.getByRole('button',{name:'Sichtbaren Bestand als CSV herunterladen',exact:true})).toBeDisabled();
      await refresh.press('Enter');
      await expect(refresh).toBeHidden();
      await expect(cells).toHaveText([data.target.item.name,data.target.location.name,'6','0','6']);
      expect.soft(calls).toEqual(['start',data.before[resource][199].id,'start',data.before[resource][199].id]);

      let initialReadFails=true;
      await page.route(isInventoryPage(resource),route=>initialReadFails
        ? route.fulfill({status:503,json:{error:'Musterfehler beim Erstabruf'}})
        : route.fallback());
      await page.reload();
      await expect(page.getByRole('alert')).toHaveText('Desk-Daten konnten nicht geladen werden.');
      await expect(view.stock).toBeHidden();
      await expect(page.getByRole('button',{name:'Anmelden',exact:true})).toHaveCount(0);
      initialReadFails=false;
      await page.getByRole('button',{name:'Erneut laden',exact:true}).press('Enter');
      await view.search.fill(data.target.item.code);
      await expect(cells).toHaveText([data.target.item.name,data.target.location.name,'6','0','6']);
    } finally { await data.cleanup(); }
  });
}

test.describe('Projektlager auf einem Touch-Bildschirm',()=>{
  test.use({hasTouch:true,isMobile:true,viewport:{width:390,height:844},deviceScaleFactor:2});

  test('Leere und exakt volle Stammdatenlisten schließen den Abruf ab',async({page})=>{
    let full:Resource='items';
    const requests:Record<Resource,(string|null)[]>={items:[],locations:[]};
    await page.route(url=>resources.some(resource=>isInventoryPage(resource)(url)),route=>{
      const url=new URL(route.request().url());
      const resource=url.pathname.endsWith('/items')?'items':'locations';
      const cursor=url.searchParams.get('cursor');
      requests[resource].push(cursor);
      const first=cursor==='start' || url.searchParams.get('offset')==='0';
      const rows=resource===full && first ? Array.from({length:pageSize},(_,index)=>({
        id:fixtureId(resource,index+1),name:'Muster '+(index+1),code:'DESK349-MUSTER-'+(index+1),kind:'consumable',
      })) : [];
      return route.fulfill({json:rows});
    });
    await signIn(page);
    await warehouse(page).open();
    await expect(page.getByRole('heading',{name:'Projektlager',exact:true}).locator('..')
      .getByRole('button',{name:'Neuer Lagerort',exact:true})).toBeVisible();
    expect.soft(requests).toEqual({items:['start',fixtureId('items',pageSize)],locations:['start']});

    full='locations';
    requests.items.length=0;
    requests.locations.length=0;
    await page.reload();
    const add=page.getByRole('heading',{name:'Projektlager',exact:true}).locator('..')
      .getByRole('button',{name:'Neuer Artikel',exact:true});
    await add.tap();
    await expect(page.getByRole('textbox',{name:'Artikelname',exact:true})).toBeVisible();
    await expect(warehouse(page).filter.locator('option')).toHaveCount(pageSize+1);
    expect.soft(requests).toEqual({items:['start'],locations:['start',fixtureId('locations',pageSize)]});
  });
});
