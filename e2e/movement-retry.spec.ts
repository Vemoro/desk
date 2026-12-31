import { expect,test,type Page,type Route } from '@playwright/test';
import { chooseObject, signIn } from './session';

async function warehouseBooking(page:Page,kind:'consumable'|'equipment'){
  await signIn(page);
  const origin=new URL(page.url()).origin;
  async function request(path:string,data:object,method='POST'){
    const response=await page.request.fetch('/api/v1/'+path,{method,data,headers:{Origin:origin}});
    expect(response.ok(),await response.text()).toBeTruthy();
    return response.json();
  }
  const suffix=crypto.randomUUID().slice(0,8);
  const name=`Musterartikel ${suffix}`;
  const projectResponse=await page.request.get('/api/v1/projects');
  const projects=await projectResponse.json() as {id:string;name:string}[];
  const sample=projects.find(p=>p.name==='Büroinstallation Westflügel')!;
  const location=await request('locations',{name:`Lager ${suffix}`});
  const item=await request('items',{name,kind,code:`V-${suffix}`});
  await request('movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:10});
  const booking=await request('reservations',{project_id:sample.id,item_id:item.id,location_id:location.id,quantity:4,
    starts_at:new Date(Date.now()-60_000).toISOString(),ends_at:new Date(Date.now()+3_600_000).toISOString()});
  await request(`reservations/${booking.id}`,{status:'firm'},'PATCH');
  return {item,booking,request};
}

async function openMovement(page:Page,action:'issue'|'consume'|'return',bookingId:string){
  await page.reload();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager'}).click();
  await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  await page.getByRole('combobox',{name:'Bewegungsart',exact:true}).selectOption(action);
  await page.getByLabel('Projektreservierung').selectOption(bookingId);
}

async function loseFirstResponse(page:Page,beforeAbort?:Promise<void>){
  const calls:{key:string|undefined;id:string;body:unknown}[]=[];
  await page.route('**/api/v1/movements',async route=>{
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    const result=await response.json() as {id:string};
    calls.push({key:route.request().headers()['idempotency-key'],id:result.id,body:route.request().postDataJSON()});
    if(calls.length===1){
      await beforeAbort;
      await route.abort('failed');
    }
    else await route.fulfill({response});
  });
  return calls;
}

async function stock(page:Page,itemId:string){
  const response=await page.request.get('/api/v1/stock');
  expect(response.ok()).toBeTruthy();
  const rows=await response.json() as {item_id:string;physical:number;reserved:number}[];
  return rows.find(row=>row.item_id===itemId);
}

test('Ein Verbrauch lässt sich nach Neuladen und verlorener Antwort ohne Doppelbuchung wiederholen',async({page})=>{
  const {item,booking}=await warehouseBooking(page,'consumable');
  await openMovement(page,'consume',booking.id);
  const bookingField=page.getByLabel('Projektreservierung');
  const quantity=page.locator('details').filter({has:page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true})}).getByLabel('Menge');
  const book=page.getByRole('button',{name:'Bewegung buchen'});
  const retry=page.getByRole('button',{name:'Letzten Vorgang erneut senden'});
  let invalidWrites=0;
  page.on('request',request=>{
    if(request.method()==='POST' && new URL(request.url()).pathname==='/api/v1/movements') invalidWrites++;
  });
  await quantity.fill('5');
  await book.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Gib höchstens 4 ein.');
  await expect(quantity).toBeFocused();
  expect(invalidWrites).toBe(0);
  await expect(retry).toHaveCount(0);
  await quantity.fill('1');

  let releaseResponse!:()=>void;
  const beforeAbort=new Promise<void>(resolve=>{releaseResponse=resolve;});
  const calls=await loseFirstResponse(page,beforeAbort);
  try {
    await book.click();
    await expect.poll(()=>calls.length).toBe(1);
    await expect(bookingField).toBeDisabled();
    await expect(bookingField).toHaveValue(booking.id);
  } finally { releaseResponse(); }
  await expect(page.getByText('Der letzte Vorgang kann bereits gespeichert sein.',{exact:false})).toBeVisible();
  await expect(bookingField).toBeDisabled();
  await expect(bookingField).toHaveValue(booking.id);
  expect(calls[0].key).toBeTruthy();
  expect(await stock(page,item.id)).toMatchObject({physical:9,reserved:3});

  const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
  await navigation.getByRole('button',{name:'Übersicht'}).click();
  await navigation.getByRole('button',{name:'Projektlager'}).click();
  await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toBeVisible();
  await page.reload();
  await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  await expect(page.getByLabel('Projektreservierung')).toHaveValue(booking.id);
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
  await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.')).toBeVisible();
  expect(calls[1]).toEqual(calls[0]);
  expect(await stock(page,item.id)).toMatchObject({physical:9,reserved:3});

  await book.click();
  await expect.poll(()=>calls.length).toBe(3);
  expect(calls[2].key).toBeTruthy();
  expect(calls[2].key).not.toBe(calls[0].key);
  expect(calls[2].id).not.toBe(calls[0].id);
  expect(await stock(page,item.id)).toMatchObject({physical:8,reserved:2});
});

