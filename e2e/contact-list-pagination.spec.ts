import { expect,test,type APIRequestContext,type Page } from '@playwright/test';
import pg from 'pg';
import { chooseObject,signIn } from './session';

const contactsPath='/api/v1/contacts';
const pageSize=200;
type Contact={id:string;name:string;email:string};

async function seedContacts() {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const seed=crypto.randomUUID();
  const marker='000 Musterkontakt '+seed.slice(0,8)+' ';
  const labels=['001','002 Ähre','002 Ähre','002 apfel','002 Büro'];
  const contacts=Array.from({length:pageSize+1},(_,index)=>({
    id:seed.slice(0,24)+String(pageSize+1-index).padStart(12,'0'),
    name:marker+(labels[index] ?? String(index+1).padStart(3,'0')),
    email:`kontakt-${seed}-${index+1}@example.test`,
  }));
  const target=contacts.at(-1)!;
  const additionalName='Zusatzkontakt '+seed;
  const ids=contacts.map(contact=>contact.id);
  await client.connect();
  try {
    await client.query('insert into contacts (id,name,email) select id,name,email from jsonb_to_recordset($1::jsonb) as entry(id uuid,name text,email text)',
      [JSON.stringify(contacts)]);
  } catch(error) {
    await client.end();
    throw error;
  }
  return {
    contacts,target,marker,additionalName,ids,
    async createdIds() {
      const {rows}=await client.query<{id:string}>('select id from contacts where name=$1 and email=$2',[additionalName,target.email]);
      return rows.map(({id})=>id);
    },
    async cleanup() {
      try {
        await client.query("delete from contact_create_requests where request_data->>'name'=$1",[additionalName]);
        await client.query('delete from contacts where id=any($1::uuid[]) or (name=$2 and email=$3)',[ids,additionalName,target.email]);
      } finally { await client.end(); }
    },
  };
}

function contactList(url:URL) {
  return url.pathname===contactsPath && url.searchParams.has('limit');
}

function firstPage(url:URL) {
  return url.searchParams.get('cursor')==='start'
    || (!url.searchParams.has('cursor') && url.searchParams.get('offset')==='0');
}

function navigate(page:Page,name:'Kontakte'|'Projekte') {
  return page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name,exact:true}).click();
}

async function loginMember(request:APIRequestContext,origin:string) {
  const response=await request.post('/api/v1/login',{
    headers:{Origin:origin},
    data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD},
  });
  expect(response.status(),await response.text()).toBe(200);
}

