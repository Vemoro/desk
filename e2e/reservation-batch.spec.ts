import { expect,test,type Page } from '@playwright/test';
import { holdRoute,projectByName,settleResponse,signIn } from './session';

const office='Büroinstallation Westflügel';
const eventProject='Veranstaltungsbetreuung im Kulturhaus';
const batchRoute='**/api/v1/projects/*/reservations/confirm';
const previewRoute='**/api/v1/projects/*/reservations/preview';
const bookButton=(page:Page)=>page.getByRole('button',{name:'Auswahl fest reservieren',exact:true});
const batchDialog=(page:Page)=>page.getByRole('dialog',{name:'Vormerkungen fest reservieren'});
const selectCase=(page:Page)=>page.getByRole('checkbox',{name:/Montagekoffer.*auswählen/});
const selectPerson=(page:Page)=>page.getByRole('checkbox',{name:/Mira Muster.*auswählen/});
const confirmBooking=(page:Page)=>batchDialog(page).getByRole('button',{name:'Festbuchung bestätigen',exact:true});
const bookable=(page:Page)=>batchDialog(page).getByText('Die Auswahl wäre nach aktuellem Stand buchbar.',{exact:true});

async function prepare(page:Page,day:string,projectName=office) {
  await signIn(page);
  const project=await projectByName(page,projectName);
  const headers={Origin:new URL(page.url()).origin};
  const get=async(path:string)=>(await page.request.get('/api/v1/'+path)).json();
  const [person,items,locations]=await Promise.all([get('me'),get('items'),get('locations')]);
  const stock=items.find((row:{code:string})=>row.code==='GER-02');
  const location=locations.find((row:{name:string})=>row.name==='Werkstatt');
  async function book(input:object) {
    const response=await page.request.post('/api/v1/reservations',{headers,data:{
      project_id:project.id,starts_at:`${day}T08:30:00+02:00`,ends_at:`${day}T09:30:00+02:00`,quantity:1,...input,
    }});
    expect(response.status(),await response.text()).toBe(201);
    return await response.json() as {id:string};
  }
  const equipment=await book({item_id:stock.id,location_id:location.id});
  const staff=await book({user_id:person.id});
  await page.goto('/?sammelbuchung=1#projects/'+project.id+'/planning');
  await page.getByLabel('Am Datum').fill(day);
  await expect(page.getByRole('status').filter({hasText:'2 Reservierungen'})).toBeVisible();
  return {project,headers,equipment,staff,get,book};
}

