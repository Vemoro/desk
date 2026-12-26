import { expect, test, type Page } from '@playwright/test';
import { kanbanTaskResponse, projectResponse } from '../src/server/contracts';
import { signIn } from './session';

async function openTasks(page:Page) {
  await page.clock.install({time:new Date('2028-05-17T21:59:00Z')});
  await page.clock.pauseAt(new Date('2028-05-17T21:59:20Z'));
  await signIn(page);
  const me=await (await page.request.get('/api/v1/me')).json();
  const projects=projectResponse.array().parse(await (await page.request.get('/api/v1/projects?limit=100')).json());
  const active=projects.filter(project=>!['complete','cancelled'].includes(project.stage));
  expect(active.length).toBeGreaterThanOrEqual(2);
  const closed={...active[0],id:'98000000-0000-4000-8000-000000000001',stage:'complete'};
  const cancelled={...active[0],id:'98000000-0000-4000-8000-000000000002',stage:'cancelled'};
  const task=(number:number,name:string,day:string|null,assignee_id:string|null, project_id=active[number%2].id,status='todo')=>({
    id:`99000000-0000-4000-8000-${String(number).padStart(12,'0')}`,name,project_id,status,assignee_id,
    due:day && `2028-05-${day}T00:00:00.000Z`,description:'',kanban_position:number,
  });
  const sequence=(start:number,length:number,day:string)=>Array.from({length},(_,index)=>{
    const number=start+index;
    return task(number,`Montageaufgabe ${String(number).padStart(2,'0')}`,day,null);
  });
  const tasks=kanbanTaskResponse.array().parse([
    ...sequence(1,23,'17'), ...sequence(24,9,'18'),
    task(33,'Abnahme terminieren',null,me.id),
    task(34,'Technikübergabe terminieren',null,null),
    task(35,'Bereits erledigt',null,me.id,active[0].id,'done'),
    task(36,'Projekt abgerechnet',null,null,closed.id),
    task(37,'Projekt abgesagt',null,null,cancelled.id),
  ].reverse());
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[...projects,closed,cancelled]}));
  await page.route('**/api/v1/tasks/kanban',route=>route.fulfill({json:tasks}));
  await page.reload();
  const panel=page.locator('section.panel').filter({has:page.getByRole('combobox',{name:'Aufgabentermine filtern'})});
  const period=panel.getByRole('combobox',{name:'Aufgabentermine filtern'});
  await period.selectOption('today');
  return {panel,period,assignee:panel.getByRole('combobox',{name:'Aufgaben anzeigen'}),
    status:panel.getByRole('status'), links:panel.getByRole('link'),
    next:panel.getByRole('button',{name:'Weiter'}), previous:panel.getByRole('button',{name:'Zurück'})};
}

test('Die Übersicht blättert durch sämtliche Aufgaben des gewählten Zeitraums',async({page})=>{
  const {status,links,next,previous,assignee}=await openTasks(page);
  const taskNames=Array.from({length:23},(_,index)=>`Montageaufgabe ${String(index+1).padStart(2,'0')}`);
  await expect(status).toHaveText('1–10 von 23 Aufgaben angezeigt');
  await expect(links).toHaveText(taskNames.slice(0,10));
  await expect(previous).toBeDisabled();
  await next.press('Enter');
  await expect(status).toHaveText('11–20 von 23 Aufgaben angezeigt');
  await expect(links).toHaveText(taskNames.slice(10,20));
  await next.press('Enter');
  await expect(status).toHaveText('21–23 von 23 Aufgaben angezeigt');
  await expect(links).toHaveText(taskNames.slice(20));
  await expect(next).toBeDisabled();
  await expect(next).toBeFocused();
  await next.press('Space');
  await expect(links).toHaveText(taskNames.slice(20));
  await previous.click();
  await previous.press('Enter');
  await expect(previous).toBeFocused();
  await expect(previous).toBeDisabled();
  await expect(links.first()).toHaveAttribute('href',/#projects\/[^/]+\/tasks\/[^/]+$/);
  await next.click();
  await assignee.selectOption('unassigned');
  await expect(status).toHaveText('1–10 von 23 Aufgaben angezeigt');
});

test('Nur offene Aufgaben aktiver Projekte erscheinen unter Ohne Termin',async({page})=>{
  const {panel,period,assignee,links,status,next}=await openTasks(page);
  await period.selectOption('undated');
  await expect(panel.getByRole('heading',{name:'Offene Aufgaben ohne Termin'})).toBeVisible();
  await expect(links).toHaveText(['Abnahme terminieren','Technikübergabe terminieren']);
  await expect(status).toHaveText('1–2 von 2 Aufgaben angezeigt');
  for(const name of ['Abnahme terminieren','Technikübergabe terminieren']) {
    await expect(panel.getByRole('row').filter({hasText:name}).getByRole('cell').last()).toHaveText('–');
  }
  await expect(next).toHaveCount(0);
  await assignee.selectOption('me');
  await expect(links).toHaveText(['Abnahme terminieren']);
  await expect(status).toHaveText('1 von 1 Aufgabe angezeigt');
  await assignee.selectOption('unassigned');
  await expect(links).toHaveText(['Technikübergabe terminieren']);
  await period.selectOption('all');
  await assignee.selectOption('me');
  await expect(status).toHaveText('Keine offenen Aufgaben mit Termin für diese Zuständigkeit.');
});

for (const focus of ['Seitenaktion','Aufgabenzeile'] as const) {
  test(`Beim Tageswechsel kehrt der Fokus von der entfallenden ${focus} zum Terminfilter zurück`,async({page})=>{
    const {status,links,next,period}=await openTasks(page);
    await next.press('Enter');
    await expect(status).toHaveText('11–20 von 23 Aufgaben angezeigt');
    if(focus==='Aufgabenzeile') await links.first().focus();
    await page.clock.fastForward(45_000);
    await expect(status).toHaveText('1–9 von 9 Aufgaben angezeigt');
    await expect(links.first()).toHaveText('Montageaufgabe 24');
    await expect(next).toHaveCount(0);
    await expect(period).toBeFocused();
  });
}

test.describe('Aufgabenseiten auf dem Smartphone',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true});

  test('Weiter und Zurück funktionieren per Touch',async({page})=>{
    const {status,next,previous}=await openTasks(page);
    await next.tap();
    await expect(status).toHaveText('11–20 von 23 Aufgaben angezeigt');
    await previous.tap();
    await expect(status).toHaveText('1–10 von 23 Aufgaben angezeigt');
  });
});
