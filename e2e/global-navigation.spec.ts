import { expect, test } from '@playwright/test';
import { signIn } from './session';

test('Globale Suche unterscheidet Treffer und gibt den Fokus an den Hauptinhalt',async({page})=>{
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
    {id:'muster-a',name:'Büroinstallation',stage:'planning',cost_center:'M-130'},
    {id:'muster-b',name:'Büroinstallation',stage:'planning',cost_center:'M-131'},
  ]}));
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:[
    ...Array.from({length:24},(_,index)=>({id:`muster-${index}`,name:`Musterkontakt ${index}`})),
    {id:'kontor-west',name:'Kontor West',email:'buero@kontor.example.test'},
  ]}));
  await signIn(page);
  const trigger=page.getByRole('button',{name:'Suchen in Desk',exact:true});
  const main=page.getByRole('main');
  await main.focus();
  await page.keyboard.press('Control+k');
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  const input=dialog.getByRole('searchbox');
  await expect(input).toBeFocused();
  await input.fill('Büroinstallation');
  await expect(dialog.getByRole('button',{name:/Büroinstallation/})).toHaveCount(2);
  await input.press('ArrowDown');
  await expect(dialog.getByRole('button',{name:/M-130/})).toBeFocused();
  await expect(dialog.getByRole('button',{name:/M-130/})).toHaveCSS('outline-color','rgb(33, 79, 147)');
  await page.keyboard.press('ArrowDown');
  const last=dialog.getByRole('button',{name:/M-131/});
  const close=dialog.getByRole('button',{name:'Suche schließen'});
  await expect(last).toBeFocused();
  await last.press('Tab');
  await expect(close).toBeFocused();
  await close.press('Shift+Tab');
  await expect(last).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#projects\/muster-b$/);
  await expect(main).toBeFocused();

  await trigger.click();
  await input.fill('Kontor West');
  await input.press('Enter');
  await expect(page).toHaveURL(/#contacts\//);
  await expect(main).toBeFocused();
  const detail=main.locator('#desk-contact-detail').getByRole('heading').first();
  await expect(detail).toBeInViewport();
  await page.evaluate(()=>window.scrollTo(0,0));
  await trigger.click();
  await input.fill('Kontor West');
  await input.press('Enter');
  await expect(main).toBeFocused();
  await expect(detail).toBeInViewport();
  await trigger.click();
  await input.fill('Kein Mustertreffer');
  await expect(dialog.getByText('Keine passenden Treffer.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(dialog).toBeHidden();
});

test('Kompakte Leiste bleibt nach Neuladen erhalten und weicht dem Handymenü',async({page})=>{
  await page.setViewportSize({width:701,height:600});
  await signIn(page);
  const compact=page.getByRole('button',{name:'Seitenleiste einklappen'});
  const expand=page.getByRole('button',{name:'Seitenleiste ausklappen'});
  const project=page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte'});
  await compact.click();
  await expect(expand).toBeFocused();
  await project.click();
  await expect(project).toHaveAttribute('aria-current','page');
  await page.reload();
  await expect(expand).toBeVisible();
  await expand.focus();
  await page.setViewportSize({width:700,height:600});
  const mobile=page.getByRole('button',{name:'Menü',exact:true});
  await expect(expand).toBeHidden();
  await expect(mobile).toBeFocused();
  await mobile.click();
  const search=page.getByRole('button',{name:'Suchen in Desk',exact:true});
  await search.click();
  await page.keyboard.press('Escape');
  await expect(mobile).toHaveAttribute('aria-expanded','true');
  await expect(search).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(mobile).toHaveAttribute('aria-expanded','false');
  await expect(mobile).toBeFocused();
  await page.setViewportSize({width:701,height:600});
  await expect(expand).toBeVisible();
  await expect(project).toBeFocused();
});

test('Die Suche zeigt einer Mitarbeitenden-Sitzung nur erlaubte Ziele',async({page})=>{
  const password=process.env.DESK_DEMO_PASSWORD;
  if(!password) throw new Error('DESK_DEMO_PASSWORD fehlt.');
  await page.goto('/');
  await page.getByLabel('E-Mail').fill('noah@example.test');
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  await expect(dialog.getByRole('button',{name:/Mein Konto/})).toBeVisible();
  await expect(dialog.getByRole('button',{name:/Einstellungen/})).toHaveCount(0);
});

test('Ein erkannter Sitzungsablauf entfernt Suche und Treffer',async({page})=>{
  await signIn(page);
  await page.route('**/api/v1/planning/reservations?*',route=>route.fulfill({status:401,json:{error:'Nicht angemeldet.'}}));
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  await dialog.getByRole('button',{name:/Wochenplanung/}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await expect(page.getByText('Bitte erneut anmelden, um die Wochenplanung zu öffnen.')).toBeVisible();
  await expect(dialog).toBeHidden();
});


test('Globale Suche findet abgerechnete Projekte anhand ihrer Rechnungsreferenz',async({page})=>{
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
    {id:'muster-rechnung',name:'Büroinstallation',stage:'complete',invoice_ref:'RE-2028-041',offer_ref:'ANG-041'},
    {id:'muster-angebot',name:'Büroinstallation',stage:'offered',offer_ref:'ANG-042'},
  ]}));
  await signIn(page);
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  const input=dialog.getByRole('searchbox');
  const results=dialog.getByRole('list',{name:'Suchtreffer'}).getByRole('button');
  const requests:string[]=[];
  page.on('request',request=>{
    if(new URL(request.url()).pathname.startsWith('/api/v1/')) requests.push(request.url());
  });
  await input.fill('ang-042');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/Büroinstallation.*ANG-042/);
  await input.fill('  re-2028-04  ');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/Büroinstallation.*RE-2028-041/);
  expect(requests).toEqual([]);
  await input.press('Enter');
  await expect(page).toHaveURL(/#projects\/muster-rechnung$/);
  await expect(page.getByRole('main')).toBeFocused();
});

