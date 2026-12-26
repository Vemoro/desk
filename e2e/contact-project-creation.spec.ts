import { expect,test,type Page } from '@playwright/test';
import { holdRoute,settleResponse,signIn } from './session';

const projectsPath='**/api/v1/projects';
const projectsRegion='Zugehörige Projekte';
const pending='Der letzte Vorgang kann bereits gespeichert sein.';

function contactProjects(page:Page) {
  return page.getByRole('region',{name:projectsRegion,exact:true});
}

async function contacts(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
  await navigation.getByRole('button',{name:'Kontakte',exact:true}).click();
}

async function openContact(page:Page,name:string,email?:string) {
  const list=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
  if(email) await list.getByRole('row').filter({hasText:email}).getByRole('button',{name,exact:true}).click();
  else await list.getByRole('button',{name,exact:true}).click();
}

async function newProject(page:Page,name:string) {
  const region=contactProjects(page);
  await region.getByText('Neues Projekt',{exact:true}).press('Enter');
  await region.getByLabel('Projektname',{exact:true}).fill(name);
  return region.getByRole('button',{name:'Projekt speichern',exact:true});
}

async function storedProjects(page:Page,name:string) {
  const response=await page.request.get('/api/v1/projects?limit=200');
  expect(response.ok()).toBe(true);
  return (await response.json() as {id:string;contact_id:string;name:string;stage:string;due:string;notes:string}[])
    .filter(project=>project.name===name);
}

async function addContact(page:Page,name:string,email:string) {
  const response=await page.request.post('/api/v1/contacts',{
    headers:{Origin:new URL(page.url()).origin},data:{name,email},
  });
  expect(response.status(),await response.text()).toBe(201);
  return (await response.json() as {id:string}).id;
}

test('Erstes Projekt gehört trotz Namensgleichheit zum geöffneten Kontakt',async({page})=>{
  await signIn(page);
  const name='Muster Dienstleistung';
  const email='planung@muster-dienstleistung.example.test';
  const intended=await addContact(page,name,email);
  await addContact(page,name,'lager@muster-dienstleistung.example.test');
  await page.reload();
  await contacts(page);
  await openContact(page,name,email);
  const region=contactProjects(page);
  await expect(region.getByText('Diesem Kontakt sind noch keine Projekte zugeordnet.')).toBeVisible();
  const project='Muster Erstprojekt';
  const submit=await newProject(page,project);
  await expect(region.getByText(email,{exact:false})).toBeVisible();
  await region.getByLabel('Termin',{exact:true}).fill('2029-01-15');
  await region.getByLabel('Notiz',{exact:true}).fill('Zugang mit dem Musterteam besprechen.');
  await submit.press('Enter');
  const result=region.getByRole('button',{name:'Neues Projekt öffnen',exact:true});
  await expect(result).toBeFocused();
  const saved=await storedProjects(page,project);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({contact_id:intended,stage:'inquiry',notes:'Zugang mit dem Musterteam besprechen.'});
  expect(saved[0].due).toMatch(/^2029-01-15/);

  await region.getByText('Neues Projekt',{exact:true}).press('Enter');
  await expect(region.getByLabel('Projektname',{exact:true})).toBeEmpty();
  await expect(region.getByLabel('Termin',{exact:true})).toBeEmpty();
  await expect(region.getByLabel('Notiz',{exact:true})).toBeEmpty();
  await region.getByRole('button',{name:'Schließen',exact:true}).press('Enter');
  await result.press('Enter');
  await expect(page.getByRole('heading',{name:project,exact:true})).toBeVisible();
});

test('Verspätete Projektbestätigung bleibt beim ursprünglichen Kontakt',async({page})=>{
  await signIn(page);
  await contacts(page);
  await openContact(page,'Kontor West');
  const held=holdRoute();
  await page.route(projectsPath,held.resolve);
  const submit=await newProject(page,'Muster Projekt mit später Antwort');
  await submit.click();
  const request=await held.request;
  const accepted=await request.fetch();
  expect(accepted.status()).toBe(201);
  await openContact(page,'Kulturhaus am Park');
  await settleResponse(page,request,await accepted.json(),201);
  await expect(contactProjects(page).getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toHaveCount(0);
  await expect(page.getByRole('region',{name:'Kulturhaus am Park',exact:true})).toBeVisible();
  await expect(page.getByText('Projekt angelegt.',{exact:true})).toHaveCount(0);
});

test('Verlorene Projektantwort lässt sich nur beim ursprünglichen Kontakt erneut klären',async({page})=>{
  await signIn(page);
  await contacts(page);
  await openContact(page,'Kontor West');
  const calls:{key:string;input:unknown}[]=[];
  await page.route(projectsPath,async route=>{
    calls.push({key:route.request().headers()['idempotency-key'],input:route.request().postDataJSON()});
    const response=await route.fetch();
    expect(response.status()).toBe(201);
    if(calls.length===1) await route.abort('failed');
    else await route.fulfill({response});
  });
  const name='Muster Projekt trotz verlorener Antwort';
  const submit=await newProject(page,name);
  await submit.click();
  await expect(contactProjects(page).getByText(pending,{exact:false})).toBeVisible();
  await openContact(page,'Kulturhaus am Park');
  await expect(contactProjects(page).getByText(pending,{exact:false})).toHaveCount(0);
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page,'noah@example.test');
  await contacts(page);
  await openContact(page,'Kontor West');
  await expect(contactProjects(page).getByText(pending,{exact:false})).toHaveCount(0);
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  await signIn(page);
  await contacts(page);
  await openContact(page,'Kontor West');
  await expect(contactProjects(page).getByLabel('Projektname',{exact:true})).toHaveValue(name);
  await contactProjects(page).getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true}).click();
  await expect(contactProjects(page).getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toBeVisible();
  expect(calls).toHaveLength(2);
  expect(calls[0].key).toBeTruthy();
  expect(calls[1]).toEqual(calls[0]);
  expect(await storedProjects(page,name)).toHaveLength(1);
});

