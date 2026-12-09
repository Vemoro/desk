import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { bookProjectMovements,receiveProjectMaterials } from './core-warehouse-flow';
import { projectStageDialog } from './project-stage-dialog';
import { chooseObject,project as openProject,signIn } from './session';

type Named = {id:string;name:string};
const buyPosition='Geplantes Material';
const sellPosition='Projektservice';

function detail(page:Page,title:string) {
  return page.locator('details').filter({has:page.locator('summary').getByText(title,{exact:true})});
}

function status(page:Page,message:string) {
  return expect(page.getByRole('status').getByText(message,{exact:true})).toBeVisible();
}

async function prepareResources(page:Page,suffix:string) {
  const headers={Origin:new URL(page.url()).origin};
  async function create(path:string,data:object) {
    const response=await page.request.post('/api/v1/'+path,{headers,data});
    expect(response.status(),await response.text()).toBe(201);
    return await response.json() as Named;
  }
  const warehouse=await create('locations',{name:`Musterlager ${suffix}`});
  const person=await create('users',{
    name:`Musterplanung ${suffix}`,email:`planung-${suffix}@example.test`,password:`muster-pruefung-${suffix}`,role:'member',
  });
  const inventoryNumber=`INV-${suffix}`;
  const device=await create('items',{
    name:`Musterkoffer ${suffix}`,kind:'equipment',code:`MK-${suffix}`,inventory_number:inventoryNumber,
  });
  const supply=await create('items',{name:`Musterband ${suffix}`,kind:'consumable',code:`MB-${suffix}`});
  return {warehouse,person,equipment:{...device,label:`${device.name} (${inventoryNumber})`},consumable:{...supply,label:supply.name}};
}

type Resources = Awaited<ReturnType<typeof prepareResources>>;

function localMinute(time:number) {
  const formatter=new Intl.DateTimeFormat('sv-SE',{
    timeZone:'Europe/Berlin',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23',
  });
  return formatter.format(new Date(time)).replace(' ','T');
}

async function planResources(page:Page,project:Named,resources:Resources) {
  const now=Date.now();
  const from=localMinute(now-2*60*60_000);
  const to=localMinute(now+2*60*60_000);
  async function save(summary:string,button:string,fill:()=>Promise<void>,expected:object) {
    const form=detail(page,summary);
    if(await form.getAttribute('open')===null) await form.locator('summary').click();
    await fill();
    await form.getByLabel('Von',{exact:true}).fill(from);
    await form.getByLabel('Bis',{exact:true}).fill(to);
    const created=page.waitForResponse(response=>response.request().method()==='POST' && new URL(response.url()).pathname==='/api/v1/reservations');
    await form.getByRole('button',{name:button,exact:true}).click();
    const response=await created;
    expect(response.status(),await response.text()).toBe(201);
    const reservation=await response.json();
    expect(reservation).toMatchObject({project_id:project.id,status:'tentative',...expected});
    await status(page,summary==='Personal vormerken'?'Person vorgemerkt.':'Inventar vorgemerkt.');
    return reservation.id as string;
  }

  const person=await save('Personal vormerken','Person vormerken',async()=>{
    await detail(page,'Personal vormerken').getByLabel('Person',{exact:true}).selectOption(resources.person.id);
  },{user_id:resources.person.id,quantity:1});
  async function planInventory(item:Named,quantity:number) {
    return save('Inventar vormerken','Inventar vormerken',async()=>{
      const form=detail(page,'Inventar vormerken');
      await form.getByLabel('Artikel',{exact:true}).selectOption(item.id);
      await form.getByLabel('Lagerort',{exact:true}).selectOption(resources.warehouse.id);
      await form.getByLabel('Menge',{exact:true}).fill(String(quantity));
    },{item_id:item.id,location_id:resources.warehouse.id,quantity});
  }
  const equipment=await planInventory(resources.equipment,1);
  const consumable=await planInventory(resources.consumable,4);
  return {person,equipment,consumable};
}