test.describe('Globale Kontaktsuche am Smartphone',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});

  test('Formatierte Telefonnummern führen zum richtigen gleichnamigen Kontakt',async({page})=>{
    await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:[
      {id:'muster-stadt',name:'Muster Auftragsservice',email:'stadt@example.test',phone:'+49 (421) 555-0182'},
      {id:'muster-land',name:'Muster Auftragsservice',email:'land@example.test',phone:'+49 (421) 555-0193'},
    ]}));
    await signIn(page);
    await page.getByRole('button',{name:'Menü',exact:true}).tap();
    await page.getByRole('button',{name:'Suchen in Desk',exact:true}).tap();
    const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
    const input=dialog.getByRole('searchbox');
    const contacts=dialog.getByRole('button',{name:/Muster Auftragsservice/});
    await input.fill('Muster Auftragsservice');
    await expect(contacts).toHaveCount(2);
    await input.fill('land@example.test');
    await expect(contacts).toHaveCount(1);
    await expect(contacts.first()).toHaveAccessibleName(/land@example\.test/);
    await input.fill('()');
    await expect(contacts).toHaveCount(0);
    for(const query of ['494215550182','+49 (421) 555 0182']) {
      await input.fill(query);
      await expect(contacts).toHaveCount(1);
      await expect(contacts.first()).toHaveAccessibleName(/stadt@example\.test/);
    }
    await contacts.first().tap();
    await expect(page).toHaveURL(/#contacts\/muster-stadt$/);
    await expect(page.getByRole('main')).toBeFocused();
  });
});


