import { expect,test } from '@playwright/test';
import { project,signIn,ticketRevision } from './session';

test('Eine offene Zammad-Ticketanlage bleibt nach Neuladen per Tastatur verknüpfbar',async({page})=>{
  const name='Büroinstallation Westflügel';
  const createDialog=page.getByRole('dialog',{name:'Ticket anlegen'});
  const linkDialog=page.getByRole('dialog',{name:'Ticket verknüpfen'});
  const create=page.getByRole('button',{name:'Ticket anlegen',exact:true});
  const link=page.getByRole('button',{name:'Ticket verknüpfen',exact:true});
  const pending=page.getByText('Ticketanlage ungeklärt',{exact:true});
  let state:'idle'|'pending'='idle';
  let ticket:number|null=null;
  let attempts=0;
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:true,haben:false}}));
  await page.route(/\/api\/v1\/projects\?/,async route=>{
    const response=await route.fetch();
    const rows=await response.json() as {name:string}[];
    await route.fulfill({response,json:rows.map(row=>row.name===name
      ? {...row,zammad_ticket_id:ticket,zammad_ticket_revision:ticketRevision} : row)});
  });
  await page.route('**/zammad/ticket-creation',route=>route.fulfill({json:state==='pending'?{state,revision:ticketRevision}:{state}}));
  await page.route('**/zammad/tickets',route=>{
    attempts++;
    expect(route.request().postDataJSON()).toEqual({
      title:'Anfrage zur Büroinstallation',customer:'buero@kontor.example.test',note:'Montagezeitraum abstimmen.',
    });
    state='pending';
    return route.fulfill({status:502,json:{code:'zammad_ticket_create_pending',error:'Die Ticketanlage ist ungeklärt.'}});
  });
  await page.route('**/zammad/link',route=>{
    const {id,creation_revision}=route.request().postDataJSON();
    expect(creation_revision).toBe(ticketRevision);
    if(id!==3261) return route.fulfill({status:409,json:{error:'Das Ticket lässt sich der offenen Anlage nicht zuordnen.'}});
    ticket=id;
    state='idle';
    return route.fulfill({status:201,json:{id}});
  });
  await page.route('**/zammad',route=>route.fulfill({json:{
    ticket:{id:ticket,revision:ticketRevision,title:'Anfrage zur Büroinstallation',number:'3261',url:'https://zammad.example.test/#ticket/zoom/3261'},
    articles:[],outgoing:[],
  }}));
  await signIn(page);
  await project(page,name);
  await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
  await create.focus();
  await page.keyboard.press('Enter');
  await createDialog.getByLabel('Betreff').fill('Anfrage zur Büroinstallation');
  await createDialog.getByLabel('Kunden-E-Mail').fill('buero@kontor.example.test');
  await createDialog.getByLabel('Interne Notiz').fill('Montagezeitraum abstimmen.');
  await createDialog.getByRole('button',{name:'Ticket anlegen',exact:true}).press('Enter');
  await expect(createDialog).toBeHidden();
  await expect(pending).toBeVisible();
  await expect(link).toBeFocused();
  await expect(create).toHaveCount(0);

  await page.reload();
  await expect(pending).toBeVisible();
  await expect(create).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Verweis hinzufügen'})).toBeVisible();
  await link.focus();
  await page.keyboard.press('Enter');
  const id=linkDialog.getByLabel('Ticket-ID');
  await expect(id).toBeFocused();
  await id.fill('3262');
  await id.press('Enter');
  await expect(linkDialog.getByRole('alert')).toContainText('Das Ticket lässt sich der offenen Anlage nicht zuordnen.');
  await id.fill('3261');
  await id.press('Enter');
  await expect(page.getByRole('link',{name:'Ticket 3261 öffnen'})).toBeVisible();
  await expect(pending).toHaveCount(0);
  expect(attempts).toBe(1);
});

test('Abgewiesene Zammad-Anmeldung erhält die Eingaben bis zum neuen Anlageversuch',async({page})=>{
  const name='Büroinstallation Westflügel';
  const dialog=page.getByRole('dialog',{name:'Ticket anlegen'});
  const input={title:'Anfrage zur Büroinstallation',customer:'buero@kontor.example.test',note:'Montagezeitraum abstimmen.'};
  const submissions:unknown[]=[];
  let linked=false;
  let statusReads=0;
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:true,haben:false}}));
  await page.route(/\/api\/v1\/projects\?/,async route=>{
    const response=await route.fetch();
    const rows=await response.json() as {name:string}[];
    await route.fulfill({response,json:rows.map(row=>row.name===name
      ? {...row,zammad_ticket_id:linked?3261:null,zammad_ticket_revision:linked?ticketRevision:null}:row)});
  });
  await page.route('**/zammad/ticket-creation',route=>{
    statusReads++;
    if(submissions.length) return route.fulfill({status:503,json:{error:'Der Status ist nicht verfügbar.'}});
    return route.fulfill({json:{state:'idle'}});
  });
  await page.route('**/zammad/tickets',route=>{
    submissions.push(route.request().postDataJSON());
    if(submissions.length===1) return route.fulfill({status:502,json:{
      code:'zammad_ticket_create_login_unavailable',
      error:'Zammad-Anmeldung für die Ticketanlage abgelehnt. Prüfe den API-Token und den vorgeschalteten Zugang.',
    }});
    linked=true;
    return route.fulfill({status:201,json:{id:3261,revision:ticketRevision}});
  });
  await page.route('**/zammad',route=>route.fulfill({json:{
    ticket:{id:3261,revision:ticketRevision,title:input.title,number:'3261',url:'https://zammad.example.test/#ticket/zoom/3261'},
    articles:[],outgoing:[],
  }}));
  await signIn(page);
  await project(page,name);
  await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
  await page.getByRole('button',{name:'Ticket anlegen',exact:true}).press('Enter');
  const submit=dialog.getByRole('button',{name:'Ticket anlegen',exact:true});
  await dialog.getByLabel('Betreff').fill(input.title);
  await dialog.getByLabel('Kunden-E-Mail').fill(input.customer);
  await dialog.getByLabel('Interne Notiz').fill(input.note);
  const readsBeforeSubmit=statusReads;
  await submit.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Zammad-Anmeldung für die Ticketanlage abgelehnt.');
  await expect(dialog.getByLabel('Betreff')).toHaveValue(input.title);
  await expect(dialog.getByLabel('Kunden-E-Mail')).toHaveValue(input.customer);
  await expect(dialog.getByLabel('Interne Notiz')).toHaveValue(input.note);
  expect(submissions).toEqual([input]);
  expect(statusReads).toBe(readsBeforeSubmit);
  await submit.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('link',{name:'Ticket 3261 öffnen'})).toBeVisible();
  expect(submissions).toEqual([input,input]);
});
