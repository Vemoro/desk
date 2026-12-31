import { expect,test } from '@playwright/test';
import pg from 'pg';
import { project,projectByName,signIn } from './session';

test('Feste Personalbuchung lässt sich ohne Freigabe und ohne konkurrierendes Überschreiben verschieben',async({page})=>{
  await signIn(page);
  const api=page.request;
  const headers={Origin:new URL(page.url()).origin};
  const project=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const users=await (await api.get('/api/v1/users')).json();
  const staff=users.find((row:{name:string})=>row.name==='Mira Muster');
  const day=new Date(Date.now()+14*86400000).toISOString().slice(0,10);
  const time=(hour:string)=>day+'T'+hour+'Z';
  const original={starts_at:time('08:00:00.123456'),ends_at:time('11:00:00.000000')};
  const moved={starts_at:time('09:00:00.123456'),ends_at:time('12:00:00.000000')};
  const created=await api.post('/api/v1/reservations',{headers,data:{project_id:project.id,user_id:staff.id,quantity:1,...original}});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  expect((await api.patch('/api/v1/reservations/'+id,{headers,data:{status:'firm'}})).status()).toBe(200);
  const path='/api/v1/reservations/'+id+'/period';
  const current=await api.get(path);
  expect(current.status()).toBe(200);
  const history='/api/v1/projects/'+project.id+'/history';
  const timeline='/api/v1/projects/'+project.id+'/timeline';
  const oldHistory=await (await api.get(history)).json();
  const before=await current.json();
  expect(before).toMatchObject({id,...original});
  const update=(period:typeof original,revision:string)=>api.patch(path,{headers,data:{...period,revision}});
  const outside={starts_at:'9999-12-31T23:00:00-03:00',ends_at:'9999-12-31T23:30:00-03:00'};
  expect((await update(outside,before.revision)).status()).toBe(400);
  expect(await (await api.get(path)).json()).toEqual(before);
  const shifted=await update(moved,before.revision);
  expect(shifted.status(),await shifted.text()).toBe(200);
  const after=await shifted.json();
  expect(after).toMatchObject({id,...moved});
  expect(after.revision).not.toBe(before.revision);
  const restored=await update(original,after.revision);
  expect(restored.status()).toBe(200);
  const restoredPeriod=await restored.json();
  expect(restoredPeriod.revision).not.toBe(before.revision);
  expect((await update(moved,before.revision)).status()).toBe(409);
  expect(await (await api.get(path)).json()).toEqual(restoredPeriod);
  expect(await (await update(original,restoredPeriod.revision)).json()).toEqual(restoredPeriod);
  expect(await (await api.get(history)).json()).toEqual(oldHistory);
  const extended=await api.get(timeline);
  expect(extended.status()).toBe(200);
  const changes=(await extended.json()).filter((row:{kind:string;reservation_id:string})=>
    row.kind==='reservation_period'&&row.reservation_id===id);
  expect(changes).toMatchObject([
    {actor_name:'Mira Muster',period_change:{previous_starts_at:moved.starts_at,previous_ends_at:moved.ends_at,...original}},
    {actor_name:'Mira Muster',period_change:{previous_starts_at:original.starts_at,previous_ends_at:original.ends_at,...moved}},
  ]);
  const list=await (await api.get('/api/v1/reservations')).json();
  expect(list.find((row:{id:string})=>row.id===id)).toMatchObject({status:'firm',project_id:project.id,user_id:staff.id});
});

