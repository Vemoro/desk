import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { projectByName,signIn } from './session';

const headers='Aufgabe;Status;Zuständig;Termin';
const early='"\'=Montage; ""früh""";"Offen";"Mira Muster";"2028-05-16"';
const late='"Montage spät";"Offen";"Mira Muster";"2028-05-20"';
const undated='"Montage ohne Termin";"Offen";"";""';
const active='"Montage läuft";"In Arbeit";"Mira Muster";"2028-05-15"';
const otherTitle='"Abnahme";"Offen";"Mira Muster";"2028-05-14"';

async function openKanban(page:Page) {
  await page.clock.setFixedTime(new Date('2028-05-17T11:00:00Z'));
  await signIn(page);
  const target=await projectByName(page,'Büroinstallation Westflügel');
  const other=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const account=await (await page.request.get('/api/v1/me')).json() as {id:string};
  const cards=[
    {name:'Montage spät',status:'todo',due:'2028-05-20',assignee_id:account.id},
    {name:'=Montage; "früh"',status:'todo',due:'2028-05-16',assignee_id:account.id},
    {name:'Montage ohne Termin',status:'todo',due:null,assignee_id:null},
    {name:'Montage läuft',status:'doing',due:'2028-05-15',assignee_id:account.id},
    {name:'Abnahme',status:'todo',due:'2028-05-14',assignee_id:account.id},
  ].map((card,index)=>({...card,id:'target-'+index,project_id:target.id,kanban_position:index}));
  await page.route('**/api/v1/tasks/kanban',route=>route.fulfill({json:[...cards,
    {...cards[0],id:'other',name:'Montage Fremdprojekt',project_id:other.id},
  ]}));
  await page.goto('/#projects/'+target.id+'/tasks');
  await page.reload();
  const board=page.getByRole('region',{name:'Kanban',exact:true});
  await expect(board.getByRole('button',{name:/Montage spät/})).toBeVisible();
  await expect(board.locator('.task-card')).toHaveCount(5);
  return page.getByRole('button',{name:'Sichtbare Aufgaben als CSV herunterladen',exact:true});
}

async function expectCsv(page:Page,trigger:()=>Promise<void>,rows:string[]) {
  const pending=page.waitForEvent('download');
  await trigger();
  const file=await pending;
  expect(file.suggestedFilename()).toBe('kanban-aufgaben.csv');
  expect(await readFile(await file.path(),'utf8')).toBe('\uFEFF'+[headers,...rows].join('\r\n'));
}

test('Kanban-CSV übernimmt Kartensortierung und kombinierte Filter',async({page})=>{
  const button=await openKanban(page);
  await expect(button).toBeEnabled({timeout:4000});
  await expectCsv(page,()=>button.press('Enter'),[late,early,undated,otherTitle,active]);
  await page.getByLabel('Aufgaben sortieren').selectOption('due');
  await expectCsv(page,()=>button.click(),[otherTitle,early,late,undated,active]);
  const search=page.getByRole('searchbox',{name:'Aufgaben suchen'});
  await search.fill('Montage');
  await page.getByLabel('Aufgaben anzeigen').selectOption('me');
  await page.getByLabel('Aufgabentermine filtern').selectOption('overdue');
  await expectCsv(page,()=>button.click(),[early,active]);
  await search.fill('keine passenden Aufgaben');
  await expect(button).toBeDisabled();
});

test.describe('Kanban-CSV am Smartphone',()=>{
  test.use({viewport:{width:390,height:844},hasTouch:true});

  test('lädt die sichtbaren Aufgaben per Touch herunter',async({page})=>{
    const button=await openKanban(page);
    await page.getByLabel('Aufgaben anzeigen').selectOption('unassigned');
    await expectCsv(page,()=>button.tap(),[undated]);
  });
});
