import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { project,signIn } from './session';

const projectName='Veranstaltungsbetreuung im Kulturhaus';

async function planningFixture(page:Page) {
  await signIn(page);
  const api=page.request;
  const headers={Origin:new URL(page.url()).origin};
  const items=await (await api.get('/api/v1/projects')).json();
  const current=items.find((row:{name:string})=>row.name===projectName);
  const users=await (await api.get('/api/v1/users')).json();
  const person=users.find((row:{name:string})=>row.name==='Mira Muster');
  async function reserve(starts_at:string,ends_at:string,firm=false) {
    const response=await api.post('/api/v1/reservations',{headers,data:{
      project_id:current.id,user_id:person.id,quantity:1,starts_at,ends_at,
    }});
    expect(response.status(),await response.text()).toBe(201);
    const {id}=await response.json();
    if(firm) expect((await api.patch('/api/v1/reservations/'+id,{headers,data:{status:'firm'}})).status()).toBe(200);
    return id;
  }
  async function openPlanning() {
    await page.reload();
    await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
    await project(page,projectName);
    await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  }
  return {reserve,openPlanning};
}

test('Zeitraumdialog behält Eingaben bei Konflikt und setzt den Fokus bei ausgefilterter Buchung zurück',async({page})=>{
  const {reserve,openPlanning}=await planningFixture(page);
  const day=new Date(Date.now()+43*86400000).toISOString().slice(0,10);
  const next=new Date(Date.now()+50*86400000).toISOString().slice(0,10);
  const id=await reserve(day+'T08:00:00Z',day+'T11:00:00Z',true);
  await reserve(day+'T12:00:00Z',day+'T13:00:00Z',true);
  await openPlanning();
  const filter=page.getByLabel('Am Datum',{exact:true});
  await filter.fill(day);
  const row=page.getByRole('row').filter({hasText:'Mira Muster'}).first();
  const trigger=row.getByRole('button',{name:'Zeitraum ändern',exact:true});
  await trigger.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
  const start=dialog.getByLabel('Von',{exact:true});
  const end=dialog.getByLabel('Bis',{exact:true});
  const save=dialog.getByRole('button',{name:'Zeitraum speichern',exact:true});
  await expect(start).toBeFocused();
  await start.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await expect(start).toBeFocused();
  const originalStart=(await start.inputValue()).slice(11);
  const originalEnd=(await end.inputValue()).slice(11);
  await end.fill(day+'T01:00');
  await save.press('Enter');
  await expect(end).toBeFocused();
  await expect(end).toHaveAccessibleDescription(/Das Ende muss nach dem Beginn liegen/);
  await end.fill(day+'T18:00');
  await save.press('Enter');
  await expect(save).toHaveAccessibleDescription('Die Person ist in diesem Zeitraum bereits fest eingeplant.');
  await expect(end).toHaveValue(day+'T18:00');

  await start.fill(next+'T'+originalStart);
  await end.fill(next+'T'+originalEnd);
  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(filter).toHaveValue(day);
  await expect(page.getByLabel('Ressourcentyp',{exact:true})).toBeFocused();
  await expect(page.getByRole('row').filter({hasText:'Mira Muster'})).toHaveCount(1);
  await filter.fill(next);
  await expect(page.getByRole('row').filter({hasText:'Mira Muster'})).toHaveCount(1);
  const period=await (await page.request.get('/api/v1/reservations/'+id+'/period')).json();
  expect(period.starts_at).toBe(next+'T08:00:00.000000Z');
  const download=page.waitForEvent('download');
  await page.getByRole('button',{name:'Vormerkungen als CSV herunterladen',exact:true}).click();
  const csv=await readFile((await (await download).path())!,'utf8');
  expect(csv).toContain(next+'T'+originalStart+':00');
  expect(csv).not.toContain(day+'T'+originalStart+':00');

  await page.getByRole('link',{name:'Verlauf',exact:true}).click();
  const event=page.getByRole('row').filter({hasText:'Zeitraum geändert'});
  await expect(event.getByText('Mira Muster',{exact:true}).last()).toBeVisible();
  await expect(event.locator('time[datetime="'+period.starts_at+'"]')).toBeVisible();

  await page.getByRole('button',{name:'Wochenplanung',exact:true}).click();
  const week=page.getByLabel('Datum der Woche',{exact:true});
  const booking=page.locator('.week-booking').filter({hasText:projectName});
  await week.fill(day);
  await expect(booking).toHaveCount(1);
  await expect(booking).not.toContainText(originalStart);
  await week.fill(next);
  await expect(booking).toHaveCount(1);
  await expect(booking).toContainText(originalStart);
});

test('Zeitumstellung erhält einen unveränderten exakten Zeitpunkt und lehnt neue doppelte Ortszeiten ab',async({page})=>{
  const {reserve,openPlanning}=await planningFixture(page);
  const day='2041-10-27';
  const original=day+'T01:30:15.123456Z';
  const id=await reserve(original,day+'T05:00:00Z');
  await openPlanning();
  const row=page.getByRole('row').filter({hasText:'Mira Muster'}).last();
  await row.getByRole('button',{name:'Zeitraum ändern',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
  const start=dialog.getByLabel('Von',{exact:true});
  const end=dialog.getByLabel('Bis',{exact:true});
  const save=dialog.getByRole('button',{name:'Zeitraum speichern',exact:true});
  await expect(start).toHaveValue(day+'T02:30');
  await end.fill(day+'T02:45');
  await save.press('Enter');
  await expect(dialog.getByText('Diese Ortszeit kommt am Tag der Zeitumstellung zweimal vor. Wähle eine eindeutige Uhrzeit.')).toBeVisible();
  await expect(end).toBeFocused();
  await end.fill(day+'T07:00');
  await save.press('Enter');
  await expect(dialog).toBeHidden();
  const result=await (await page.request.get('/api/v1/reservations/'+id+'/period')).json();
  expect(result.starts_at).toBe(original);
  expect(result.ends_at).toBe(day+'T06:00:00.000000Z');
});

test('Lokales Jahr 10000 lässt einen unveränderten UTC-Zeitpunkt darstellbar',async({page})=>{
  const {reserve,openPlanning}=await planningFixture(page);
  const oldEnd='9999-12-31T23:59:59.999999Z';
  const id=await reserve('9999-12-30T08:00:00Z',oldEnd);
  await openPlanning();
  const row=page.getByRole('row').filter({hasText:'Mira Muster'}).last();
  await row.getByRole('button',{name:'Zeitraum ändern',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
  await expect(dialog.getByLabel('Bis',{exact:true})).toHaveValue('10000-01-01T00:59');
  await dialog.getByLabel('Von',{exact:true}).fill('9999-12-30T10:00');
  await dialog.getByRole('button',{name:'Zeitraum speichern',exact:true}).press('Enter');
  await expect(dialog).toBeHidden();
  const saved=await (await page.request.get('/api/v1/reservations/'+id+'/period')).json();
  expect(saved).toMatchObject({starts_at:'9999-12-30T09:00:00.000000Z',ends_at:oldEnd});
});