for(const action of ['issue','consume'] as const) {
  test(`Die letzte Buchung bleibt nach Ausschöpfen der Menge wiederholbar (${action})`,async({page})=>{
    const {item,booking,request}=await warehouseBooking(page,action==='issue'?'equipment':'consumable');
    await request('movements',{action,reservation_id:booking.id,quantity:3});
    await openMovement(page,action,booking.id);
    const bookingField=page.getByLabel('Projektreservierung');
    const bookingOption=bookingField.locator(`option[value="${booking.id}"]`);
    const quantity=page.getByRole('spinbutton',{name:'Menge',exact:true});
    await expect(quantity).toHaveAttribute('max','1');
    await expect(quantity).toHaveAccessibleDescription('Noch 1 buchbar');

    const calls=await loseFirstResponse(page);
    await page.getByRole('button',{name:'Bewegung buchen'}).press('Enter');
    await expect(page.getByText('Der letzte Vorgang kann bereits gespeichert sein.',{exact:false})).toBeVisible();
    expect(await stock(page,item.id)).toMatchObject({physical:6,reserved:0});

    await page.reload();
    await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
    await expect(page.getByRole('combobox',{name:'Bewegungsart',exact:true})).toHaveValue(action);
    await expect(bookingOption).toHaveCount(0);
    await expect(bookingField).toHaveValue('');
    await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
    await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.')).toBeVisible();
    expect(calls[0].key).toBeTruthy();
    expect(calls[1]).toEqual(calls[0]);
    expect(await stock(page,item.id)).toMatchObject({physical:6,reserved:0});
    await expect(bookingOption).toHaveCount(0);
  });
}