test('Umbenennung zwischen Kontaktseiten lässt Suche, Projektauswahl und Dublettenwarnung vollständig',async({page,request,baseURL})=>{
  const data=await seedContacts();
  const origin=new URL(baseURL!).origin;
  try {
    await loginMember(request,origin);
    const pages:Contact[][]=[];
    await page.route(contactList,async route=>{
      const response=await route.fetch();
      expect(response.ok(),await response.text()).toBe(true);
      pages.push(await response.json() as Contact[]);
      if(firstPage(new URL(route.request().url()))) {
        const change=await request.patch(contactsPath+'/'+data.contacts[0].id,{
          headers:{Origin:origin},data:{name:data.marker+'999'},
        });
        expect(change.ok(),await change.text()).toBe(true);
      }
      await route.fulfill({response});
    });
    await signIn(page);
    await page.unroute(contactList);
    expect(pages[0]).toHaveLength(pageSize);
    const ids=new Set(data.ids);
    const received=pages.flat().map(({id})=>id).filter(id=>ids.has(id));
    expect(data.ids.filter(id=>!received.includes(id)),'Keine Kontakt-ID darf fehlen').toEqual([]);
    expect(received.filter((id,index)=>received.indexOf(id)!==index),'Keine Kontakt-ID darf doppelt vorkommen').toEqual([]);

    await navigate(page,'Kontakte');
    const list=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
    const search=list.getByRole('searchbox',{name:'Kontakte suchen',exact:true});
    await search.fill(data.marker+'002');
    const duplicateNames=list.getByRole('row').getByRole('button',{name:data.marker+'002 Ähre',exact:true});
    await expect(duplicateNames).toHaveCount(2);
    const emails=list.locator('tbody tr td:nth-child(2)');
    await expect(emails).toHaveText([3,2,4,5].map(number=>data.contacts[number-1].email));
    await search.fill(data.target.email);
    await list.getByRole('button',{name:data.target.name,exact:true}).click();
    await expect(page).toHaveURL(new RegExp('#contacts/'+data.target.id+'$'));

    await navigate(page,'Projekte');
    await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
    const globalSearch=page.getByRole('dialog',{name:'Desk durchsuchen'}).getByRole('searchbox');
    await globalSearch.fill(data.target.email);
    await globalSearch.press('Enter');
    await expect(page).toHaveURL(new RegExp('#contacts/'+data.target.id+'$'));

    await navigate(page,'Projekte');
    await page.getByRole('button',{name:'Neues Projekt',exact:true}).click();
    const chooser=page.getByRole('combobox',{name:'Interessent',exact:true});
    await chooseObject(page,chooser,data.target.name);
    await expect(chooser).toHaveAttribute('data-choice-value',data.target.id);

    await navigate(page,'Kontakte');
    let posts=0;
    page.on('request',req=>{
      if(req.method()==='POST' && new URL(req.url()).pathname===contactsPath) posts++;
    });
    await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).click();
    const form=list.getByRole('group').filter({has:page.getByRole('button',{name:'Kontakt speichern',exact:true})}).first();
    await form.getByLabel('Name',{exact:true}).fill(data.additionalName);
    await form.getByLabel('E-Mail',{exact:true}).fill(data.target.email);
    await form.getByRole('button',{name:'Kontakt speichern',exact:true}).click();
    const warning=page.getByRole('region',{name:'Mögliche Dubletten',exact:true});
    await expect(warning.getByRole('button',{name:data.target.name+' · '+data.target.email,exact:true})).toBeVisible();
    expect(posts).toBe(0);
    expect(await data.createdIds()).toEqual([]);
    await warning.getByRole('button',{name:'Trotzdem anlegen',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Neuen Kontakt anlegen',exact:true});
    expect(posts).toBe(0);
    await dialog.getByRole('button',{name:'Kontakt anlegen',exact:true}).click();
    await expect(page.getByRole('region',{name:data.additionalName,exact:true})).toBeVisible();
    await expect(warning).toBeHidden();
    expect(posts).toBe(1);
    const createdIds=await data.createdIds();
    expect(createdIds).toHaveLength(1);
    await expect(page).toHaveURL(new RegExp('#contacts/'+createdIds[0]+'$'));
  } finally { await data.cleanup(); }
});

test('Fehler auf einer Kontaktfolgeseite zeigt keine Teilliste und lässt sich durch Neuladen beheben',async({page})=>{
  const data=await seedContacts();
  try {
    await signIn(page);
    await navigate(page,'Kontakte');
    await page.route(contactList,route=>firstPage(new URL(route.request().url()))
      ? route.continue()
      : route.fulfill({status:503,json:{error:'Musterfehler auf Kontaktfolgeseite'}}));
    await page.reload();
    await expect(page.getByRole('alert')).toHaveText('Desk-Daten konnten nicht geladen werden.');
    await expect(page.getByRole('region',{name:'Interessenten und Kontakte',exact:true})).toBeHidden();
    await page.unroute(contactList);

    await page.reload();
    await navigate(page,'Kontakte');
    const list=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
    await list.getByRole('searchbox',{name:'Kontakte suchen'}).fill(data.marker.trim());
    await expect(list.locator('tbody tr')).toHaveCount(pageSize+1);
  } finally { await data.cleanup(); }
});
