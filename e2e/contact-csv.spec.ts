import { readFile } from 'node:fs/promises';
import { expect,test,type Locator,type Page } from '@playwright/test';
import { signIn } from './session';

const action='Sichtbare Kontakte als CSV herunterladen';
const header='Name;E-Mail;Telefon';
const named='"\'=Müller; ""Muster""";"montage@example.test";"\'+49 (30) 123-4567"';
const second='"Mara Muster";"";"030 123-999"';
const third='"Peter Beispiel";"service@example.test";""';
const others=Array.from({length:198},(_,index)=>({id:'contact-'+String(index+2).padStart(3,'0'),name:'Werk '+index,email:'',phone:''}));
const firstPage=[
  {id:'contact-000',name:'=Müller; "Muster"',email:'montage@example.test',phone:'+49 (30) 123-4567',notes:'Interne Notiz',haben_id:'intern'},
  {id:'contact-001',name:'Peter Beispiel',email:'service@example.test',phone:null},
  ...others,
];
const laterPage=[{id:'contact-200',name:'Mara Muster',email:null,phone:'030 123-999'}];
const all=[header,named,second,third,...others.map(row=>'"'+row.name+'";"";""').sort()];

async function open(page:Page,member=false) {
  if(member){
    const origin=new URL(page.url()).origin;
    const password=process.env.DESK_DEMO_PASSWORD!;
    const login=await page.request.post('/api/v1/login',{data:{email:'noah@example.test',password},headers:{Origin:origin}});
    expect(login.ok()).toBeTruthy();
    expect((await (await page.request.get('/api/v1/me')).json()).role).toBe('member');
    await page.goto('/');
    await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
  } else {
    await signIn(page);
  }
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.click();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).click();
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Interessenten und Kontakte',exact:true})});
}

async function download(page:Page,button:Locator,trigger:()=>Promise<void>,lines:string[]) {
  await expect(button).toBeEnabled();
  const event=page.waitForEvent('download');
  await trigger();
  const file=await event;
  expect(file.suggestedFilename()).toBe('kontakte.csv');
  expect(await readFile((await file.path())!,'utf8')).toBe('\uFEFF'+lines.join('\r\n'));
}

async function seed(page:Page) {
  await page.route('**/api/v1/contacts?*',route=>{
    const cursor=new URL(route.request().url()).searchParams.get('cursor');
    expect(['start',firstPage.at(-1)!.id]).toContain(cursor);
    return route.fulfill({json:cursor==='start'?firstPage:laterPage});
  });
}

test('Kontakt-CSV erhält genau die sichtbaren Treffer einschließlich der zweiten Seite',async({page})=>{
  await seed(page);
  const panel=await open(page);
  const button=panel.getByRole('button',{name:action,exact:true});
  const search=panel.getByRole('searchbox',{name:'Kontakte suchen'});
  await search.fill(' 30 123- ');
  await expect(panel.locator('tbody tr td:first-child')).toHaveText(['=Müller; "Muster"','Mara Muster']);
  await expect(button).toBeEnabled();
  await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  await download(page,button,()=>page.keyboard.press('Enter'),[header,named,second]);

  await search.fill('Müller');
  await download(page,button,()=>button.click(),[header,named]);
  await search.fill('service@example');
  await download(page,button,()=>button.click(),[header,third]);
  await search.clear();
  await expect(panel.getByRole('row')).toHaveCount(202);
  await download(page,button,()=>button.click(),all);
  await search.fill('kein Treffer');
  await expect(panel.getByText('Keine Kontakte entsprechen der Suche.')).toBeVisible();
  await expect(button).toBeDisabled();
});

test('Kontakt-CSV ist auch bei leerem CRM deaktiviert',async({page})=>{
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:[]}));
  const panel=await open(page);
  await expect(panel.getByText('Hier erscheinen deine Interessenten und Kontakte.')).toBeVisible();
  await expect(panel.getByRole('button',{name:action,exact:true})).toBeDisabled();
});

for (const theme of ['light','dark'] as const) {
  test.describe(theme,()=>{
    test.use({viewport:{width:390,height:844},hasTouch:true});

    test('Kontakt-CSV lässt sich auf dem Smartphone herunterladen',async({page})=>{
      await seed(page);
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await page.goto('/');
      const panel=await open(page,theme==='dark');
      const button=panel.getByRole('button',{name:action,exact:true});
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      await panel.getByRole('searchbox',{name:'Kontakte suchen'}).fill('Mara Muster');
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ratio:1});
      await download(page,button,()=>button.tap(),[header,second]);
    });
  });
}