test('Ein Zammad-Ticketlink findet Projekte nur mit exakt bestätigter Adresse und ID',async({page})=>{
  const address='https://support.example.test';
  const link=address+'/#ticket/zoom/42';
  const baseProject={name:'Büroinstallation Westflügel',stage:'complete',zammad_ticket_id:42};
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
    {id:'muster-text',name:'Projekt mit Ticketlink im Freitext',stage:'planning',offer_ref:link},
    {...baseProject,id:'muster-buero',zammad_ticket_origin:address},
    {...baseProject,id:'andere-instanz',zammad_ticket_origin:'https://andere.example.test'},
    {...baseProject,id:'unbestaetigt',name:'Ohne bestätigte Adresse',zammad_ticket_origin:null},
    {...baseProject,id:'andere-id',name:'Andere Ticket-ID',zammad_ticket_id:420,zammad_ticket_origin:address},
    {...baseProject,id:'lokale-instanz',name:'Lokales Testprojekt',zammad_ticket_origin:'http://localhost:3080'},
  ]}));
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:false,haben:false}}));
  await signIn(page);
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  const input=dialog.getByRole('searchbox');
  const results=dialog.getByRole('list',{name:'Suchtreffer'}).getByRole('button');
  const requests:string[]=[];
  page.on('request',request=>requests.push(request.url()));

  for(const query of [
    'https://fremd.example.test/#ticket/zoom/42',
    'https://support.example.test/#ticket/zoom/42/7',
    'https://support.example.test/weitere-app/#ticket/zoom/42',
    'https://benutzer@support.example.test/#ticket/zoom/42',
    'https://support.example.test/?filter=test#ticket/zoom/42',
  ]) {
    await input.fill(query);
    await expect(dialog.getByText('Keine passenden Treffer.')).toBeVisible();
  }
  await input.fill('https://support.example.test/#ticket/zoom/4');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/Projekt mit Ticketlink im Freitext/);
  await expect(dialog.getByRole('button',{name:/Kommunikation/})).toHaveCount(0);

  await input.fill('https://andere.example.test/#ticket/zoom/42');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/Büroinstallation Westflügel.*Kommunikation/);
  await input.press('Enter');
  await expect(page).toHaveURL(/#projects\/andere-instanz\/communication$/);
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  requests.length=0;
  await input.fill('http://localhost:3080/#ticket/zoom/42');
  await expect(results).toHaveCount(1);
  await expect(results.first()).toHaveAccessibleName(/Lokales Testprojekt.*Kommunikation/);
  await input.fill('  '+link+'  ');
  await expect(results).toHaveCount(2);
  await expect(results.first()).toHaveAccessibleName(/Büroinstallation Westflügel.*Kommunikation/);
  expect(requests).toEqual([]);

  await input.press('Enter');
  await expect(page).toHaveURL(/#projects\/muster-buero\/communication$/);
  await expect(page.getByRole('link',{name:'Kommunikation',exact:true})).toHaveAttribute('aria-current','page');
  await expect(page.getByRole('main')).toBeFocused();
});

test.describe('Ticketlinks in der Smartphone-Suche',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});

  test('Ticketlink öffnet Kommunikation über den mobilen Sucheinstieg',async({page})=>{
    await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
      {id:'muster-veranstaltung',name:'Veranstaltungsbetreuung im Kulturhaus',stage:'running',zammad_ticket_id:9,
        zammad_ticket_origin:'https://andere.example.test'},
    ]}));
    const problem='Dieses Ticket gehört zu einer anderen Zammad-Adresse.';
    await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:true,haben:false}}));
    await page.route('**/api/v1/projects/muster-veranstaltung/zammad',route=>route.fulfill({json:{articles:[],outgoing:[],problem}}));
    await signIn(page);
    await page.getByRole('button',{name:'Menü',exact:true}).tap();
    await page.getByRole('button',{name:'Suchen in Desk',exact:true}).tap();
    const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
    await dialog.getByRole('searchbox').fill('https://andere.example.test/#ticket/zoom/9');
    await dialog.getByRole('button',{name:/Veranstaltungsbetreuung im Kulturhaus.*Kommunikation/}).tap();
    await expect(page).toHaveURL(/#projects\/muster-veranstaltung\/communication$/);
    await expect(page.getByRole('link',{name:'Kommunikation',exact:true})).toHaveAttribute('aria-current','page');
    await expect(page.getByRole('main')).toBeFocused();
    await expect(page.getByText(problem,{exact:true})).toBeVisible();
  });
});
