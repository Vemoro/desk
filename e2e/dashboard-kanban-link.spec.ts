import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const doubleTitle='Lieferung prüfen';
const firstProject='Montage im Musterbüro';
const cardPath='#projects/office-a/tasks/task-b';
const taskRoute='**/api/v1/tasks/kanban';

async function mockTasks(page:Page) {
  const projects=[
    {id:'office-a',name:firstProject,stage:'confirmed'},
    {id:'office-b',name:'Werkstatt im Musterbüro',stage:'planning'},
  ];
  const tasks=[
    {id:'task-a',project_id:'office-a',name:doubleTitle,status:'todo',due:'2028-05-17',description:'Wareneingang A',kanban_position:1},
    {id:'task-b',project_id:'office-a',name:doubleTitle,status:'review',due:'2028-05-18',description:'Wareneingang B',kanban_position:1},
    {id:'task-undated',project_id:'office-a',name:'Übergabe terminieren',status:'review',due:null,description:'',kanban_position:2},
    {id:'task-foreign',project_id:'office-b',name:'Andere Werkstattaufgabe',status:'doing',due:'2028-05-19',description:'',kanban_position:1},
  ];
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:projects}));
  await page.route(taskRoute,route=>route.fulfill({json:tasks}));
  return tasks;
}

function dates(page:Page) {
  return page.getByRole('combobox',{name:'Aufgabentermine filtern'});
}

function target(page:Page,id='task-b') {
  return page.locator(`[data-task-id="${id}"]`);
}