test('Gerätekonflikt im Zielzeitraum lässt Buchung, Revision und Verlauf stehen',async({page})=>{
  await signIn(page);
  const api=page.request;
  const headers={Origin:new URL(page.url()).origin};
  const project=await projectByName(page,'Büroinstallation Westflügel');
  const post=async(path:string,data:unknown)=>{
    const response=await api.post('/api/v1/'+path,{headers,data});
    expect(response.status(),await response.text()).toBe(201);
    return response.json();
  };
  const location=await post('locations',{name:'Musterlager Zeitraum'});
  const item=await post('items',{name:'Mustergerät Zeitraum',code:'MUSTER-PERIOD-265',kind:'equipment'});
  await post('movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:1});
  const day=new Date(Date.now()+15*86400000).toISOString().slice(0,10);
  const time=(hour:string)=>day+'T'+hour+':00:00.000000Z';
  const create=async(start:string,end:string)=>{
    const row=await post('reservations',{project_id:project.id,item_id:item.id,location_id:location.id,
      quantity:1,starts_at:time(start),ends_at:time(end)});
    const fixed=await api.patch('/api/v1/reservations/'+row.id,{headers,data:{status:'firm'}});
    expect(fixed.status(),await fixed.text()).toBe(200);
    return row.id;
  };
  const id=await create('08','09');
  await create('11','12');
  const period='/api/v1/reservations/'+id+'/period';
  const timeline='/api/v1/projects/'+project.id+'/timeline';
  const before=await (await api.get(period)).json();
  const oldTimeline=await (await api.get(timeline)).json();
  const move=(start:string,end:string)=>api.patch(period,{headers,data:{
    revision:before.revision,starts_at:time(start),ends_at:time(end),
  }});
  const rejected=await move('10','12');
  expect(rejected.status()).toBe(409);
  expect(await rejected.json()).toMatchObject({error:expect.stringContaining('0 Stück verfügbar, 1 Stück benötigt')});
  expect(await (await api.get(period)).json()).toEqual(before);
  expect(await (await api.get(timeline)).json()).toEqual(oldTimeline);
  const adjacent=await move('10','11');
  expect(adjacent.status(),await adjacent.text()).toBe(200);
  expect(await adjacent.json()).toMatchObject({id,starts_at:time('10'),ends_at:time('11')});
});

test('Bewegungsbezug sperrt auch vollständig zurückgegebene Reservierungen und schützt vor späterem Verbrauch',async({page,request})=>{
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  await signIn(page);
  const api=page.request;
  const headers={Origin:new URL(page.url()).origin};
  const name='Büroinstallation Westflügel';
  const {id:projectId}=await projectByName(page,name);
  const {id:actor}=await (await api.get('/api/v1/me')).json();
  const [device,supply,location,returned,unused]=Array.from({length:5},()=>crypto.randomUUID());
  const tag=device.slice(0,8);
  const deviceName='Mustergerät bereits zurückgegeben '+tag;
  const supplyName='Musterverbrauch für Vormerkung '+tag;
  const day=new Date(Date.now()+60*86400000).toISOString().slice(0,10);
  const client=new pg.Client({connectionString:database});
  await client.connect();
  try {
    await client.query('insert into locations(id,name) values($1,$2)',[location,'Musterlager Bewegungsbezug '+tag]);
    await client.query(`insert into items(id,name,code,kind)
      values($1,$2,$3,'equipment'),($4,$5,$6,'consumable')`,[device,deviceName,'G-'+tag,supply,supplyName,'M-'+tag]);
    await client.query(`insert into reservations(id,project_id,item_id,location_id,quantity,starts_at,ends_at,status)
      values($1,$3,$4,$6,1,$7,$8,'firm'),($2,$3,$5,$6,1,$7,$8,'firm')`,
      [returned,unused,projectId,device,supply,location,day+'T08:00:00Z',day+'T09:00:00Z']);
    await client.query(`insert into movements(item_id,location_id,project_id,reservation_id,actor_id,action,quantity)
      values($1,$3,null,null,$4,'receive',1),($2,$3,null,null,$4,'receive',1),
        ($1,$3,$5,$6,$4,'issue',1),($1,$3,$5,$6,$4,'return',1)`,[device,supply,location,actor,projectId,returned]);

    const reservations='/api/v1/reservations';
    const regular=await (await api.get(reservations+'?limit=200')).json();
    expect(regular.find((row:{id:string})=>row.id===returned)).toMatchObject({checked_out:0});
    expect(regular.find((row:{id:string})=>row.id===returned)).not.toHaveProperty('has_movements');
    const extended=await (await api.get(reservations+'?limit=200&include=movement-history')).json();
    expect(extended.find((row:{id:string})=>row.id===returned)).toMatchObject({checked_out:0,has_movements:true});
    expect(extended.find((row:{id:string})=>row.id===unused)).toMatchObject({has_movements:false});

    await page.reload();
    await project(page,name);
    await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
    const change=(itemName:string)=>page.getByRole('row').filter({hasText:itemName})
      .getByRole('button',{name:'Zeitraum ändern',exact:true});
    await expect(change(deviceName)).toHaveCount(0);
    const period=reservations+'/'+unused+'/period';
    const before=await (await api.get(period)).json();
    await change(supplyName).click();

    const login=await request.post('/api/v1/login',{headers,
      data:{email:'noah@example.test',password:process.env.DESK_DEMO_PASSWORD}});
    expect(login.status(),await login.text()).toBe(200);
    const booked=await request.post('/api/v1/movements',{headers,data:{action:'consume',reservation_id:unused,quantity:1}});
    expect(booked.status(),await booked.text()).toBe(201);

    const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
    const save=dialog.getByRole('button',{name:'Zeitraum speichern',exact:true});
    await dialog.getByLabel('Bis',{exact:true}).fill(day+'T15:00');
    const rejected=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===period);
    await save.click();
    expect((await rejected).status()).toBe(409);
    await expect(save).toHaveAccessibleDescription('Für diese Reservierung gibt es bereits eine Lagerbewegung.');
    expect(await (await api.get(period)).json()).toEqual(before);
  } finally {
    try {
      await client.query('delete from movements where location_id=$1',[location]);
      await client.query('delete from reservations where id in ($1,$2)',[returned,unused]);
      await client.query('delete from items where id in ($1,$2)',[device,supply]);
      await client.query('delete from locations where id=$1',[location]);
    } finally { await client.end(); }
  }
});
