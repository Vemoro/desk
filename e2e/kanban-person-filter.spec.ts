import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const teamName='Toni Beispiel';
const blockedName='Robin Altbestand';
const assigneeFilter=(page:Page)=>page.getByRole('combobox',{name:'Aufgaben anzeigen',exact:true});
const board=(page:Page)=>page.getByRole('region',{name:'Kanban',exact:true});
const titles=(page:Page)=>board(page).locator('.task-card strong');
const download=(page:Page)=>page.getByRole('button',{name:'Sichtbare Aufgaben als CSV herunterladen',exact:true});
const projectUrl=(id:string)=>'/#projects/'+id+'/tasks';

async function setup(page:Page) {
  await signIn(page);
  const headers={Origin:new URL(page.url()).origin};
  const contacts=await (await page.request.get('/api/v1/contacts')).json() as {id:string}[];
  const account=await (await page.request.get('/api/v1/me')).json() as {id:string};
  const suffix=crypto.randomUUID().slice(0,8);
  async function add(path:string,data:object) {
    const response=await page.request.post('/api/v1/'+path,{headers,data});
    expect(response.status(),await response.text()).toBe(201);
    return await response.json() as {id:string};
  }
  const addUser=(name:string,key:string)=>add('users',{name,email:key+'-'+suffix+'@example.test',password:process.env.DESK_DEMO_PASSWORD,role:'member'});
  const [first,second,blocked]=await Promise.all([
    addUser(teamName,'toni-a'),addUser(teamName,'toni-b'),addUser(blockedName,'robin'),
  ]);
  const project=await add('projects',{name:'Muster Übergabe '+suffix,contact_id:contacts[0].id});
  const other=await add('projects',{name:'Muster Folgeauftrag '+suffix,contact_id:contacts[0].id});
  const cards=[
    {name:'Montage spät',assignee_id:first.id,due:'2028-05-16'},
    {name:'Montage früh',assignee_id:first.id,due:'2028-05-15'},
    {name:'Abnahme',assignee_id:first.id,due:'2028-05-14'},
    {name:'Montage für Toni B',assignee_id:second.id,due:'2028-05-15'},
    {name:'Offene Rückfrage',assignee_id:blocked.id,due:null,status:'doing'},
    {name:'Unzugeteilt',assignee_id:null,due:null},
    {name:'Fremdes Projekt',assignee_id:account.id,due:'2028-05-15',project_id:other.id},
  ];
  for(const card of cards) await add('tasks',{status:'todo',project_id:project.id,...card});
  const block=await page.request.patch('/api/v1/users/'+blocked.id+'/access',{headers,data:{blocked:true}});
  expect(block.status(),await block.text()).toBe(200);
  return {first,second,blocked,project,other,account};
}

async function open(page:Page,id:string) {
  await page.clock.setFixedTime(new Date('2028-05-17T11:00:00Z'));
  await page.goto(projectUrl(id));
  await page.reload();
  await expect(board(page).getByRole('button',{name:/Montage spät/})).toBeVisible();
}