test('Eine gleichnamige Aufgabe öffnet ihre konkrete Karte, auch nach Neuladen',async({page})=>{
  await mockTasks(page);
  await signIn(page);
  const links=page.getByRole('link',{name:doubleTitle,exact:true});
  await expect(links.first()).toHaveAttribute('href','#projects/office-a/tasks/task-a');
  await expect(links.last()).toHaveAttribute('href',cardPath);
  const writes:string[]=[];
  page.on('request',request=>{
    if(request.url().includes('/api/v1/') && request.method()!=='GET') writes.push(request.method());
  });
  await links.last().press('Enter');
  await expect(target(page)).toBeFocused();
  await expect(target(page)).toHaveAttribute('aria-current','true');
  await expect(target(page)).toBeInViewport();
  await page.reload();
  await expect(target(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Karte bearbeiten'});
  await expect(dialog.getByLabel('Beschreibung')).toHaveValue('Wareneingang B');
  await page.keyboard.press('Escape');
  await expect(target(page)).toBeFocused();
  expect(writes).toEqual([]);

  await page.goBack();
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  await page.getByRole('row').filter({hasText:'18.05.2028'}).getByRole('button',{name:firstProject}).click();
  await expect(page).toHaveURL(/#projects\/office-a$/);
  await page.getByRole('link',{name:'Kanban',exact:true}).click();
  await expect(page).toHaveURL(/#projects\/office-a\/tasks$/);
  await expect(page.locator('[data-task-id][aria-current]')).toHaveCount(0);
});

test('Ein unangemeldet geöffneter Kartenlink bleibt nach der Anmeldung aktiv',async({page})=>{
  await mockTasks(page);
  await page.goto('/'+cardPath);
  await page.getByLabel('E-Mail').fill('mira@example.test');
  await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await expect(target(page)).toBeFocused();
  await expect(page).toHaveURL(/#projects\/office-a\/tasks\/task-b$/);
});

test('Zurück innerhalb des Boards schließt die Bearbeitung der vorherigen Karte',async({page})=>{
  await mockTasks(page);
  await signIn(page);
  const first=target(page,'task-a');
  await page.getByRole('link',{name:doubleTitle,exact:true}).first().click();
  await expect(first).toBeFocused();
  await page.evaluate(hash=>{location.hash=hash;},cardPath);
  await expect(target(page)).toBeFocused();
  await page.keyboard.press('Enter');
  const editor=page.getByRole('dialog',{name:'Karte bearbeiten'});
  await expect(editor.getByLabel('Beschreibung')).toHaveValue('Wareneingang B');
  await page.goBack();
  await expect(editor).toHaveCount(0);
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute('aria-current','true');
});

test('Zurück zu einem Kartenlink schließt die überlagernde Checklisten-Auswahl',async({page})=>{
  await mockTasks(page);
  await signIn(page);
  const first=target(page,'task-a');
  await page.getByRole('link',{name:doubleTitle,exact:true}).first().click();
  await expect(first).toBeFocused();
  await page.evaluate(hash=>{location.hash=hash;},cardPath);
  await expect(target(page)).toBeFocused();
  await page.getByRole('button',{name:'Aufgaben übernehmen',exact:true}).click();
  const checklist=page.getByRole('dialog',{name:'Aufgaben übernehmen'});
  await expect(checklist).toBeVisible();
  await page.goBack();
  await expect(checklist).toHaveCount(0);
  await expect(first).toBeFocused();
});

test('Zurück zu einem Kartenlink schließt die globale Suche',async({page})=>{
  await mockTasks(page);
  await signIn(page);
  const first=target(page,'task-a');
  await page.getByRole('link',{name:doubleTitle,exact:true}).first().click();
  await expect(first).toBeFocused();
  await page.evaluate(hash=>{location.hash=hash;},cardPath);
  await expect(target(page)).toBeFocused();
  await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
  const search=page.getByRole('dialog',{name:'Desk durchsuchen'});
  await expect(search).toBeVisible();
  await page.goBack();
  await expect(search).toHaveCount(0);
  await expect(first).toBeFocused();
});

test('Ein Kartenlink setzt Filter nur zurück, wenn sie das Ziel ausblenden',async({page})=>{
  await mockTasks(page);
  await signIn(page);
  await page.getByRole('link',{name:doubleTitle,exact:true}).first().click();
  const search=page.getByRole('searchbox',{name:'Aufgaben suchen'});
  const sort=page.getByRole('combobox',{name:'Aufgaben sortieren'});
  await search.fill('Lieferung');
  await sort.selectOption('due');
  await page.evaluate(hash=>{location.hash=hash;},cardPath);
  await expect(target(page)).toBeFocused();
  await expect(search).toHaveValue('Lieferung');
  await expect(sort).toHaveValue('due');

  await search.fill('Übergabe');
  await expect(target(page)).toHaveCount(0);
  await expect(search).toBeFocused();
  await page.evaluate(()=>{location.hash='#projects/office-a/tasks/task-a';});
  await expect(target(page,'task-a')).toBeFocused();
  await expect(search).toHaveValue('');
  await expect(sort).toHaveValue('due');

  await search.fill('Übergabe');
  await expect(target(page,'task-a')).toHaveCount(0);
  await search.fill('');
  await expect(target(page,'task-a')).toBeVisible();
  await expect(search).toBeFocused();
});

test('Eine Datenaktualisierung lässt den Fokus in der Schnellerfassung',async({page})=>{
  const tasks=await mockTasks(page);
  const added={...tasks[0],id:'task-new',name:'Materialliste aktualisieren',kanban_position:2};
  await page.route('**/api/v1/tasks',route=>{
    expect(route.request().method()).toBe('POST');
    tasks.push(added);
    return route.fulfill({status:201,json:added});
  });
  await signIn(page);
  await page.getByRole('link',{name:doubleTitle,exact:true}).last().click();
  await expect(target(page)).toBeFocused();
  const open=page.getByRole('region',{name:'Offen',exact:true});
  await open.getByText('Karte hinzufügen',{exact:true}).click();
  const name=open.getByLabel('Kartentitel');
  await name.fill(added.name);
  await name.press('Enter');
  await expect(target(page,added.id)).toBeVisible();
  await expect(name).toBeFocused();
});

for(const id of ['task-foreign','task-missing']) {
  test(`Eine nicht verfügbare Karte lässt das richtige Kanban nutzbar (${id})`,async({page})=>{
    await mockTasks(page);
    await signIn(page);
    await page.getByRole('link',{name:doubleTitle,exact:true}).first().click();
    const search=page.getByRole('searchbox',{name:'Aufgaben suchen'});
    await search.fill('Übergabe');
    await page.evaluate(hash=>{location.hash=hash;},`#projects/office-a/tasks/${id}`);
    await expect(page.getByRole('heading',{name:firstProject,exact:true})).toBeVisible();
    await expect(page.getByRole('status').filter({hasText:'Diese Kanban-Karte ist in diesem Projekt nicht verfügbar.'})).toBeVisible();
    await expect(page.getByRole('region',{name:'Kanban',exact:true})).toBeFocused();
    await expect(search).toHaveValue('Übergabe');
    await expect(target(page,id)).toHaveCount(0);
    await expect(target(page,'task-undated')).toBeVisible();
  });
}

test.describe('Kartenlink am Smartphone',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true});

  test('Ohne Termin führt per Touch in die sichtbare Spalte der Karte',async({page})=>{
    await mockTasks(page);
    await signIn(page);
    await dates(page).selectOption('undated');
    await page.getByRole('link',{name:'Übergabe terminieren'}).tap();
    const card=target(page,'task-undated');
    await expect(card).toBeFocused();
    const article=page.locator('[data-kanban-card="task-undated"]');
    await expect(article).toBeInViewport({ratio:1});
    await expect(article.getByRole('button',{name:'Verschieben'})).toBeInViewport({ratio:1});
    await expect(card).toHaveAttribute('aria-current','true');
  });
});
