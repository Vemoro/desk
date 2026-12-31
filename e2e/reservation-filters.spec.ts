import { test, expect, type Page } from '@playwright/test';
import { holdRoute, project, settleResponse, signIn } from './session';

async function planning(page:Page, holdStatus=false, sameArticle=false) {
  const window={starts_at:'2028-04-15T08:00:00Z',ends_at:'2028-04-15T09:00:00Z',quantity:1,
    period_revision:'a9ed7df0-3180-43af-99c0-83b692aa983b'};
  const reservations=[
    {...window,id:'r1',project_id:'montage',user_id:'mira',status:'tentative'},
    {...window,id:'r2',project_id:'montage',item_id:'kit',location_id:'north',status:'tentative'},
    {...window,id:'r3',project_id:'event',user_id:'other',status:'tentative'},
    {...window,id:'r4',project_id:'montage',user_id:'other',status:'firm'},
  ];
  if(sameArticle) reservations.push({...window,id:'r5',project_id:'montage',item_id:'kit',location_id:'south',status:'tentative'});
  const mocks={
    projects:[
      {id:'montage',name:'Musterinstallation',stage:'confirmed'},
      {id:'event',name:'Musterveranstaltung',stage:'planning'},
    ],
    reservations,
    items:[{id:'kit',name:'Montagekoffer'}],
    locations:[{id:'north',name:'Lager Nord'},{id:'south',name:'Lager Süd'}],
  };
  for(const [resource,json] of Object.entries(mocks)){
    await page.route('**/api/v1/'+resource+'?*',route=>route.fulfill({json}));
  }
  await page.route('**/api/v1/users',route=>route.fulfill({json:[
    {id:'mira',name:'Mira Muster'},
    {id:'other',name:'Noah Beispiel'},
  ]}));
  const firm=holdRoute(), released=holdRoute();
  await page.route('**/api/v1/reservations/r1',route=>{
    if(holdStatus) return (route.request().postDataJSON().status==='firm' ? firm : released).resolve(route);
    reservations[0].status=route.request().postDataJSON().status;
    return route.fulfill({json:reservations[0]});
  });

  await signIn(page);
  await project(page,'Musterinstallation');
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  const panel=page.locator('section').filter({has:page.getByRole('heading',{name:'Ressourcenplanung',exact:true})});
  return {panel,firm,released,reservation:reservations[0]};
}

test('Ressourcenfilter kombinieren, nach Freigabe behalten und zurücksetzen',async({page})=>{
  const {panel}=await planning(page);
  const table=panel.getByRole('table');
  const type=panel.getByLabel('Ressourcentyp');
  const status=panel.getByLabel('Status filtern');
  await expect(panel.getByText('3 Reservierungen',{exact:true})).toBeVisible();
  await type.selectOption('user');
  await status.selectOption('tentative');
  await expect(panel.getByText('1 Reservierung',{exact:true})).toBeVisible();
  await expect(table.getByText('Mira Muster',{exact:true})).toBeVisible();
  await expect(table.getByText('Montagekoffer',{exact:true})).toBeHidden();
  await expect(table.getByText('Noah Beispiel',{exact:true})).toBeHidden();

  await panel.getByRole('button',{name:'Freigeben',exact:true}).press('Enter');
  await page.getByRole('dialog',{name:'Reservierung freigeben'}).getByRole('button',{name:'Reservierung freigeben'}).click();
  await expect(panel.getByText('Keine Reservierungen für diese Filter.')).toBeVisible();
  await expect(type).toHaveValue('user');
  await expect(status).toHaveValue('tentative');
  await expect(type).toBeFocused();
  await panel.getByRole('button',{name:'Filter zurücksetzen',exact:true}).press('Enter');
  await expect(type).toHaveValue('');
  await expect(status).toHaveValue('');
  await expect(type).toBeFocused();
  await expect(panel.getByRole('row').filter({hasText:'Mira Muster'}).getByText('Freigegeben',{exact:true})).toBeVisible();

  await type.selectOption('item');
  await status.selectOption('tentative');
  await page.evaluate(()=>{location.hash='projects/event/planning';});
  await expect(page.getByRole('heading',{name:'Musterveranstaltung',exact:true})).toBeVisible();
  await expect(type).toHaveValue('');
  await expect(status).toHaveValue('');
  await expect(panel.getByText('1 Reservierung',{exact:true})).toBeVisible();
  await expect(table.getByText('Noah Beispiel',{exact:true})).toBeVisible();
  await expect(table.getByText('Montagekoffer',{exact:true})).toBeHidden();
});

