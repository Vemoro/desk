import { expect,test } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { signIn } from './session';

test('Ein veralteter Absagedialog zeigt den aktualisierten Projektstatus',async({page,browser})=>{
  await page.setViewportSize({width:390,height:900});
  await signIn(page);
  const origin=new URL(page.url()).origin;
  const headers={Origin:origin};
  const contacts=await page.request.get('/api/v1/contacts');
  expect(contacts.ok()).toBeTruthy();
  const created=await page.request.post('/api/v1/projects',{headers,data:{
    name:'Muster Absage nach Bestätigung',contact_id:(await contacts.json())[0].id,offer_ref:'ANG-MUSTER',
  }});
  expect(created.status()).toBe(201);
  const {id}=await created.json();
  const stagePath='/api/v1/projects/'+id+'/stage';
  for(const stage of ['planning','offered']) {
    expect((await page.request.patch(stagePath,{headers,data:{stage}})).ok()).toBeTruthy();
  }
  await page.goto('/#projects/'+id);
  await page.reload();
  const cancelProject=page.getByRole('button',{name:'Abgesagt',exact:true});
  await cancelProject.press('Enter');
  const {dialog,confirm,cancel}=projectStageDialog(page,'Abgesagt');
  await expect(cancel).toBeFocused();
  const other=await browser.newPage({baseURL:origin});
  try {
    await signIn(other,'noah@example.test');
    expect((await other.request.patch(stagePath,{headers,data:{stage:'confirmed'}})).ok()).toBeTruthy();

    await page.keyboard.press('Tab');
    await expect(confirm).toBeFocused();
    const response=page.waitForResponse(result=>result.request().method()==='PATCH' &&
      new URL(result.url()).pathname===stagePath);
    await page.keyboard.press('Enter');
    const rejected=await response;
    expect(rejected.status()).toBe(409);
    expect(rejected.request().postDataJSON()).toEqual({stage:'cancelled',expected_stage:'offered'});
    await expect(dialog.getByRole('alert')).toContainText('Bestätigt');
    await expect(confirm).toBeDisabled();
    const close=dialog.getByRole('button',{name:'Schließen',exact:true});
    await expect(close).toBeFocused();
    await close.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(cancelProject).toBeFocused();
    await expect(page.getByRole('button',{name:'In Durchführung',exact:true})).toBeVisible();

    await page.keyboard.press('Enter');
    await expect(cancel).toBeFocused();
    const fresh=page.waitForResponse(result=>result.request().method()==='PATCH' &&
      new URL(result.url()).pathname===stagePath);
    await confirm.press('Enter');
    const accepted=await fresh;
    expect(accepted.status()).toBe(200);
    expect(accepted.request().postDataJSON()).toEqual({stage:'cancelled',expected_stage:'confirmed'});
    await expect(page.getByRole('status')).toHaveText('Projektstatus: Abgesagt.');
  } finally { await other.close(); }
});
