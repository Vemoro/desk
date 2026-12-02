import { expect,test } from '@playwright/test';
import { signIn } from './session';

test('Feste Personalbuchung lässt sich ohne Freigabe und ohne konkurrierendes Überschreiben verschieben',async({page})=>{
  await signIn(page);
  const api=page.request;
  const headers={Origin:new URL(page.url()).origin};
  const items=await (await api.get('/api/v1/projects')).json();
  const project=items.find((row:{name:string})=>row.name==='Veranstaltungsbetreuung im Kulturhaus');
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