test('Ausgabe und Rückgabe zeigen ihre Restmengen und der Server stoppt eine veraltete Buchung',async({page})=>{
  const {item,booking,request}=await warehouseBooking(page,'equipment');
  await request('movements',{action:'issue',reservation_id:booking.id,quantity:2});
  await openMovement(page,'issue',booking.id);
  const action=page.getByRole('combobox',{name:'Bewegungsart',exact:true});
  const bookingField=page.getByLabel('Projektreservierung');
  const bookingOption=bookingField.locator(`option[value="${booking.id}"]`);
  const quantity=page.getByRole('spinbutton',{name:'Menge',exact:true});
  const submit=page.getByRole('button',{name:'Bewegung buchen'});
  await expect(quantity).toHaveAccessibleDescription('Noch 2 buchbar');

  await action.selectOption('return');
  await expect(bookingField).toHaveValue(booking.id);
  await submit.press('Enter');
  await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.')).toBeVisible();
  await expect(quantity).toHaveAttribute('max','1');
  await quantity.fill('2');
  await submit.press('Enter');
  await expect(page.getByRole('alert')).toContainText('Gib höchstens 1 ein.');
  await action.selectOption('issue');
  await expect(bookingField).toHaveValue(booking.id);
  await expect(quantity).toHaveAttribute('max','2');
  await expect(quantity).not.toHaveAttribute('aria-invalid','true');
  await expect(page.getByRole('alert')).toHaveCount(0);
  await quantity.fill('1');

  await request('movements',{action:'issue',reservation_id:booking.id,quantity:2});
  const conflict=page.waitForResponse(response=>response.request().method()==='POST' && new URL(response.url()).pathname==='/api/v1/movements');
  await submit.press('Enter');
  expect((await conflict).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('Die Bewegung übersteigt die reservierte Menge.');
  expect(await stock(page,item.id)).toMatchObject({physical:7,reserved:0});

  await page.reload();
  await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  await action.selectOption('issue');
  await expect(bookingOption).toHaveCount(0);
  await action.selectOption('return');
  await bookingField.selectOption(booking.id);
  await expect(quantity).toHaveAttribute('max','3');
});

test('Die letzte Rückgabe bleibt prüfbar, wenn ihre Reservierung keine offene Ausgabe mehr hat',async({page})=>{
  const {item,booking,request}=await warehouseBooking(page,'equipment');
  await request('movements',{action:'issue',reservation_id:booking.id,quantity:1});
  await request(`reservations/${booking.id}`,{status:'released'},'PATCH');
  await openMovement(page,'return',booking.id);
  const calls=await loseFirstResponse(page);
  await page.getByRole('button',{name:'Bewegung buchen'}).click();
  await expect(page.getByText('Der letzte Vorgang kann bereits gespeichert sein.',{exact:false})).toBeVisible();
  expect(await stock(page,item.id)).toMatchObject({physical:10,reserved:0});

  await page.reload();
  await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
  await expect(page.getByLabel('Projektreservierung')).toHaveValue('');
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
  await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.')).toBeVisible();
  expect(calls[0].key).toBeTruthy();
  expect(calls[1]).toEqual(calls[0]);
  expect(await stock(page,item.id)).toMatchObject({physical:10,reserved:0});
});

test('Zeilenaktion schützt die letzte Rückgabe nach verlorener Antwort vor einer anderen Auswahl',async({page})=>{
  const {item,booking,request}=await warehouseBooking(page,'equipment');
  const other=await request('reservations',{project_id:booking.project_id,item_id:item.id,
    location_id:booking.location_id,quantity:1,starts_at:booking.starts_at,ends_at:booking.ends_at});
  await request('reservations/'+other.id,{status:'firm'},'PATCH');
  for(const entry of [booking,other]) {
    await request('movements',{action:'issue',reservation_id:entry.id,quantity:1});
    await request('reservations/'+entry.id,{status:'released'},'PATCH');
  }
  await page.goto('/#warehouse');
  await page.reload();
  const open=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Offene Ausgaben',exact:true})});
  const first=open.getByRole('button',{name:new RegExp(booking.id)});
  await expect(open.getByText('Reservierung '+booking.id,{exact:true})).toBeVisible();
  await expect(open.getByText('Reservierung '+other.id,{exact:true})).toBeVisible();

  await first.press('Enter');
  await expect(page.getByRole('spinbutton',{name:'Menge',exact:true})).toBeFocused();
  await expect(page.locator('#warehouse-booking-details')).toContainText('Reservierung '+booking.id);
  const calls=await loseFirstResponse(page);
  await page.getByRole('button',{name:'Bewegung buchen'}).click();
  await expect(page.getByText('Der letzte Vorgang kann bereits gespeichert sein.',{exact:false})).toBeVisible();
  expect(await stock(page,item.id)).toMatchObject({physical:9,reserved:0});

  await page.reload();
  await expect(first).toHaveCount(0);
  await open.getByRole('row').filter({hasText:item.name}).getByRole('button',{name:/Rückgabe erfassen/}).press('Enter');
  const pending=page.getByText('Ausstehende Buchung:',{exact:false});
  await expect(pending).toBeFocused();
  await expect(pending).toContainText('Reservierung '+booking.id);
  await expect(pending).toContainText('Büroinstallation Westflügel');
  await expect(pending).toContainText(item.name);
  await expect(pending).toContainText('Menge 1');
  await expect(pending).not.toContainText(other.id);
  await expect(page.getByLabel('Projektreservierung')).toHaveValue('');
  await page.getByRole('button',{name:'Letzten Vorgang erneut senden'}).click();
  await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.')).toBeVisible();
  expect(calls[0].key).toBeTruthy();
  expect(calls[0].body).toMatchObject({action:'return',reservation_id:booking.id,quantity:1});
  expect(calls[1]).toEqual(calls[0]);
  const journal=await (await page.request.get('/api/v1/movements')).json() as
    {id:string;action:string;reservation_id:string}[];
  expect(journal.filter(row=>row.action==='return'&&row.reservation_id===booking.id).map(row=>row.id))
    .toEqual([calls[0].id]);
  expect(await stock(page,item.id)).toMatchObject({physical:9,reserved:0});
  await expect(open.getByRole('row').filter({hasText:item.name})).toHaveCount(1);
});

test('Die bestätigte Buchung gibt das erneut geöffnete Formular nach einem Lesefehler frei',async({page})=>{
  let writes=0;
  let release!:(route:Route)=>void;
  const delayed=new Promise<Route>(resolve=>{release=resolve;});
  let held=false;
  await page.route('**/api/v1/movements', async route=>{
    const response=await route.fetch();
    if(route.request().method()==='POST' && response.ok()) writes++;
    await route.fulfill({response});
  });
  await page.route('**/api/v1/tasks/kanban',route=>{
    if(writes===1 && !held){
      held=true;
      release(route);
      return;
    }
    return route.continue();
  });
  await signIn(page);
  const nav=page.getByRole('navigation',{name:'Hauptnavigation'});
  const warehouse=nav.getByRole('button',{name:'Projektlager',exact:true});
  await warehouse.click();
  const receive=page.getByText('Wareneingang',{exact:true}).first();
  const form=page.locator('details').filter({has:page.locator('summary').getByText('Wareneingang',{exact:true})});
  await receive.click();
  await chooseObject(page,form.getByLabel('Artikel'),'Kabelbinder, Packung');
  await form.getByLabel('Lagerort').selectOption({label:'Hauptlager'});
  await form.getByRole('button',{name:'Wareneingang buchen'}).click();
  const request=await delayed;
  try{
    await nav.getByRole('button',{name:'Übersicht',exact:true}).click();
    await warehouse.click();
    await receive.click();
    await expect(form.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toBeVisible();
    await request.fulfill({status:503,json:{error:'Abruf fehlgeschlagen'}});
    await page.getByRole('button',{name:'Ansicht aktualisieren',exact:true}).click();
    await expect(form.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toHaveCount(0);
    await expect(form.getByLabel('Artikel')).toBeEnabled();
    expect(writes).toBe(1);
  }finally{
    await request.abort().catch(()=>{});
  }
});

test('Direkte Rückgabe meldet eine veraltete Menge und behält keine verschwundene Auswahl',async({page})=>{
  const {item,booking,request}=await warehouseBooking(page,'equipment');
  await request('movements',{action:'issue',reservation_id:booking.id,quantity:3});
  await request('reservations/'+booking.id,{status:'released'},'PATCH');
  await page.goto('/#warehouse');
  await page.reload();
  const takeBack=page.getByRole('button',{name:new RegExp('Rückgabe erfassen.*'+item.name)});
  await takeBack.press('Enter');
  const quantity=page.getByRole('spinbutton',{name:'Menge',exact:true});
  await quantity.fill('2');
  await request('movements',{action:'return',reservation_id:booking.id,quantity:2});
  const response=page.waitForResponse(result=>result.request().method()==='POST'
    && new URL(result.url()).pathname==='/api/v1/movements');
  await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
  expect((await response).status()).toBe(409);
  await expect(page.getByRole('alert')).toContainText('Die Rückgabe übersteigt die offene Ausgabe.');
  expect(await stock(page,item.id)).toMatchObject({physical:9});
  await request('movements',{action:'return',reservation_id:booking.id,quantity:1});

  await page.getByRole('button',{name:'Wareneingang erfassen',exact:true}).click();
  const receive=page.locator('details').filter({has:page.locator('summary').getByText('Wareneingang',{exact:true})});
  await chooseObject(page,receive.getByRole('combobox',{name:'Artikel',exact:true}),item.name);
  await receive.getByRole('combobox',{name:'Lagerort',exact:true}).selectOption(booking.location_id);
  await receive.getByRole('button',{name:'Wareneingang buchen',exact:true}).click();
  await expect(takeBack).toHaveCount(0);
  await expect(page.getByRole('combobox',{name:'Projektreservierung',exact:true})).toHaveValue('');
  await expect(page.getByText('Für diese Ausgabe ist keine Rückgabe mehr offen.')).toBeVisible();
  expect(await stock(page,item.id)).toMatchObject({physical:11});
});

test('Gleich dargestellte Ausgabezeilen zeigen ihre Reservierungs-ID auch bei verschiedenen Stammdatensätzen',async({page})=>{
  const projects=[{id:'p1',name:'Büroinstallation'},{id:'p2',name:'Büroinstallation'}];
  const items=[{id:'i1',name:'Montagekoffer',kind:'equipment'},{id:'i2',name:'Montagekoffer',kind:'equipment'}];
  const locations=[{id:'lager',name:'Hauptlager'}];
  const common={location_id:'lager',checked_out:2,quantity:2,status:'released'};
  const reservations=[
    {...common,id:'eins',project_id:'p1',item_id:'i1',starts_at:'2094-01-03T08:02:01Z',ends_at:'2094-01-03T10:00:00Z'},
    {...common,id:'zwei',project_id:'p2',item_id:'i2',starts_at:'2094-01-03T08:02:07Z',ends_at:'2094-01-03T10:00:00Z'},
    {...common,id:'drei',project_id:'p1',item_id:'i1',starts_at:'2094-01-04T08:02:01Z',ends_at:'2094-01-04T10:00:00Z'},
  ];
  for(const [resource,json] of Object.entries({projects,items,locations,reservations})) {
    await page.route('**/api/v1/'+resource+'?*',route=>route.fulfill({json}));
  }
  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager'}).click();
  const open=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Offene Ausgaben',exact:true})});
  await expect(open.getByText('Reservierung eins',{exact:true})).toBeVisible();
  await expect(open.getByText('Reservierung zwei',{exact:true})).toBeVisible();
  await expect(open.getByText('Reservierung drei',{exact:true})).toHaveCount(0);
  await open.getByRole('button',{name:/Rückgabe erfassen.*Reservierung zwei/}).press('Enter');
  const booking=page.getByRole('combobox',{name:'Projektreservierung',exact:true});
  await expect(booking).toHaveValue('zwei');
  await expect(page.locator('#warehouse-booking-details')).toContainText('Reservierung zwei');
  await open.getByRole('button',{name:/Rückgabe erfassen.*04\.01\.2094/}).press('Enter');
  await expect(booking).toHaveValue('drei');
});

test('Ein vom Kontoschutz abgewiesener Erstversuch lässt das Rückgabeformular bearbeitbar',async({page})=>{
  const {item,booking,request}=await warehouseBooking(page,'equipment');
  await request('movements',{action:'issue',reservation_id:booking.id,quantity:1});
  await request('reservations/'+booking.id,{status:'released'},'PATCH');
  const account=await (await page.request.get('/api/v1/me')).json() as {id:string};
  await page.goto('/#warehouse');
  await page.reload();
  await page.getByRole('button',{name:new RegExp('Rückgabe erfassen.*'+item.name)}).press('Enter');
  await page.route('**/api/v1/movements',route=>{
    expect(route.request().headers()['desk-expected-account']).toBe(account.id);
    return route.fulfill({status:403,json:{error:'Das angemeldete Konto hat gewechselt.'}});
  });
  await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
  await expect(page.getByRole('alert')).toContainText('Das angemeldete Konto hat gewechselt.');
  await expect(page.getByRole('spinbutton',{name:'Menge',exact:true})).toBeEnabled();
  await expect(page.getByRole('button',{name:'Letzten Vorgang erneut senden'})).toHaveCount(0);
  expect(await stock(page,item.id)).toMatchObject({physical:9});
});
