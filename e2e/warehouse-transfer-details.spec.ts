import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const locations=[{id:'haupt',name:'Hauptlager'},{id:'aussen',name:'Außenlager'}];
const common={created_at:'2028-05-17T10:00:00Z',item_id:'adapter',quantity:4,actor_id:'koordination'};
const firstOut={...common,id:'1d216cca-7b00-4a63-b9e0-21183786b1ae',transfer_id:'umlagerung-1',
  action:'transfer_out',location_id:'haupt',transfer_location_id:'aussen'};
const firstIn={...common,id:'2d216cca-7b00-4a63-b9e0-21183786b1ae',transfer_id:'umlagerung-1',
  action:'transfer_in',location_id:'aussen',transfer_location_id:'haupt'};
const secondOut={...firstOut,id:'3d216cca-7b00-4a63-b9e0-21183786b1ae',transfer_id:'umlagerung-2'};
const secondIn={...firstIn,id:'4d216cca-7b00-4a63-b9e0-21183786b1ae',transfer_id:'umlagerung-2'};
const rows=[firstIn,firstOut,secondIn,secondOut];
const action='Umlagerung ansehen';
const title='Umlagerung zur Lagerbewegung';

async function open(page:Page,movements=rows,member=false) {
  await page.route('**/api/v1/items?*',route=>route.fulfill({json:[
    {id:'adapter',name:'Montageadapter',kind:'consumable',code:'M-204'},
  ]}));
  await page.route('**/api/v1/locations?*',route=>route.fulfill({json:locations}));
  await page.route('**/api/v1/users',route=>route.fulfill({json:[{id:'koordination',name:'Mira Muster'}]}));
  await page.route('**/api/v1/movements?*',route=>route.fulfill({json:movements}));
  await signIn(page,member?'noah@example.test':undefined);
  if(member) expect(await (await page.request.get('/api/v1/me')).json()).toMatchObject({role:'member'});
  await page.goto('/#warehouse');
  return page.locator('section').filter({has:page.getByRole('heading',{name:'Lagerbewegungen',exact:true})});
}

function rowFor(page:Page,movement:{id:string}) {
  return page.getByRole('row').filter({has:page.locator('#bewegung-'+movement.id)});
}

