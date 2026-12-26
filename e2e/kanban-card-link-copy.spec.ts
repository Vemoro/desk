import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const projectId='office-a';
const projectName='Büroinstallation Westflügel';
const boardPath=`#projects/${projectId}/tasks`;
const cardPath=(id:string)=>`${boardPath}/${id}`;

async function mockBoard(page:Page) {
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
    {id:projectId,name:projectName,stage:'confirmed'},
  ]}));
  await page.route('**/api/v1/tasks/kanban',route=>route.fulfill({json:[
    {id:'task-a',project_id:projectId,name:'Lieferung prüfen',status:'todo',due:'2028-05-17',description:'Wareneingang A',kanban_position:1},
    {id:'task-b',project_id:projectId,name:'Lieferung prüfen',status:'done',due:'2028-05-18',description:'Wareneingang B',kanban_position:1},
  ]}));
}

function card(page:Page,id:string) {
  return page.locator(`[data-task-id="${id}"]`);
}

function editor(page:Page) {
  return page.getByRole('dialog',{name:'Karte bearbeiten'});
}

function copyButton(page:Page) {
  return editor(page).getByRole('button',{name:'Link zur Karte kopieren'});
}

async function openBoard(page:Page) {
  await mockBoard(page);
  await signIn(page);
  await page.goto('/?ansicht=probe'+boardPath);
  await expect(page.getByRole('heading',{name:projectName,exact:true})).toBeVisible();
}

test('Kartenlinks aus dem Editor unterscheiden gleichnamige Karten und erhalten den Entwurf',async({page,context,baseURL})=>{
  await context.grantPermissions(['clipboard-read','clipboard-write']);
  await openBoard(page);
  const original=page.url();
  const writes:string[]=[];
  page.on('request',request=>{
    if(request.url().includes('/api/v1/') && request.method()!=='GET') writes.push(request.method());
  });

  for(const id of ['task-a','task-b']) {
    await card(page,id).press('Enter');
    await expect(editor(page).getByRole('status')).toBeEmpty();
    const draft=editor(page).getByLabel('Beschreibung');
    await draft.fill('Entwurf zur Übergabe');
    await copyButton(page).press('Enter');
    await expect(editor(page).getByRole('status')).toHaveText('Kartenlink kopiert.');
    await expect(editor(page)).toBeVisible();
    await expect(draft).toHaveValue('Entwurf zur Übergabe');
    expect(page.url()).toBe(original);
    const copied=await page.evaluate(()=>navigator.clipboard.readText());
    expect(copied).toBe(new URL('/'+cardPath(id),baseURL).href);

    const other=await context.newPage();
    await mockBoard(other);
    await other.goto(copied);
    await expect(card(other,id)).toBeFocused();
    await expect(card(other,id)).toBeInViewport();
    await other.close();
    await editor(page).getByRole('button',{name:'Schließen',exact:true}).click();
    await expect(card(page,id)).toBeFocused();
  }
  expect(writes).toEqual([]);
});

test.describe('Kartenlink auf dem Smartphone',()=>{
  test.use({hasTouch:true,viewport:{width:320,height:568}});

  for(const available of [true,false]) {
    test(`Manuelles Kopieren bei ${available?'abgewiesener':'fehlender'} Zwischenablage`,async({page,baseURL})=>{
      await page.addInitScript(hasClipboard=>{
        const clipboard=hasClipboard ? {writeText:()=>Promise.reject(new DOMException('Denied','NotAllowedError'))} : undefined;
        Object.defineProperty(navigator,'clipboard',{value:clipboard});
      },available);
      await openBoard(page);
      const original=page.url();
      await card(page,'task-a').tap();
      await copyButton(page).tap();
      await expect(editor(page).getByRole('status')).toHaveText('Adresse im Feld auswählen und kopieren.');
      const address=editor(page).getByRole('textbox',{name:'Adresse der Karte'});
      await address.scrollIntoViewIfNeeded();
      await expect(address).toBeInViewport();
      await expect(address).toHaveValue(new URL('/'+cardPath('task-a'),baseURL).href);
      await expect(address).toHaveAttribute('readonly','');
      await address.focus();
      expect(await address.evaluate((field:HTMLTextAreaElement)=>field.value.slice(field.selectionStart,field.selectionEnd)))
        .toBe(new URL('/'+cardPath('task-a'),baseURL).href);
      expect(page.url()).toBe(original);
    });
  }
});
