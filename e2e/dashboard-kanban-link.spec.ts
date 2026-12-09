import { expect,test } from '@playwright/test';
import { signIn } from './session';

test('Fällige gleichnamige Aufgaben öffnen das Kanban des richtigen Projekts',async({page})=>{
  const projects=[
    {id:'office-a',name:'Montage im Musterbüro',stage:'confirmed'},
    {id:'office-b',name:'Werkstatt im Musterbüro',stage:'planning'},
  ];
  const taskName='Werkzeug bereitlegen';
  const tasks=[
    {id:'task-a',project_id:'office-a',name:taskName,status:'todo',due:'2028-05-17',description:'',kanban_position:0},
    {id:'task-b',project_id:'office-b',name:taskName,status:'doing',due:'2028-05-18',description:'',kanban_position:0,assignee_id:'mira'},
    {id:'task-missing',project_id:'missing',name:'Aufgabe ohne Projekt',status:'todo',due:'2028-05-16',description:'',kanban_position:0},
  ];
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:projects}));
  await page.route('**/api/v1/tasks/kanban',route=>route.fulfill({json:tasks}));
  await page.route('**/api/v1/users',route=>route.fulfill({json:[{id:'mira',name:'Mira Muster'}]}));
  await signIn(page);
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Fällige Aufgaben',exact:true})});
  const rows=panel.getByRole('row').filter({has:page.getByRole('cell')});
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Montage im Musterbüro');
  await expect(rows.last()).toContainText('18.05.2028');
  await expect(rows.last()).toContainText('Mira Muster');
  await expect(panel.getByText('Aufgabe ohne Projekt')).toHaveCount(0);

  const first=rows.first().getByRole('link',{name:taskName,exact:true});
  const second=rows.last().getByRole('link',{name:taskName,exact:true});
  await expect(first).toHaveAttribute('href','#projects/office-a/tasks');
  await expect(second).toHaveAttribute('href','#projects/office-b/tasks');
  await second.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#projects\/office-b\/tasks$/);
  await expect(page.getByRole('heading',{name:'Werkstatt im Musterbüro',exact:true})).toBeVisible();
  await expect(page.getByRole('link',{name:'Kanban',exact:true})).toHaveAttribute('aria-current','page');
  await page.reload();
  await expect(page.getByRole('link',{name:'Kanban',exact:true})).toHaveAttribute('aria-current','page');

  await page.goBack();
  await expect(panel).toBeVisible();
  await rows.last().getByRole('button',{name:'Werkstatt im Musterbüro',exact:true}).click();
  await expect(page).toHaveURL(/#projects\/office-b$/);
  await expect(page.getByRole('link',{name:'Überblick',exact:true})).toHaveAttribute('aria-current','page');
});