test('Fest reservieren erhält Auswahl und Tastaturfokus bei gefilterter Tabelle',async({page})=>{
  const {panel}=await planning(page);
  const type=panel.getByLabel('Ressourcentyp');
  const status=panel.getByLabel('Status filtern');
  await type.selectOption('user');
  await status.selectOption('tentative');
  await panel.getByRole('button',{name:'Fest reservieren',exact:true}).press('Enter');
  await expect(panel.getByText('Keine Reservierungen für diese Filter.')).toBeVisible();
  await expect(type).toHaveValue('user');
  await expect(status).toHaveValue('tentative');
  await expect(type).toBeFocused();
  await status.selectOption('firm');
  await expect(panel.getByText('2 Reservierungen',{exact:true})).toBeVisible();
  await expect(panel.getByRole('row').filter({hasText:'Mira Muster'}).getByText('Fest reserviert',{exact:true})).toBeVisible();
});

test('Überlappende Festlegung verlangt eine neue Freigabe und erhält den Fokus',async({page})=>{
  const {panel,firm,released,reservation}=await planning(page,true);
  const type=panel.getByLabel('Ressourcentyp');
  const row=panel.getByRole('row').filter({hasText:'Mira Muster'});
  await type.selectOption('user');
  const firmButton=row.getByRole('button',{name:'Fest reservieren',exact:true});
  const releaseButton=row.getByRole('button',{name:'Freigeben',exact:true});
  await firmButton.press('Enter');
  const first=await firm.request;
  await page.keyboard.press('Shift+Tab');
  await expect(releaseButton).toBeFocused();
  await page.keyboard.press('Enter');
  const modal=page.getByRole('dialog',{name:'Reservierung freigeben'});
  await modal.getByRole('button',{name:'Reservierung freigeben'}).click();
  const second=await released.request;
  expect(second.request().postDataJSON()).toEqual({status:'released',expected:{
    status:'tentative',period_revision:reservation.period_revision,
  }});

  reservation.status='firm';
  await settleResponse(page,first,reservation);
  await expect(row.getByText('Fest reserviert',{exact:true})).toBeVisible();
  await expect(modal).toBeVisible();

  await settleResponse(page,second,{
    error:'Der Zeitraum oder Status wurde inzwischen geändert. Prüfe die Reservierung erneut.',
    code:'reservation_status_conflict',
  },409);
  await expect(modal.getByRole('alert')).toContainText('inzwischen geändert');
  await expect(modal.getByRole('button',{name:'Reservierung freigeben'})).toBeDisabled();
  await modal.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
  await expect(releaseButton).toBeFocused();
  await page.route('**/api/v1/reservations/r1',async route=>{
    expect(route.request().postDataJSON()).toEqual({status:'released',expected:{
      status:'firm',period_revision:reservation.period_revision,
    }});
    reservation.status='released';
    await route.fulfill({json:reservation});
  },{times:1});
  await releaseButton.press('Enter');
  await expect(modal).toHaveAccessibleDescription(/Angezeigter Status: Fest reserviert/);
  await modal.getByRole('button',{name:'Reservierung freigeben'}).press('Enter');
  await expect(row.getByText('Freigegeben',{exact:true})).toBeVisible();
  await expect(releaseButton).toBeHidden();
  await expect(type).toBeFocused({timeout:2000});
});