test('Kanban filtert Karten und CSV nach einem eindeutigen Teamkonto',async({page})=>{
  const {first,second,blocked,project,other,account}=await setup(page);
  await open(page,project.id);
  const filter=assigneeFilter(page);
  await expect(filter.locator('option[value="'+first.id+'"]')).toHaveCount(1,{timeout:4000});
  const sameNames=await filter.getByRole('option',{name:new RegExp(teamName)}).allTextContents();
  expect(sameNames).toHaveLength(2);
  expect(new Set(sameNames).size).toBe(2);
  await expect(filter.getByRole('option',{name:/Robin Altbestand.*gesperrt/i})).toHaveCount(1);
  await expect(filter.locator('option[value="'+account.id+'"]')).toHaveCount(0);
  await filter.press('Home');
  for(let step=0;step<3;step++) await filter.press('ArrowDown');
  await expect(filter).toHaveValue(blocked.id);
  await expect(titles(page)).toHaveText(['Offene Rückfrage']);
  await filter.selectOption(first.id);
  await expect(titles(page)).toHaveText(['Montage spät','Montage früh','Abnahme']);
  await expect(board(page).getByRole('button',{name:'Verschieben',exact:true})).toHaveCount(0);
  await page.getByRole('searchbox',{name:'Aufgaben suchen'}).fill('Montage');
  await page.getByLabel('Aufgabentermine filtern').selectOption('overdue');
  await page.getByLabel('Aufgaben sortieren').selectOption('due');
  await expect(titles(page)).toHaveText(['Montage früh','Montage spät']);
  await expect(page.getByRole('status').filter({hasText:/^2 Aufgaben$/})).toBeVisible();
  const next=page.waitForEvent('download');
  await download(page).press('Enter');
  const csv=await next;
  expect(await readFile(await csv.path(),'utf8')).toBe([
    '\uFEFFAufgabe;Status;Zuständig;Termin',
    '"Montage früh";"Offen";"Toni Beispiel";"2028-05-15"',
    '"Montage spät";"Offen";"Toni Beispiel";"2028-05-16"',
  ].join('\r\n'));
  await page.getByRole('searchbox',{name:'Aufgaben suchen'}).fill('Ohne Treffer');
  await expect(download(page)).toBeDisabled();
  await page.getByRole('button',{name:'Filter zurücksetzen',exact:true}).press('Enter');
  await expect(filter).toHaveValue('all');
  await filter.selectOption(second.id);
  await page.goto(projectUrl(other.id));
  await expect(filter).toHaveValue('all');
  await expect(titles(page)).toHaveText(['Fremdes Projekt']);
});

test('Neuzuordnung der letzten Karte erhält den Personenfilter und seinen Fokus',async({page})=>{
  const {first,second,project}=await setup(page);
  await open(page,project.id);
  const filter=assigneeFilter(page);
  await filter.selectOption(second.id);
  const label=await filter.locator('option:checked').textContent();
  await board(page).getByRole('button',{name:/Montage für Toni B/}).press('Enter');
  const dialog=page.getByRole('dialog',{name:'Karte bearbeiten'});
  await dialog.getByRole('combobox',{name:'Verantwortlich'}).selectOption(first.id);
  await dialog.getByRole('button',{name:'Karte speichern'}).click();
  await expect(filter).toBeFocused();
  await expect(filter).toHaveValue(second.id);
  await expect(filter.locator('option:checked')).toHaveText(label!);
  await expect(page.getByText('Keine Aufgaben für diesen Filter.')).toBeVisible();
  await expect(download(page)).toBeDisabled();

  const todo=board(page).getByRole('region',{name:'Offen',exact:true});
  await todo.getByText('Karte hinzufügen',{exact:true}).click();
  const title=todo.getByRole('textbox',{name:'Kartentitel'});
  await title.fill('Neue Karte ohne Zuordnung');
  await title.press('Enter');
  await expect(todo.getByText('Die Karte erscheint unter „Alle“ oder „Ohne Zuständigkeit“.')).toBeVisible();
  await expect(title).toBeFocused();
  await expect(filter).toHaveValue(second.id);
  await filter.selectOption('unassigned');
  await expect(titles(page)).toHaveText(['Unzugeteilt','Neue Karte ohne Zuordnung']);
});

test('Mitarbeit kann einen Personenfilter auf schmalem Bildschirm bedienen',async({page,browser})=>{
  const {second,project}=await setup(page);
  const mobile=await browser.newPage({viewport:{width:320,height:844},hasTouch:true,locale:'de-DE'});
  try {
    await signIn(mobile,'noah@example.test');
    await open(mobile,project.id);
    const filter=assigneeFilter(mobile);
    await filter.tap();
    await expect(filter).toBeFocused();
    await filter.selectOption(second.id);
    await expect(titles(mobile)).toHaveText(['Montage für Toni B']);
    expect(await mobile.evaluate(()=>document.documentElement.scrollWidth)).toBe(320);
    await expect(download(mobile)).toBeEnabled();
  } finally { await mobile.close(); }
});