for(const mobile of [false,true]) {
  test.describe(mobile?'Smartphone':'Desktop',()=>{
    if(mobile) test.use({hasTouch:true,viewport:{width:375,height:812}});
    test('Vormerkungen explizit auswählen, prüfen und gemeinsam buchen',async({page})=>{
      const {get,equipment,staff}=await prepare(page,mobile?'2028-07-18':'2028-07-22');
      const status=page.getByLabel('Status filtern');
      await status.selectOption('tentative');
      const count=page.getByRole('status').filter({hasText:/ausgewählt/});
      const writes:string[]=[];
      page.on('request',request=>{if(request.url().endsWith('/reservations/confirm')) writes.push(request.method());});
      await selectCase(page).check();
      await selectPerson(page).check();
      await expect(count).toHaveText('2 ausgewählt');
      const type=page.getByLabel('Ressourcentyp');
      await type.selectOption('item');
      await expect(count).toHaveText('1 ausgewählt');
      await type.selectOption('');
      await expect(selectPerson(page)).not.toBeChecked();
      if(mobile) await selectPerson(page).tap();
      else await selectPerson(page).press('Space');
      await expect(count).toHaveText('2 ausgewählt');

      await bookButton(page).press('Enter');
      await expect(batchDialog(page)).toBeVisible();
      await expect(batchDialog(page).getByText('Montagekoffer',{exact:true})).toBeVisible();
      await expect(batchDialog(page).getByText('Mira Muster',{exact:true})).toBeVisible();
      await expect(batchDialog(page).getByText('Werkstatt · Menge 1',{exact:true})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(batchDialog(page)).toHaveCount(0);
      await expect(bookButton(page)).toBeFocused();
      expect(writes).toEqual([]);

      await bookButton(page).click();
      await expect(bookable(page)).toBeVisible();
      if(mobile) await confirmBooking(page).tap();
      else await confirmBooking(page).press('Enter');
      await expect(batchDialog(page)).toHaveCount(0);
      await expect(type).toBeFocused();
      const result=page.getByRole('region',{name:'Bestätigte Auswahl'});
      await expect(result.getByText('Montagekoffer',{exact:true})).toBeVisible();
      await expect(result.getByText('Mira Muster',{exact:true})).toBeVisible();
      await expect(result.getByRole('status')).toContainText('2 fest gebucht');
      expect(writes).toEqual(['POST']);
      const reservations=await get('reservations');
      for(const row of [equipment,staff]) {
        expect(reservations.find((entry:{id:string})=>entry.id===row.id).status).toBe('firm');
      }
    });
  });
}

test('Vorabprüfung lädt nach einer verschobenen Vormerkung die aktuelle Auswahl',async({page})=>{
  const {headers,equipment,staff,get}=await prepare(page,'2028-07-19');
  const writes:string[]=[];
  const previews:{id:string;revision:string}[][]=[];
  page.on('request',request=>{
    if(request.url().endsWith('/reservations/confirm')) writes.push(request.method());
    if(request.url().endsWith('/reservations/preview')) previews.push(request.postDataJSON().reservations);
  });
  await selectCase(page).check();
  await selectPerson(page).check();
  const periodPath='/api/v1/reservations/'+equipment.id+'/period';
  const revision=(await get('reservations/'+equipment.id+'/period')).revision;
  const shifted=await page.request.patch(periodPath,{headers,data:{
    revision,starts_at:'2028-07-19T13:00:00+02:00',ends_at:'2028-07-19T14:00:00+02:00',
  }});
  expect(shifted.status(),await shifted.text()).toBe(200);
  await bookButton(page).click();
  const selection=batchDialog(page).getByRole('list',{name:'Ausgewählte Vormerkungen'});
  await expect(selection.getByText(/08:30.*09:30/)).toHaveCount(2);
  await expect(batchDialog(page).getByRole('alert')).toContainText('Montagekoffer');
  await expect(batchDialog(page).getByRole('alert')).toContainText('Zeitraum der ausgewählten Reservierung wurde geändert');
  await expect(confirmBooking(page)).toBeDisabled();
  expect(writes).toEqual([]);
  const reservations=await get('reservations');
  for(const row of [equipment,staff]) {
    expect(reservations.find((entry:{id:string})=>entry.id===row.id).status).toBe('tentative');
  }

  await page.keyboard.press('Escape');
  await expect(batchDialog(page)).toHaveCount(0);
  await expect(page.getByRole('checkbox',{name:/Montagekoffer.*13:00.*14:00.*auswählen/})).toBeVisible();
  await selectCase(page).check();
  await selectPerson(page).check();
  await bookButton(page).press('Enter');
  await expect(selection.getByText(/13:00.*14:00/)).toBeVisible();
  await expect(bookable(page)).toBeVisible();
  expect(previews).toHaveLength(2);
  expect(previews[0]).toContainEqual({id:equipment.id,revision});
  expect(previews[1]).toContainEqual({id:equipment.id,revision:(await shifted.json()).revision});
  expect(writes).toEqual([]);
});

test('Nach Antwortverlust und Neuladen bestätigt Desk denselben Buchungsvorgang',async({page})=>{
  const {equipment,staff,get}=await prepare(page,'2028-07-20');
  const requests:{body:string|null;key:string|undefined}[]=[];
  const previews:string[]=[];
  page.on('request',request=>{if(request.url().endsWith('/reservations/preview')) previews.push(request.method());});
  await page.route(batchRoute,async route=>{
    const request=route.request();
    requests.push({body:request.postData(),key:request.headers()['idempotency-key']});
    if(requests.length>1) return route.continue();
    const response=await route.fetch();
    expect(response.status()).toBe(200);
    await route.abort();
  });
  await selectCase(page).check();
  await selectPerson(page).check();
  await bookButton(page).click();
  await expect(bookable(page)).toBeVisible();
  await confirmBooking(page).click();
  await expect(batchDialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden'})).toBeVisible();
  const reservations=await get('reservations');
  for(const row of [equipment,staff]) {
    expect(reservations.find((entry:{id:string})=>entry.id===row.id).status).toBe('firm');
  }

  await page.reload();
  await page.getByRole('button',{name:'Buchungsversuch prüfen',exact:true}).click();
  await expect(batchDialog(page).getByText('Montagekoffer',{exact:true})).toBeVisible();
  await expect(batchDialog(page).getByText('Mira Muster',{exact:true})).toBeVisible();
  await batchDialog(page).getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
  await expect(batchDialog(page)).toHaveCount(0);
  expect(requests).toHaveLength(2);
  expect(requests[0].key).toBeTruthy();
  expect(requests[1]).toEqual(requests[0]);
  expect(previews).toEqual(['POST']);
});

test('Alter Buchungsdialog kann nach Anmeldung eines anderen Kontos nicht buchen',async({page})=>{
  const {equipment,staff,get}=await prepare(page,'2028-07-21');
  await selectCase(page).check();
  await selectPerson(page).check();
  await bookButton(page).click();
  await expect(bookable(page)).toBeVisible();
  let confirmations=0;
  await page.route(batchRoute,route=>{
    confirmations++;
    return route.continue();
  });
  const other=await page.context().newPage();
  try {
    await other.goto('/');
    await other.getByRole('button',{name:'Abmelden',exact:true}).click();
    await expect(other.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await signIn(other,'noah@example.test');
    await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
    await expect(batchDialog(page)).toHaveCount(0);
    expect(confirmations).toBe(0);
    const reservations=await get('reservations');
    for(const row of [equipment,staff]) {
      expect(reservations.find((entry:{id:string})=>entry.id===row.id).status).toBe('tentative');
    }
  } finally {await other.close();}
});

test('Eine verspätete Vorabprüfung überschreibt die neu geöffnete Auswahl nicht',async({page})=>{
  const {equipment,staff}=await prepare(page,'2028-07-24',eventProject);
  const held=holdRoute();
  const selections:string[][]=[];
  await page.route(previewRoute,route=>{
    const body=route.request().postDataJSON() as {reservations:{id:string}[]};
    selections.push(body.reservations.map(row=>row.id));
    if(selections.length===1) return held.resolve(route);
    return route.continue();
  });
  await selectCase(page).check();
  await selectPerson(page).check();
  await bookButton(page).press('Enter');
  const oldRequest=await held.request;
  await expect(batchDialog(page).getByText('Verfügbarkeit wird geprüft …',{exact:true})).toBeVisible();
  await expect(confirmBooking(page)).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(batchDialog(page)).toHaveCount(0);
  await selectCase(page).uncheck();
  await bookButton(page).press('Enter');
  await expect(bookable(page)).toBeVisible();
  expect(selections.map(ids=>[...ids].sort())).toEqual([[equipment.id,staff.id].sort(),[staff.id]]);

  await settleResponse(page,oldRequest,{
    error:'Dieser alte Konflikt gehört zur geschlossenen Auswahl.',
    code:'reservation_batch_conflict',reservation_id:equipment.id,reason:'capacity',
  },409);
  await expect(bookable(page)).toBeVisible();
  await expect(batchDialog(page).getByRole('alert')).toHaveCount(0);
  await expect(batchDialog(page).getByRole('listitem')).toHaveCount(1);
  await expect(batchDialog(page).getByText('Mira Muster',{exact:true})).toBeVisible();
  await expect(confirmBooking(page)).toBeEnabled();
});

test('Ein erneuter Verfügbarkeitscheck bucht nicht und eine Konkurrenzbuchung wird bei der Bestätigung erkannt',async({page})=>{
  const {headers,equipment,staff,get,book}=await prepare(page,'2028-07-25',eventProject);
  const other=await projectByName(page,office);
  const person=await get('me');
  const competing=await book({project_id:other.id,user_id:person.id});
  const sequence:string[]=[];
  page.on('request',request=>{
    if(request.url().endsWith('/reservations/preview')) sequence.push('preview');
    if(request.url().endsWith('/reservations/confirm')) sequence.push('confirm');
  });
  await page.route(previewRoute,route=>route.fulfill({
    status:503,json:{error:'Prüfdienst vorübergehend nicht erreichbar.'},
  }),{times:1});

  await selectCase(page).check();
  await selectPerson(page).check();
  await bookButton(page).click();
  const dialog=batchDialog(page);
  await expect(dialog.getByRole('alert')).toContainText('Die Verfügbarkeit konnte nicht geprüft werden.');
  expect(sequence).toEqual(['preview']);
  await dialog.getByRole('button',{name:'Verfügbarkeit erneut prüfen',exact:true}).press('Enter');
  await expect(bookable(page)).toBeVisible();
  expect(sequence).toEqual(['preview','preview']);

  const change=await page.request.patch('/api/v1/reservations/'+competing.id,{headers,data:{status:'firm'}});
  expect(change.status(),await change.text()).toBe(200);
  await confirmBooking(page).press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Mira Muster');
  await expect(dialog.getByRole('alert')).toContainText('Die Person ist in diesem Zeitraum bereits fest eingeplant.');
  await expect(bookable(page)).toHaveCount(0);
  expect(sequence).toEqual(['preview','preview','confirm']);
  const reservations=await get('reservations?limit=200');
  for(const row of [equipment,staff]) {
    expect(reservations.find((entry:{id:string})=>entry.id===row.id).status).toBe('tentative');
  }

  const released=await page.request.patch('/api/v1/reservations/'+competing.id,{headers,data:{status:'released'}});
  expect(released.status(),await released.text()).toBe(200);
  await dialog.getByRole('button',{name:'Verfügbarkeit erneut prüfen',exact:true}).click();
  await expect(bookable(page)).toBeVisible();
  await expect(bookable(page)).toBeFocused();
  await expect(dialog.getByRole('alert')).toHaveCount(0);
  await expect(confirmBooking(page)).toBeEnabled();
  expect(sequence).toEqual(['preview','preview','confirm','preview']);
});

test('Die lange Smartphone-Vorschau erreicht das Auswahlmaximum und ihre Aktionen',async({page})=>{
  await page.setViewportSize({width:375,height:720});
  const {equipment,get}=await prepare(page,'2028-07-23');
  const current=(await get('reservations')).find((row:{id:string})=>row.id===equipment.id);
  const candidates=Array.from({length:51},(_,index)=>({...current,id:crypto.randomUUID(),
    starts_at:new Date(Date.parse('2028-07-23T08:00:00Z')+index*60000).toISOString(),
  }));
  await page.route('**/api/v1/reservations?*',route=>route.fulfill({json:candidates}));
  await page.reload();
  const boxes=page.getByRole('checkbox',{name:/Montagekoffer.*auswählen/});
  await expect(boxes).toHaveCount(51);
  for(const checkbox of (await boxes.all()).slice(0,50)) await checkbox.check();
  await expect(boxes.last()).toBeDisabled();
  await expect(page.getByRole('status').filter({hasText:'50 ausgewählt'})).toBeVisible();
  await bookButton(page).click();
  const dialog=batchDialog(page);
  const rows=dialog.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await rows.last().scrollIntoViewIfNeeded();
  await expect(rows.last()).toBeInViewport();
  const confirm=dialog.getByRole('button',{name:'Festbuchung bestätigen'});
  await confirm.scrollIntoViewIfNeeded();
  await expect(confirm).toBeInViewport();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(bookButton(page)).toBeFocused();
});