test('Nach einem Journalfehler zeigt die Wiederholung beide Buchungen einer Umlagerung',async({page})=>{
  await page.route('**/api/v1/movements?*',route=>route.fulfill({json:rows}));
  await signIn(page);
  await page.route('**/api/v1/movements?*',route=>route.fulfill({status:503}),{times:1});
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true}).click();
  await expect(page.getByText('Lagerbewegungen konnten nicht vollständig geladen werden.',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Lagerbewegungen erneut laden',exact:true}).click();
  await rowFor(page,firstIn).getByRole('button',{name:action,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  await expect(dialog.getByRole('region',{name:'Abgang',exact:true})).toContainText(firstOut.id);
  await expect(dialog.getByRole('region',{name:'Zugang',exact:true})).toContainText(firstIn.id);
});

test('Umlagerungsdialog verbindet Abgang und Zugang über die sichtbare Seitengrenze',async({page})=>{
  const filler=Array.from({length:49},(_,index)=>({
    ...common,id:`weiterer-musterwareneingang-${index}`,action:'receive',location_id:'haupt',
  }));
  const panel=await open(page,[...filler,firstOut,firstIn]);
  const pager=panel.getByRole('navigation',{name:'Seiten der Lagerbewegungen'});
  await expect(pager).toContainText('Bewegungen 1–50 von 51');
  await expect(rowFor(page,firstIn)).toHaveCount(0);
  await rowFor(page,firstOut).getByRole('button',{name:action,exact:true}).click();
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  await expect(dialog.getByRole('region',{name:'Abgang',exact:true})).toContainText(firstOut.id);
  await expect(dialog.getByRole('region',{name:'Zugang',exact:true})).toContainText(firstIn.id);
});
async function csv(page:Page,trigger:()=>Promise<void>) {
  const pending=page.waitForEvent('download');
  await trigger();
  return readFile((await (await pending).path())!,'utf8');
}

test('Umlagerungsdialog paart beide Richtungen per Vorgang und erhält Filter und CSV',async({page})=>{
  const panel=await open(page);
  const location=panel.getByLabel('Lagerort filtern',{exact:true});
  const kind=panel.getByLabel('Bewegungsart filtern',{exact:true});
  await location.selectOption('aussen');
  await kind.selectOption('transfer_in');
  const incoming=rowFor(page,firstIn).getByRole('button',{name:action,exact:true});
  const download=panel.getByRole('button',{name:'CSV herunterladen',exact:true});
  await expect(rowFor(page,firstOut)).toHaveCount(0);
  const before=await csv(page,()=>download.click());
  const requests:string[]=[];
  page.on('request',request=>{if(new URL(request.url()).pathname.startsWith('/api/v1/')) requests.push(request.method());});

  await incoming.press('Enter');
  const dialog=page.getByRole('dialog',{name:title,exact:true});
  await expect(dialog).toContainText('Montageadapter');
  await expect(dialog).toContainText('Mira Muster');
  await expect(dialog).toContainText('17.05.2028, 12:00');
  for(const [direction,place,id] of [
    ['Abgang','Hauptlager',firstOut.id],['Zugang','Außenlager',firstIn.id],
  ]) {
    const movement=dialog.getByRole('region',{name:direction,exact:true});
    await expect(movement).toContainText(place);
    await expect(movement).toContainText(id);
  }
  await expect(dialog).not.toContainText(secondOut.id);
  await expect(dialog).not.toContainText(secondIn.id);
  const summary=await dialog.innerText();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(incoming).toBeFocused();
  await expect(location).toHaveValue('aussen');
  await expect(kind).toHaveValue('transfer_in');
  await expect(panel.getByRole('status')).toHaveText('2 von 4 Bewegungen');
  expect(await csv(page,()=>download.click())).toBe(before);

  await location.selectOption('haupt');
  await kind.selectOption('transfer_out');
  const outgoing=rowFor(page,firstOut).getByRole('button',{name:action,exact:true});
  await outgoing.click();
  expect(await dialog.innerText()).toBe(summary);
  await dialog.getByRole('button',{name:'Schließen',exact:true}).click();
  await expect(outgoing).toBeFocused();
  expect(requests).toEqual([]);
});

for (const [label,movements] of [
  ['fehlender',[firstIn,secondIn,secondOut]],
  ['mehrdeutiger',[...rows,{...firstOut,id:'5d216cca-7b00-4a63-b9e0-21183786b1ae'}]],
] as const) {
  test(`Umlagerungsdialog bei ${label} Gegenbuchung`,async({page})=>{
    await open(page,[...movements]);
    await rowFor(page,firstIn).getByRole('button',{name:action,exact:true}).click();
    const dialog=page.getByRole('dialog',{name:title,exact:true});
    await expect(dialog).toContainText('Die Gegenbuchung ist in den geladenen Lagerbewegungen nicht eindeutig verfügbar.');
    await expect(dialog).toContainText(firstIn.id);
    await expect(dialog).not.toContainText(firstOut.id);
    await expect(dialog).not.toContainText(secondOut.id);
  });
}

test.describe('Umlagerung per Touch als Mitarbeitende',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true});

  test('Dialog lässt sich öffnen und gibt den Fokus zurück',async({page})=>{
    await page.addInitScript(()=>localStorage.setItem('desk-theme','dark'));
    await open(page,rows,true);
    const trigger=rowFor(page,secondIn).getByRole('button',{name:action,exact:true});
    await trigger.tap();
    const dialog=page.getByRole('dialog',{name:title,exact:true});
    await expect(dialog).toContainText(secondOut.id);
    await expect(dialog).toContainText(secondIn.id);
    await dialog.getByRole('button',{name:'Schließen',exact:true}).tap();
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
  });
});
