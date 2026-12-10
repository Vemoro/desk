import { expect, test, type Locator, type Page } from '@playwright/test';
import { projectStageDialog } from './project-stage-dialog';
import { project, signIn } from './session';

async function setupReturns(page:Page,suffix=crypto.randomUUID().slice(0,8)) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  async function write(path:string,data:object,method='POST'):Promise<{id:string}> {
    const response=await page.request.fetch('/api/v1/'+path,{method,headers,data});
    expect(response.ok(),method+' '+path+': '+await response.text()).toBeTruthy();
    return response.json();
  }

  const contact=await write('contacts',{name:'Muster Veranstaltungsservice'});
  const location=await write('locations',{name:'Musterlager '+suffix});
  async function createProject(label:string,running=true) {
    const name=label+' '+suffix;
    const {id}=await write('projects',{name,contact_id:contact.id,offer_ref:'ANG-'+suffix});
    if(running) {
      for(const stage of ['planning','offered','confirmed','running']) {
        await write('projects/'+id+'/stage',{stage},'PATCH');
      }
    }
    return {id,name};
  }
  const event=await createProject('Muster Veranstaltungsbetreuung');
  const cancellation=await createProject('Muster Nebenveranstaltung');
  const empty=await createProject('Muster Anfrage',false);
  const period={starts_at:new Date(Date.now()-600_000).toISOString(),ends_at:new Date(Date.now()+3_600_000).toISOString()};
  async function issue(projectId:string,name:string,quantity:number,returned=0) {
    const item=await write('items',{name,kind:'equipment',code:`${suffix}-${name}`});
    await write('movements',{action:'receive',item_id:item.id,location_id:location.id,quantity});
    const reservation=await write('reservations',{...period,project_id:projectId,item_id:item.id,location_id:location.id,quantity});
    await write('reservations/'+reservation.id,{status:'firm'},'PATCH');
    await write('movements',{action:'issue',reservation_id:reservation.id,quantity});
    if(returned) await write('movements',{action:'return',reservation_id:reservation.id,quantity:returned});
    return reservation.id;
  }

  const first=await issue(event.id,'Muster Funkgerät',2);
  const second=await issue(event.id,'Muster Ersatzfunkgerät',3,1);
  await issue(event.id,'Muster Headset',2,2);
  await issue(cancellation.id,'Muster Ladegerät',1);
  const supply=await write('items',{name:'Muster Klebeband',kind:'consumable',code:`${suffix}-KB`});
  const person=await (await page.request.get('/api/v1/me')).json();
  await write('reservations',{...period,project_id:event.id,item_id:supply.id,location_id:location.id,quantity:3});
  await write('reservations',{...period,project_id:event.id,user_id:person.id,quantity:1});
  await page.reload();
  return {event,cancellation,empty,first,second};
}

function billing(page:Page) {
  return page.locator('section').filter({has:page.getByRole('heading',{name:'Auftrag und Abrechnung',exact:true})});
}

async function tabTo(page:Page,control:Locator) {
  for(let tab=0;tab<20 && !(await control.evaluate(element=>element===document.activeElement));tab++) {
    await page.keyboard.press('Tab');
  }
  await expect(control).toBeFocused();
}

test('Projektüberblick zeigt offene Geräterückgaben bis zur vollständigen Rückgabe',async({page})=>{
  const {event,cancellation,empty,first,second}=await setupReturns(page);
  const panel=billing(page);
  const hint=panel.getByText(/^\d+ Gerät(?:e)? zurückzugeben$/);
  const resources=panel.getByRole('link',{name:'Ressourcen & Kalkulation öffnen',exact:true});
  await project(page,empty.name);
  await expect(hint).toHaveCount(0);
  await expect(resources).toHaveCount(0);

  await project(page,event.name);
  await expect(hint).toHaveText('4 Geräte zurückzugeben',{timeout:5000});
  await expect(panel.getByText(/Nur offene Geräteausgaben/)).toBeVisible();
  const complete=panel.getByRole('button',{name:'Abgerechnet',exact:true});
  await expect(complete).toBeDisabled();

  await expect(resources).toHaveAttribute('href',`#projects/${event.id}/planning`);
  await page.getByRole('link',{name:'Verlauf',exact:true}).focus();
  await tabTo(page,resources);
  await expect(resources).toHaveCSS('outline-style','solid');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading',{name:event.name,exact:true})).toBeVisible();
  const open=page.getByRole('checkbox',{name:'Nur offene Geräteausgaben',exact:true});
  await page.getByLabel('Am Datum').focus();
  await tabTo(page,open);
  await page.keyboard.press('Space');
  const reservations=page.locator('section').filter({has:page.getByRole('heading',{name:'Ressourcenplanung',exact:true})});
  await expect(reservations.locator('tbody tr')).toHaveCount(2);
  for(const name of ['Muster Funkgerät','Muster Ersatzfunkgerät']) {
    await expect(reservations.getByRole('row').filter({hasText:name}).locator('td[data-label="Noch ausgegeben"]')).toHaveText('2');
  }

  await page.getByRole('link',{name:'Überblick',exact:true}).click();
  await panel.getByLabel('Rechnungsreferenz').fill('RE-292');
  await expect(complete).toBeDisabled();
  await panel.getByRole('button',{name:'Referenzen speichern',exact:true}).click();
  await expect(complete).toBeEnabled();
  await complete.click();
  await projectStageDialog(page,'Abgerechnet').confirm.click();
  await expect(page.getByRole('status').getByText('Projektstatus: Abgerechnet.')).toBeVisible();
  await expect(hint).toHaveText('4 Geräte zurückzugeben');

  await project(page,cancellation.name);
  await expect(hint).toHaveText('1 Gerät zurückzugeben');
  await panel.getByRole('button',{name:'Abgesagt',exact:true}).click();
  await projectStageDialog(page,'Abgesagt').confirm.click();
  await expect(page.getByRole('status').getByText('Projektstatus: Abgesagt.')).toBeVisible();
  await project(page,cancellation.name);
  await expect(hint).toHaveText('1 Gerät zurückzugeben');

  async function returnInWarehouse(reservation:string,quantity:number) {
    await page.getByRole('button',{name:'Projektlager',exact:true}).click();
    await page.getByText('Ausgabe, Rückgabe oder Verbrauch',{exact:true}).click();
    const submit=page.getByRole('button',{name:'Bewegung buchen',exact:true});
    const form=page.locator('form').filter({has:submit});
    await form.getByLabel('Bewegungsart').selectOption('return');
    await form.getByLabel('Projektreservierung').selectOption(reservation);
    await form.getByLabel('Menge',{exact:true}).fill(String(quantity));
    await submit.click();
    await expect(page.getByRole('status').getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
    await project(page,event.name);
  }
  await returnInWarehouse(first,2);
  await expect(hint).toHaveText('2 Geräte zurückzugeben');
  await returnInWarehouse(second,1);
  await expect(hint).toHaveText('1 Gerät zurückzugeben');
  await returnInWarehouse(second,1);
  await expect(hint).toHaveCount(0);
  await expect(resources).toHaveCount(0);
});
