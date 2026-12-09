import { expect,test,type Page } from '@playwright/test';
import { project,signIn } from './session';

const customerId='a7145872-5136-4e42-93fd-14ef9c7e8080';
const origin='https://haben.example.test';
const offerUrl=origin+'/angebote/b98acd8e-1db2-4c0f-bfa7-786da9a9cef4';
const confirmedPositions=[{description:'Projektservice',quantity:8000,unit:'Std.',unitPrice:6500,taxRate:1900}];
const ready={
  state:'ready',customerId,taxTreatment:'regulaer',origin,url:null,
  retryBlocker:null,customerOriginProblem:null,confirmedPositions:confirmedPositions.slice(0,0),
};

test.afterEach(async({page})=>{
  await page.unrouteAll({behavior:'wait'});
});

async function openPreview(page:Page) {
  await project(page,'Büroinstallation Westflügel');
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  await page.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).click();
  return page.getByRole('dialog',{name:'Angebotspositionen',exact:true});
}

test('Bestätigt Einheiten und Steuersätze und findet einen unklaren Vorgang wieder',async({page})=>{
  let state={...ready};
  let attempts=0;
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/contacts?*',async route=>{
    const response=await route.fetch();
    const contacts=await response.json() as {name:string;haben_id?:string}[];
    await route.fulfill({response,json:contacts.map(contact=>contact.name==='Kontor West'
      ? {...contact,haben_id:customerId} : contact)});
  });
  await page.route('**/api/v1/projects/*/haben-offer-draft',async route=>{
    if(route.request().method()==='GET') return route.fulfill({json:state});
    attempts++;
    expect(route.request().postDataJSON()).toEqual({
      customerId,origin,taxTreatment:'regulaer',
      positions:[{name:'Projektservice',quantity:8,unit_cents:6500,unit:'Std.',taxRate:1900}],
    });
    state={...ready,state:'pending',confirmedPositions};
    await route.fulfill({status:502,json:{error:'Haben hat keine eindeutige Antwort geliefert.'}});
  });
  await page.route('**/api/v1/projects/*/haben-offer-draft/retry',async route=>{
    expect(route.request().postDataJSON()).toEqual({});
    await route.fulfill({status:201,json:{...state,state:'linked',url:offerUrl}});
  });
  await signIn(page);
  const dialog=await openPreview(page);
  await expect(dialog.getByText('Kontor West',{exact:true})).toBeVisible();
  const create=dialog.getByRole('button',{name:'Entwurf in Haben anlegen'});
  await create.click();
  await expect(dialog.getByLabel('Einheit',{exact:true})).toBeFocused();
  expect(attempts).toBe(0);
  await page.keyboard.type('Std.');
  await page.keyboard.press('Tab');
  const rate=dialog.getByRole('combobox',{name:'Steuersatz'});
  await expect(rate).toBeFocused();
  await rate.selectOption('1900');
  await create.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('keine eindeutige Antwort');
  await expect(create).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'CSV herunterladen'})).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading',{name:'Büroinstallation Westflügel'})).toBeVisible();
  await page.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).click();
  await expect(dialog.getByText('8 Std.',{exact:true})).toBeVisible();
  await dialog.getByRole('button',{name:'Übergabe erneut versuchen'}).click();
  await expect(dialog.getByRole('link',{name:'Angebot in Haben öffnen'})).toHaveAttribute('href',offerUrl);
  expect(attempts).toBe(1);
});

for (const scenario of [
  {state:'pending', retryBlocker:'notConfigured', haben:false, hint:'Haben ist derzeit nicht eingerichtet.'},
  {state:'review', retryBlocker:'notConfigured', haben:false, hint:'Haben ist derzeit nicht eingerichtet.'},
  {state:'linked', retryBlocker:'differentOrigin', haben:true, hint:'Die konfigurierte Haben-Adresse wurde geändert.'},
]) {
  test(`Zeigt die gespeicherte Haben-Übergabe bei ${scenario.state} und ${scenario.retryBlocker}`,async({page})=>{
    await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:scenario.haben,zammad:false}}));
    const writes:string[]=[];
    await page.route('**/api/v1/projects/*/haben-offer-draft**',route=>{
      if (route.request().method()!=='GET') writes.push(route.request().method());
      return route.fulfill({json:{...ready,state:scenario.state,retryBlocker:scenario.retryBlocker,confirmedPositions}});
    });
    await signIn(page);
    const dialog=await openPreview(page);
    const transfer=dialog.getByRole('region',{name:'Haben-Angebotsentwurf'});
    await expect(transfer.getByText(scenario.hint,{exact:false})).toBeVisible();
    await expect(transfer.getByText('8 Std.',{exact:true})).toBeVisible();
    await expect(transfer.getByRole('link')).toHaveCount(0);
    await expect(transfer.getByRole('button')).toHaveCount(0);
    await expect(dialog.getByRole('button',{name:'CSV herunterladen'})).toBeVisible();
    expect(writes).toEqual([]);
  });
}

test('Erklärt die fremde Kontaktzuordnung in der Vorschau und erhält die CSV',async({page})=>{
  const reason='Diese Kontaktzuordnung gehört zu einer anderen Haben-Adresse.';
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/projects/*/haben-offer-draft',route=>{
    expect(route.request().method()).toBe('GET');
    return route.fulfill({json:{...ready,customerOriginProblem:reason}});
  });
  await signIn(page);
  const dialog=await openPreview(page);
  await expect(dialog.getByText(reason,{exact:true})).toBeVisible();
  await expect(dialog.getByRole('button',{name:'Entwurf in Haben anlegen'})).toHaveCount(0);
  await expect(dialog.getByRole('button',{name:'CSV herunterladen'})).toBeVisible();
});

test('Zeigt die fremde Angebotsadresse am Formular auf dem Smartphone',async({page})=>{
  const id=crypto.randomUUID();
  const message='Dieses Angebot gehört zu einer anderen Haben-Adresse. Stelle die ursprüngliche Haben-Verbindung wieder her.';
  await page.setViewportSize({width:375,height:812});
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/projects/*/haben-offer',route=>{
    expect(route.request().method()).toBe('POST');
    expect(route.request().postDataJSON()).toEqual({id});
    return route.fulfill({status:409,json:{error:message}});
  });
  await signIn(page);
  await page.getByRole('button',{name:'Menü',exact:true}).click();
  await project(page,'Büroinstallation Westflügel');
  await page.locator('summary').getByText('Haben-Angebot',{exact:true}).click();
  const submit=page.getByRole('button',{name:'Angebot abgleichen',exact:true});
  const form=page.locator('form').filter({has:submit});
  const input=form.getByLabel('Haben-Angebots-ID');
  await input.fill(id);
  await page.keyboard.press('Tab');
  await expect(submit).toBeFocused();
  await submit.evaluate(button=>{
    button.scrollIntoView({block:'end'});
    window.scrollBy(0,4);
  });
  await page.keyboard.press('Enter');
  const alert=form.getByRole('alert');
  await expect(alert).toHaveText(message);
  await expect(alert).toBeInViewport({ratio:1});
  await expect(submit).toBeInViewport({ratio:0.99});
  await expect(submit).toBeFocused();
  await expect(submit).toHaveAccessibleDescription(message);
  await expect(input).toHaveValue(id);
});