test('Freigabe bleibt nach fehlgeschlagenem Abruf gesperrt und erhält den Filterfokus',async({page})=>{
  const {panel,reservation}=await planning(page);
  const type=panel.getByLabel('Ressourcentyp');
  await type.selectOption('user');
  await panel.getByLabel('Status filtern').selectOption('tentative');
  const person=panel.getByRole('row').filter({hasText:'Mira Muster'});
  const release=person.getByRole('button',{name:'Freigeben',exact:true});
  const dialog=page.getByRole('dialog',{name:'Reservierung freigeben'});
  await release.press('Enter');
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503,json:{error:'Prüfausfall'}}),{times:1});
  await page.route('**/api/v1/reservations/r1',route=>route.fulfill({status:409,json:{
    error:'Der Status wurde inzwischen geändert.',
    code:'reservation_status_conflict',
  }}),{times:1});
  await dialog.getByRole('button',{name:'Reservierung freigeben',exact:true}).press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText('Der Status wurde inzwischen geändert.');
  await dialog.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
  await expect(type).toBeFocused();
  await expect(release).toBeDisabled();
  await type.selectOption('item');
  await expect(release).toHaveCount(0);
  await type.selectOption('user');
  await expect(release).toBeDisabled();
  await page.getByRole('link',{name:'Überblick',exact:true}).press('Enter');
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).press('Enter');
  await type.selectOption('user');
  await panel.getByLabel('Status filtern').selectOption('tentative');
  await expect(release).toBeDisabled();
  reservation.status='firm';
  await panel.getByRole('button',{name:'Reservierungen aktualisieren',exact:true}).press('Enter');
  await expect(panel.getByText('Keine Reservierungen für diese Filter.')).toBeVisible();
  await expect(type).toBeFocused();
});

test('Eine veraltete Einzelbuchung führt den Tastaturfokus zum Konflikthinweis',async({page})=>{
  const {panel}=await planning(page);
  const type=panel.getByLabel('Ressourcentyp');
  await type.selectOption('user');
  await panel.getByLabel('Status filtern').selectOption('tentative');
  const book=panel.getByRole('button',{name:'Fest reservieren',exact:true});
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503,json:{error:'Prüfausfall'}}),{times:1});
  await page.route('**/api/v1/reservations/r1',route=>route.fulfill({status:409,json:{
    error:'Der Zeitraum wurde inzwischen geändert.',
    code:'reservation_status_conflict',
  }}),{times:1});
  await book.press('Enter');
  const notice=panel.getByRole('alert');
  await expect(notice).toHaveText('Der Zeitraum wurde inzwischen geändert.');
  await expect(notice).toBeFocused();
  await expect(book).toBeDisabled();
  await page.keyboard.press('Tab');
  await expect(panel.getByRole('button',{name:'Reservierungen aktualisieren',exact:true})).toBeFocused();
});

test('Eine verspätete Ablehnung gibt einen neueren veralteten Reservierungsstand nicht frei',async({page})=>{
  const {panel,reservation}=await planning(page);
  await panel.getByLabel('Ressourcentyp').selectOption('user');
  await panel.getByLabel('Status filtern').selectOption('tentative');
  const book=panel.getByRole('button',{name:'Fest reservieren',exact:true});
  const release=panel.getByRole('button',{name:'Freigeben',exact:true});
  const held=holdRoute();
  const rejected={error:'Der Zeitraum wurde inzwischen geändert.',code:'reservation_status_conflict'};
  const before=reservation.period_revision;
  const after='825e1694-2aaa-4461-a822-808c120a593d';
  const revisions:string[]=[];
  await page.route('**/api/v1/reservations/r1',route=>{
    revisions.push(route.request().postDataJSON().expected.period_revision);
    if(revisions.length===1) return held.resolve(route);
    return route.fulfill({status:409,json:rejected});
  });
  await book.press('Enter');
  const old=await held.request;
  await release.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Reservierung freigeben'});
  reservation.period_revision=after;
  await dialog.getByRole('button',{name:'Reservierung freigeben',exact:true}).press('Enter');
  await expect(dialog.getByRole('alert')).toHaveText(rejected.error);
  await dialog.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
  await expect(book).toBeEnabled();

  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503,json:{error:'Prüfausfall'}}),{times:2});
  await book.press('Enter');
  const refresh=panel.getByRole('button',{name:'Reservierungen aktualisieren',exact:true});
  await expect(refresh).toBeEnabled();
  await expect(book).toBeDisabled();
  const lateReload=page.waitForResponse(response=>new URL(response.url()).pathname==='/api/v1/reservations' && response.status()===503);
  await settleResponse(page,old,rejected,409);
  await lateReload;
  await expect(refresh).toBeEnabled();
  await expect(book).toBeDisabled();
  await expect(release).toBeDisabled();
  expect(revisions).toEqual([before,before,after]);
});

