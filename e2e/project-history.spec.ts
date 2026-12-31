import { expect, test } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { project, signIn } from './session';

test('Der Projektverlauf zeigt den neuen Status und die ausgelöste Freigabe',async({page})=>{
  await signIn(page);
  const origin=new URL(page.url()).origin;
  const headers={Origin:origin};
  const contact=await page.request.post('/api/v1/contacts',{headers,data:{name:'Muster Verlauf'}});
  expect(contact.status()).toBe(201);
  const name=`Musterverlauf ${crypto.randomUUID().slice(0,8)}`;
  const created=await page.request.post('/api/v1/projects',{headers,data:{name,contact_id:(await contact.json()).id}});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  const projectPath='/api/v1/projects/'+id;
  const startsAt='2033-02-17T08:00:00.000Z';
  const endsAt='2033-02-17T10:00:00.000Z';
  const booking=await page.request.post('/api/v1/reservations',{headers,data:{
    project_id:id,user_id:(await (await page.request.get('/api/v1/me')).json()).id,quantity:1,
    starts_at:startsAt,ends_at:endsAt,
  }});
  expect(booking.status()).toBe(201);
  const {id:bookingId}=await booking.json();
  async function activeBooking() {
    const response=await page.request.get('/api/v1/planning/reservations',{params:{from:startsAt,to:endsAt}});
    expect(response.ok()).toBeTruthy();
    return (await response.json()).find((reservation:{id:string})=>reservation.id===bookingId);
  }
  const patches:unknown[]=[];
  page.on('request',request=>{
    if(request.method()==='PATCH' && new URL(request.url()).pathname===projectPath+'/stage')
      patches.push(request.postDataJSON());
  });
  await page.reload();
  await project(page,name);
  const views=page.getByRole('navigation',{name:'Projektansichten'});
  const history=views.getByRole('link',{name:'Verlauf'});
  await expect(history).toBeVisible();
  await history.click();
  await expect(page.getByText('Noch keine Einträge.')).toBeVisible();
  await views.getByRole('link',{name:'Überblick'}).click();
  const trigger=page.getByRole('button',{name:'Abgesagt',exact:true});
  const {dialog,cancel,confirm}=projectStageDialog(page,'Abgesagt');
  await trigger.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAccessibleDescription(new RegExp(name));
  await expect(dialog).toHaveAccessibleDescription(/offene(?:n)? Reservierungen/i);
  await expect(dialog).toHaveAccessibleDescription(/bereits ausgegeben\w* Gerät/i);
  await expect(dialog).toHaveAccessibleDescription(/Rückgabe|zurück(?:gegeben|geben)/i);
  await expect(cancel).toBeFocused();
  expect(patches).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();

  await trigger.click();
  await cancel.click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator('.project-head').getByText('Anfrage',{exact:true})).toBeVisible();
  expect(await activeBooking()).toMatchObject({status:'tentative'});
  await history.click();
  await expect(page.getByText('Noch keine Einträge.')).toBeVisible();
  expect(patches).toEqual([]);

  await views.getByRole('link',{name:'Überblick'}).click();
  await trigger.click();
  await confirm.click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('Projektstatus: Abgesagt.')).toBeVisible();
  await expect(page.locator('.project-head').getByText('Abgesagt',{exact:true})).toBeVisible();
  expect(patches).toEqual([{stage:'cancelled',expected_stage:'inquiry'}]);
  expect(await activeBooking()).toBeUndefined();
  await views.getByRole('link',{name:'Verlauf'}).click();
  const rows=page.getByRole('table').getByRole('row');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(1)).toContainText('Freigegeben');
  await expect(rows.nth(1)).toContainText('Mira Muster · Automatische Freigabe');
  await expect(rows.nth(2)).toContainText('Anfrage → Abgesagt');
  await project(page,'Veranstaltungsbetreuung im Kulturhaus');
  await views.getByRole('link',{name:'Verlauf'}).click();
  await expect(page.getByRole('table')).toContainText('Angebot → Bestätigt');
  await expect(page.getByRole('table')).not.toContainText('Anfrage → Abgesagt');
  await page.setViewportSize({width:390,height:844});
  await expect(views.getByRole('link',{name:'Verlauf'})).toBeVisible();
  await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth)).toBe(390);
});
