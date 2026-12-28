import { readFile } from 'node:fs/promises';
import { expect,test,type Locator,type Page } from '@playwright/test';
import { signIn } from './session';

const headers='Projekt;Kontakt;Status;Termin';
const contactName='Müller; "Muster"\nService';
const projectName='=Werkstatt Z';
const earlyCsv='"\'=Werkstatt Z";"Müller; ""Muster""\nService";"Bestätigt";"2028-05-17"';
const lateCsv='"Werkstatt A";"Müller; ""Muster""\nService";"Planung";"2028-05-18"';
const weekCsv='"Werkstatt Wochenfrist";"Müller; ""Muster""\nService";"Planung";"2028-05-24"';
const missingDateCsv='"Werkstatt M";"Müller; ""Muster""\nService";"Anfrage";""';
const extraProjects=Array.from({length:196},(_,index)=>({
  id:'project-'+String(index+4).padStart(3,'0'),name:'Muster Archiv '+index,stage:'cancelled',contact_id:'second',
}));
const firstPage=[
  {id:'project-000',name:'Werkstatt A',stage:'planning',due:'2028-05-18',contact_id:'first'},
  {id:'project-001',name:'Werkstatt M',stage:'inquiry',due:null,contact_id:'first'},
  {id:'project-002',name:'Werkstatt C',stage:'complete',due:'2028-05-17',contact_id:'first'},
  {id:'project-003',name:'Werkstatt B',stage:'planning',due:'2028-05-17',contact_id:'second'},
  ...extraProjects,
];
const nextPage=[
  {id:'project-200',name:projectName,stage:'confirmed',due:'2028-05-17',contact_id:'first'},
  {id:'project-201',name:'Werkstatt Wochenfrist',stage:'planning',due:'2028-05-24',contact_id:'first'},
];

async function openProjects(page:Page,member=false) {
  await page.clock.setFixedTime(new Date('2028-05-17T11:00:00Z'));
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:[
    {id:'first',name:contactName,email:'montage@example.test'},
    {id:'second',name:'Kontor West',email:'buero@example.test'},
  ]}));
  const requests:{cursor:string|null;method:string}[]=[];
  await page.route('**/api/v1/projects?*',route=>{
    const request=route.request();
    const cursor=new URL(request.url()).searchParams.get('cursor');
    requests.push({cursor,method:request.method()});
    expect(['start','project-199']).toContain(cursor);
    return route.fulfill({json:cursor==='start'?firstPage:nextPage});
  });
  await signIn(page,member?'noah@example.test':undefined);
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.click();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Projekte',exact:true})});
  return {panel,requests,button:panel.getByRole('button',{name:'CSV herunterladen',exact:true})};
}

async function csv(page:Page,trigger:()=>Promise<void>) {
  const pending=page.waitForEvent('download');
  await trigger();
  const download=await pending;
  expect(download.suggestedFilename()).toBe('projekte.csv');
  return readFile((await download.path())!,'utf8');
}

async function filterProjects(panel:Locator) {
  await panel.getByLabel('Kontakt',{exact:true}).selectOption('first');
  await panel.getByLabel('Status',{exact:true}).selectOption('open');
  await panel.getByLabel('Projekte sortieren',{exact:true}).selectOption('due');
}

test('Projekt-CSV übernimmt die sichtbare Reihenfolge, Filter und weitere API-Seiten',async({page})=>{
  const {panel,requests,button}=await openProjects(page);
  const projects=panel.locator('tbody tr td:first-child');
  const search=panel.getByRole('searchbox',{name:'Projekte suchen'});
  const due=panel.getByLabel('Fälligkeit',{exact:true});
  const reset=panel.getByRole('button',{name:'Filter zurücksetzen',exact:true});
  await expect(projects).toHaveCount(202);
  const all=await csv(page,()=>button.click());
  expect(all.split('\r\n')).toHaveLength(203);
  expect(all).toContain(earlyCsv);
  expect(all).not.toContain('montage@example.test');

  await filterProjects(panel);
  await expect(projects).toHaveText([projectName,'Werkstatt A','Werkstatt Wochenfrist','Werkstatt M']);
  await reset.focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  expect(await csv(page,()=>page.keyboard.press('Enter'))).toBe('\uFEFF'+[headers,earlyCsv,lateCsv,weekCsv,missingDateCsv].join('\r\n'));

  await search.fill(' Werkstatt ');
  await due.selectOption('today');
  await expect(projects).toHaveText([projectName]);
  expect(await csv(page,()=>button.click())).toBe('\uFEFF'+[headers,earlyCsv].join('\r\n'));
  await due.selectOption('next7');
  await expect(projects).toHaveText(['Werkstatt A','Werkstatt Wochenfrist']);
  expect(await csv(page,()=>button.click())).toBe('\uFEFF'+[headers,lateCsv,weekCsv].join('\r\n'));
  await search.fill('Ohne Treffer');
  await expect(button).toBeDisabled();
  await expect(panel.getByText('Keine Projekte entsprechen den Filtern.')).toBeVisible();
  await reset.press('Enter');
  await expect(search).toBeFocused();
  await expect(projects).toHaveCount(202);
  await expect(button).toBeEnabled();
  expect(requests).toEqual([{cursor:'start',method:'GET'},{cursor:'project-199',method:'GET'}]);
});

for(const theme of ['light','dark'] as const){
  test.describe(theme,()=>{
    test.use({viewport:{width:390,height:844},hasTouch:true});

    test('Projekt-CSV ist für Mitarbeitende am Smartphone erreichbar',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      const {panel,button}=await openProjects(page,true);
      await filterProjects(panel);
      expect(await csv(page,()=>button.tap())).toBe('\uFEFF'+[headers,earlyCsv,lateCsv,weekCsv,missingDateCsv].join('\r\n'));
    });
  });
}
