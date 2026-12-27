import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const contacts=[
  {id:'a',name:'Muster Service',email:'anfrage@example.test',phone:'030 555-0180'},
  {id:'b',name:'Muster Service',email:'planung@example.test',phone:'030 555-0190'},
  {id:'c',name:'Muster Atelier',email:'atelier@example.test',phone:''},
  {id:'d',name:'Muster Büro',email:'buero@example.test',phone:''},
];
const projects=[
  {id:'1',contact_id:'b',name:'Montage',stage:'planning'},
  {id:'2',contact_id:'b',name:'Einweisung',stage:'complete'},
  {id:'3',contact_id:'c',name:'Ausstellung',stage:'cancelled'},
  {id:'4',contact_id:'d',name:'Büroumbau',stage:'complete'},
];

async function open(page:Page) {
  await signIn(page);
  await page.goto('/#contacts');
  return page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
}

async function seed(page:Page) {
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:contacts}));
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:projects}));
}

test('Projektbezug kombiniert Suche und CSV und erhält den Kontaktentwurf',async({page})=>{
  await seed(page);
  const panel=await open(page);
  const relation=panel.getByLabel('Projektbezug',{exact:true});
  const search=panel.getByRole('searchbox',{name:'Kontakte suchen'});
  const emails=panel.locator('tbody td:nth-child(2)');
  const download=panel.getByRole('button',{name:'Sichtbare Kontakte als CSV herunterladen'});
  await expect(relation).toHaveValue('all');
  await expect(emails).toHaveCount(4);
  await relation.focus();
  await relation.press('ArrowDown');
  await expect(emails).toHaveText(['anfrage@example.test']);
  await panel.getByRole('button',{name:'Muster Service',exact:true}).click();
  const detail=page.getByRole('region',{name:'Muster Service',exact:true});
  const note=detail.getByRole('textbox',{name:'Notiz',exact:true});
  await note.fill('Entwurf für die Projektanfrage');
  const writes:string[]=[];
  page.on('request',request=>{
    if(new URL(request.url()).pathname.startsWith('/api/v1/')&&request.method()!=='GET') writes.push(request.method());
  });

  await relation.selectOption('open');
  await search.fill('Muster Service');
  await expect(emails).toHaveText(['planung@example.test']);
  await search.fill('030 555-019');
  await expect(emails).toHaveText(['planung@example.test']);
  await expect(note).toHaveValue('Entwurf für die Projektanfrage');
  await relation.selectOption('closed');
  await expect(download).toBeDisabled();
  await expect(panel.getByText('Keine Kontakte entsprechen den gewählten Filtern.')).toBeVisible();
  await panel.getByRole('button',{name:'Filter zurücksetzen',exact:true}).press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toBeEmpty();
  await expect(relation).toHaveValue('all');
  await expect(emails).toHaveCount(4);

  await relation.selectOption('closed');
  await expect(emails).toHaveText(['atelier@example.test','buero@example.test']);
  await search.fill('buero@');
  await expect(emails).toHaveText(['buero@example.test']);
  const pending=page.waitForEvent('download');
  await download.press('Enter');
  const file=await pending;
  expect(file.suggestedFilename()).toBe('kontakte.csv');
  expect(await readFile((await file.path())!,'utf8')).toBe(
    '\uFEFFName;E-Mail;Telefon\r\n"Muster Büro";"buero@example.test";""',
  );
  await expect(note).toHaveValue('Entwurf für die Projektanfrage');
  expect(writes).toEqual([]);
});

test('Eine Projektanlage aktualisiert die Treffer und lässt den Kontakt geöffnet',async({page})=>{
  await signIn(page);
  const response=await page.request.post('/api/v1/contacts',{
    headers:{Origin:new URL(page.url()).origin},
    data:{name:'Muster Projektfilter',email:'projektfilter@example.test'},
  });
  expect(response.status(),await response.text()).toBe(201);
  await page.reload();
  await page.goto('/#contacts');
  const panel=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
  const relation=panel.getByLabel('Projektbezug',{exact:true});
  await panel.getByRole('searchbox',{name:'Kontakte suchen'}).fill('projektfilter@example.test');
  await relation.selectOption('none');
  const contact=panel.getByRole('button',{name:'Muster Projektfilter',exact:true});
  await contact.click();
  const detail=page.getByRole('region',{name:'Muster Projektfilter',exact:true});
  const assigned=detail.getByRole('region',{name:'Zugehörige Projekte',exact:true});
  await assigned.getByText('Neues Projekt',{exact:true}).press('Enter');
  await assigned.getByLabel('Projektname',{exact:true}).fill('Muster Erstauftrag');
  await assigned.getByRole('button',{name:'Projekt speichern',exact:true}).press('Enter');
  await expect(assigned.getByRole('button',{name:'Neues Projekt öffnen',exact:true})).toBeVisible();
  await expect(contact).toHaveCount(0);
  await expect(relation).toHaveValue('none');
  await expect(detail).toBeVisible();
  await relation.selectOption('open');
  await expect(contact).toBeVisible();
  await expect(detail).toBeVisible();
});

test.describe('Kontaktfilter am Smartphone',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true});

  test('Projektbezug und Reset bleiben erreichbar',async({page})=>{
    await seed(page);
    const panel=await open(page);
    const relation=panel.getByLabel('Projektbezug',{exact:true});
    await relation.scrollIntoViewIfNeeded();
    await expect(relation).toBeInViewport({ratio:1});
    await relation.tap();
    await relation.selectOption('none');
    await panel.getByRole('searchbox',{name:'Kontakte suchen'}).fill('planung@');
    await panel.getByRole('button',{name:'Filter zurücksetzen',exact:true}).tap();
    await expect(relation).toHaveValue('all');
    await expect(panel.locator('tbody tr')).toHaveCount(4);
  });
});