async function bookResources(page:Page,resources:Resources,reservations:Awaited<ReturnType<typeof planResources>>) {
  const planning=page.locator('section').filter({has:page.getByRole('heading',{name:'Ressourcenplanung',exact:true})});
  const planned=[
    {label:resources.person.name,id:reservations.person},
    {label:resources.equipment.label,id:reservations.equipment},
    {label:resources.consumable.label,id:reservations.consumable},
  ];
  for(const entry of planned) {
    const row=planning.getByRole('row').filter({hasText:entry.label});
    await expect(row.getByText('Vorgemerkt',{exact:true})).toBeVisible();
    const path=`/api/v1/reservations/${entry.id}`;
    const updated=page.waitForResponse(response=>response.request().method()==='PATCH' && new URL(response.url()).pathname===path);
    await row.getByRole('button',{name:'Fest reservieren',exact:true}).click();
    const response=await updated;
    expect(response.status(),await response.text()).toBe(200);
    expect(await response.json()).toMatchObject({id:entry.id,status:'firm'});
    await expect(row.getByText('Fest reserviert',{exact:true})).toBeVisible();
  }
}

async function checkCalculationAndOffer(page:Page,project:Named) {
  const form=detail(page,'Position anlegen');
  await form.locator('summary').click();
  for(const [kind,name,amount] of [['buy',buyPosition,'5,00'],['sell',sellPosition,'20,00']]) {
    await form.getByLabel('Art',{exact:true}).selectOption(kind);
    await form.getByLabel('Position',{exact:true}).fill(name);
    await form.getByLabel('Menge',{exact:true}).fill('2');
    await form.getByLabel('Einzelpreis netto in Euro',{exact:true}).fill(amount);
    await form.getByRole('button',{name:'Position speichern',exact:true}).click();
    await expect(page.getByRole('cell',{name,exact:true})).toBeVisible();
    await status(page,'Position angelegt.');
  }
  const purchase=page.getByRole('row').filter({hasText:buyPosition});
  await purchase.getByText('Position bearbeiten',{exact:true}).click();
  await purchase.getByRole('spinbutton',{name:'Menge',exact:true}).fill('3');
  await purchase.getByRole('button',{name:'Position aktualisieren',exact:true}).click();
  await status(page,'Position aktualisiert.');
  await expect(purchase.getByRole('cell',{name:'15,00 €',exact:true})).toBeVisible();

  await page.getByRole('button',{name:'Angebotspositionen exportieren',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Angebotspositionen',exact:true});
  await expect(dialog.getByRole('row')).toHaveCount(2);
  await expect(dialog.getByRole('row').nth(1).getByRole('cell')).toHaveText([sellPosition,'2','20,00 €']);
  await expect(dialog.getByText(buyPosition,{exact:true})).toHaveCount(0);
  const download=page.waitForEvent('download');
  await dialog.getByRole('button',{name:'CSV herunterladen',exact:true}).click();
  const file=await download;
  expect(file.suggestedFilename()).toBe(`angebotspositionen-${project.id.slice(0,8)}.csv`);
  expect(await readFile(await file.path(),'utf8')).toBe(`\uFEFFPosition;Menge;Einzelpreis EUR\r\n"${sellPosition}";2;20,00`);
  await expect(dialog).toBeHidden();
}

async function checkControlling(page:Page,suffix:string) {
  const form=detail(page,'Ist-Kosten erfassen');
  await form.locator('summary').click();
  await form.getByLabel('Belegreferenz',{exact:true}).fill(`BEL-${suffix}`);
  await form.getByLabel('Bezeichnung',{exact:true}).fill('Musterbeleg');
  await form.getByLabel('Netto in Euro',{exact:true}).fill('8,00');
  await form.getByRole('button',{name:'Kosten speichern',exact:true}).click();
  await status(page,'Ist-Kosten gespeichert.');
  await expect(page.getByRole('row').filter({hasText:`BEL-${suffix}`})).toContainText('Musterbeleg');
  for(const [label,value] of [['Einkauf geplant','15,00 €'],['Ist-Kosten','8,00 €'],['Abweichung','-7,00 €'],['Verkauf geplant','40,00 €']]) {
    await expect(page.locator('.metric').filter({has:page.getByText(label,{exact:true})})).toContainText(value);
  }
}

async function changeStage(page:Page,stage:string) {
  await page.getByRole('button',{name:stage,exact:true}).click();
  if(stage==='Abgerechnet') await projectStageDialog(page,stage).confirm.click();
  await status(page,`Projektstatus: ${stage}.`);
}

async function createProject(page:Page,name:string,suffix:string) {
  const customer=`Musterkunde ${suffix}`;
  await page.getByRole('button',{name:'Kontakte',exact:true}).click();
  await page.getByText('Kontakt anlegen',{exact:true}).click();
  await page.getByLabel('Name',{exact:true}).fill(customer);
  await page.getByRole('button',{name:'Kontakt speichern'}).click();
  await status(page,'Kontakt angelegt.');
  await page.getByRole('button',{name:'Projekte',exact:true}).first().click();
  await page.getByText('Projekt anlegen',{exact:true}).click();
  await page.getByLabel('Projektname').fill(name);
  await chooseObject(page,page.getByLabel('Interessent'),customer);
  await page.getByRole('button',{name:'Projekt speichern'}).click();
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
  await page.waitForURL(/#projects\/[a-f0-9-]+$/);
  return {id:page.url().split('/').at(-1)!,name};
}

async function finishKanbanTask(page:Page) {
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  const open=page.getByRole('region',{name:'Offen',exact:true});
  await open.getByText('Karte hinzufügen',{exact:true}).click();
  await open.getByLabel('Kartentitel',{exact:true}).fill('Material disponieren');
  await open.getByRole('button',{name:'Karte anlegen'}).click();
  await open.getByRole('button',{name:'Material disponieren',exact:true}).click();
  const card=page.getByRole('dialog',{name:'Karte bearbeiten'});
  await card.getByRole('combobox',{name:'Verantwortlich',exact:true}).selectOption({label:'Mira Muster'});
  await card.getByRole('combobox',{name:'Status',exact:true}).selectOption('done');
  await card.getByRole('button',{name:'Karte speichern'}).click();
  const done=page.getByRole('region',{name:'Erledigt',exact:true});
  await expect(done.getByRole('button',{name:/Material disponieren/})).toContainText('Mira Muster');
}

for(const topic of ['Veranstaltungsbetreuung','Büroinstallation']) {
  test(`${topic} vom Kontakt bis zum Projektabschluss`,async({page})=>{
    await signIn(page);
    const integrations=await page.request.get('/api/v1/integrations');
    expect(integrations.ok()).toBeTruthy();
    expect(await integrations.json()).toMatchObject({haben:false,zammad:false});
    const suffix=crypto.randomUUID().slice(0,8);
    const resources=await prepareResources(page,suffix);
    await page.reload();
    const project=await createProject(page,`${topic} ${suffix}`,suffix);
    await changeStage(page,'Planung');
    await finishKanbanTask(page);

    const planning=page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true});
    const overview=page.getByRole('link',{name:'Überblick',exact:true});
    const controlling=page.getByRole('link',{name:'Controlling',exact:true});
    await planning.click();
    const reservations=await planResources(page,project,resources);
    await checkCalculationAndOffer(page,project);
    await overview.click();
    await page.getByLabel('Angebotsreferenz',{exact:true}).fill(`A-${suffix}`);
    await page.getByRole('button',{name:'Referenzen speichern',exact:true}).click();
    await status(page,'Referenzen gespeichert.');
    await changeStage(page,'Angebot');
    await changeStage(page,'Bestätigt');

    await receiveProjectMaterials(page,project,resources.warehouse,resources.equipment,resources.consumable);
    await openProject(page,project.name);
    await planning.click();
    await bookResources(page,resources,reservations);
    await overview.click();
    await changeStage(page,'In Durchführung');
    await bookProjectMovements(page,project,resources.warehouse,resources.equipment,resources.consumable,reservations);
    await openProject(page,project.name);
    await controlling.click();
    await checkControlling(page,suffix);

    await overview.click();
    await page.getByLabel('Rechnungsreferenz',{exact:true}).fill(`RE-${suffix}`);
    await page.getByRole('button',{name:'Referenzen speichern',exact:true}).click();
    await status(page,'Referenzen gespeichert.');
    await changeStage(page,'Abgerechnet');
    await page.reload();
    const projectHeader=page.locator('.project-head');
    await expect(projectHeader.getByRole('heading',{name:project.name,exact:true})).toBeVisible();
    await expect(projectHeader.getByText('Abgerechnet',{exact:true})).toBeVisible();
    await expect(page.getByLabel('Rechnungsreferenz',{exact:true})).toHaveValue(`RE-${suffix}`);
    await controlling.click();
    await expect(page.getByRole('row').filter({hasText:`BEL-${suffix}`})).toContainText('Musterbeleg');
    await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Externer Vorgang'})).toBeVisible();
  });
}