test('Ein parallel abgelehnter Stand sperrt auch einen bereits geöffneten Freigabedialog',async({page})=>{
  const {panel}=await planning(page);
  await panel.getByLabel('Ressourcentyp').selectOption('user');
  await panel.getByLabel('Status filtern').selectOption('tentative');
  const book=panel.getByRole('button',{name:'Fest reservieren',exact:true});
  const release=panel.getByRole('button',{name:'Freigeben',exact:true});
  const held=holdRoute();
  let requests=0;
  await page.route('**/api/v1/reservations/r1',route=>{
    if(++requests===1) return held.resolve(route);
    return route.fulfill({status:409,json:{error:'Unerwartete Freigabe'}});
  });
  await book.press('Enter');
  const pending=await held.request;
  await release.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Reservierung freigeben'});
  const confirm=dialog.getByRole('button',{name:'Reservierung freigeben',exact:true});
  await expect(confirm).toBeEnabled();
  await page.keyboard.press('Tab');
  await expect(confirm).toBeFocused();
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({status:503,json:{error:'Prüfausfall'}}),{times:1});
  await settleResponse(page,pending,{
    error:'Der Zeitraum wurde inzwischen geändert.',
    code:'reservation_status_conflict',
  },409);
  await expect(dialog.getByRole('alert')).toContainText('inzwischen geändert');
  await expect(confirm).toBeDisabled();
  await expect(dialog.getByRole('button',{name:'Schließen',exact:true})).toBeFocused();
  await confirm.evaluate(button=>button.click());
  expect(requests).toBe(1);
  await dialog.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
  await expect(panel.getByRole('button',{name:'Reservierungen aktualisieren',exact:true})).toBeEnabled();
});

test('Reservierungsfreigabe bestätigt einmal und gibt den Fokus bei Abbruch oder Fehler zurück',async({page})=>{
  const {panel,reservation}=await planning(page);
  const type=panel.getByLabel('Ressourcentyp');
  const status=panel.getByLabel('Status filtern');
  await type.selectOption('user');
  await status.selectOption('tentative');
  const first=holdRoute(),second=holdRoute();
  let requests=0;
  await page.route('**/api/v1/reservations/r1',route=>(requests++===0?first:second).resolve(route));
  const release=panel.getByRole('button',{name:'Freigeben',exact:true});
  const modal=page.getByRole('dialog',{name:'Reservierung freigeben'});
  const confirm=modal.getByRole('button',{name:'Reservierung freigeben',exact:true});

  await release.press('Enter');
  await expect(modal.getByRole('button',{name:'Abbrechen',exact:true})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(release).toBeFocused();
  expect(requests).toBe(0);

  await release.press('Enter');
  await confirm.evaluate(button=>{button.click();button.click();});
  const rejected=await first.request;
  expect(requests).toBe(1);
  await settleResponse(page,rejected,{error:'Kurzzeitig nicht erreichbar.'},503);
  await expect(modal.getByRole('alert')).toHaveText('Kurzzeitig nicht erreichbar.');
  await modal.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(release).toBeFocused();

  await release.press('Enter');
  await confirm.click();
  const saved=await second.request;
  expect(requests).toBe(2);
  reservation.status='released';
  await settleResponse(page,saved,reservation);
  await expect(panel.getByText('Keine Reservierungen für diese Filter.')).toBeVisible();
  await expect(type).toBeFocused();
});

test('Freigabe unterscheidet denselben Artikel an zwei Lagerorten',async({page})=>{
  const {panel}=await planning(page,false,true);
  const row=(location:string)=>panel.getByRole('row').filter({hasText:location}).getByRole('button',{name:'Freigeben',exact:true});
  await expect(row('Lager Nord')).toHaveAccessibleDescription(/Montagekoffer · Lager Nord/);
  const release=row('Lager Süd');
  await expect(release).toHaveAccessibleDescription(/Montagekoffer · Lager Süd/);
  await release.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Reservierung freigeben'});
  await expect(dialog).toHaveAccessibleDescription(/Montagekoffer · Lager Süd/);
  await page.keyboard.press('Escape');
  await expect(release).toBeFocused();
});