test.describe('Projektanlage per Touch',()=>{
  test.use({hasTouch:true,viewport:{width:375,height:812}});

  test('Schließen und Anlegen erhalten Kontaktentwurf und Projektfilter',async({page})=>{
    await signIn(page);
    await contacts(page,true);
    await openContact(page,'Kontor West');
    const region=contactProjects(page);
    const detail=page.getByRole('region',{name:'Kontor West',exact:true});
    const note=detail.getByLabel('Notiz',{exact:true});
    await expect(note).toHaveCount(1);
    await note.fill('Entwurf der Kontaktnotiz');
    await region.getByLabel('Projektnamen suchen').fill('Ausblendender Filter');
    await region.getByLabel('Projektstatus filtern').selectOption('closed');

    const entry=region.getByText('Neues Projekt',{exact:true});
    await entry.tap();
    await region.getByRole('button',{name:'Schließen',exact:true}).tap();
    await expect(region.getByLabel('Projektname',{exact:true})).toHaveCount(0);
    await expect(note).toHaveCount(1);
    await expect(entry).toBeFocused();
    expect(await storedProjects(page,'Muster Touch-Projekt')).toEqual([]);

    await entry.tap();
    await region.getByLabel('Projektname',{exact:true}).fill('Muster Touch-Projekt');
    await region.getByRole('button',{name:'Projekt speichern',exact:true}).tap();
    await expect(region.getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toBeVisible();
    await expect(note).toHaveValue('Entwurf der Kontaktnotiz');
    await expect(region.getByLabel('Projektnamen suchen')).toHaveValue('Ausblendender Filter');
    await expect(region.getByLabel('Projektstatus filtern')).toHaveValue('closed');
    await expect(region.getByRole('button',{name:'Muster Touch-Projekt',exact:true})).toHaveCount(0);
  });
});

test('Nach Rückkehr zum Kontakt erscheint die noch laufende Projektbestätigung',async({page})=>{
  await signIn(page);
  await contacts(page);
  await openContact(page,'Kontor West');
  const held=holdRoute();
  await page.route(projectsPath,held.resolve);
  const submit=await newProject(page,'Muster Rückkehr zum Kontakt');
  await submit.click();
  const request=await held.request;
  const accepted=await request.fetch();
  expect(accepted.status()).toBe(201);
  await openContact(page,'Kulturhaus am Park');
  await openContact(page,'Kontor West');
  const region=contactProjects(page);
  await settleResponse(page,request,await accepted.json(),201);
  await expect(region.getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toBeVisible();
  expect(await storedProjects(page,'Muster Rückkehr zum Kontakt')).toHaveLength(1);
});

test('Bestätigtes Projekt lässt sich nach fehlgeschlagenem Listenabruf laden',async({page})=>{
  await signIn(page);
  await contacts(page);
  await openContact(page,'Kontor West');
  const project='Muster Projekt nach Ladefehler';
  const submit=await newProject(page,project);
  await page.route('**/api/v1/projects?*',route=>route.fulfill({status:503,json:{message:'Liste derzeit nicht verfügbar'}}));
  await submit.click();
  const region=contactProjects(page);
  await expect(region.getByRole('status')).toContainText('Projekt angelegt.');
  await expect(region.getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toHaveCount(0);
  await page.unroute('**/api/v1/projects?*');
  await region.getByRole('button',{name:'Projektliste aktualisieren',exact:true}).click();
  await region.getByRole('button',{name:'Neues Projekt öffnen',exact:true}).click();
  await expect(page.getByRole('heading',{name:project,exact:true})).toBeVisible();
  expect(await storedProjects(page,project)).toHaveLength(1);
});
