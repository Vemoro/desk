import { expect,test } from '@playwright/test';
import { projectByName,signIn } from './session';

for(const [projectName,position] of [
  ['Veranstaltungsbetreuung im Kulturhaus','Betreuung · Musterposition'],
  ['Büroinstallation Westflügel','Montage · Musterposition'],
]) {
  test(`Kalkulationsverlauf zeigt Änderung und Löschung für ${projectName}`,async({page})=>{
    await signIn(page);
    const project=await projectByName(page,projectName);
    const headers={Origin:new URL(page.url()).origin};
    const created=await page.request.post('/api/v1/lines',{headers,data:{
      project_id:project.id,kind:'sell',name:position,quantity:2,unit_cents:12995,
    }});
    expect(created.status(),await created.text()).toBe(201);
    const line=await created.json() as {id:string};
    const change=await page.request.patch('/api/v1/lines/'+line.id,{headers,data:{quantity:3,unit_cents:12495}});
    expect(change.status(),await change.text()).toBe(200);
    const removed=await page.request.delete('/api/v1/lines/'+line.id,{headers});
    expect(removed.status(),await removed.text()).toBe(200);

    await page.goto('/#projects/'+project.id+'/history');
    const changedRow=page.getByRole('row').filter({hasText:'Kalkulationsposition geändert'}).filter({hasText:position});
    await expect(changedRow).toContainText('Vorher Verkauf');
    await expect(changedRow).toContainText(/2 × 129,95\s*€ netto/);
    await expect(changedRow).toContainText('Jetzt Verkauf');
    await expect(changedRow).toContainText(/3 × 124,95\s*€ netto/);
    const removedRow=page.getByRole('row').filter({hasText:'Kalkulationsposition entfernt'}).filter({hasText:position});
    await expect(removedRow).toContainText(/3 × 124,95\s*€ netto/);
    await expect(removedRow).toContainText('Mira Muster');
  });
}
