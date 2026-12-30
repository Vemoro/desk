import { expect,test } from '@playwright/test';
import { signIn } from './session';

test('Globale Suche meldet die Trefferzahl in einer beständigen Statusregion',async({page})=>{
  const contacts=Array.from({length:43},(_,index)=>({
    id:'muster-'+index,
    name:'Musterpartner Werkstatt '+(index+1)+(index<40?' Serienkontakt':'')+(index<2?' Nord Teil '+(index+1):''),
  }));
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:contacts}));
  await signIn(page);
  const trigger=page.getByRole('button',{name:'Suchen in Desk',exact:true});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Desk durchsuchen'});
  const input=dialog.getByRole('searchbox');
  const status=dialog.getByRole('status');
  const items=dialog.getByRole('list',{name:'Suchtreffer'}).getByRole('listitem');
  const defaultCount=await items.count();
  expect(defaultCount).toBeGreaterThan(0);
  await expect(status).toBeAttached();
  await expect(status).toBeEmpty();
  const initialStatus=await status.elementHandle();
  await expect(input).toHaveAttribute('aria-controls',await status.getAttribute('id')??'');
  await expect(status).toHaveAttribute('aria-atomic','true');

  const searches=[
    {term:'Musterpartner Werkstatt',count:40,text:'40 von 43 Treffern. Suche eingrenzen.'},
    {term:'Serienkontakt',count:40,text:'40 Treffer'},
    {term:'Nord Teil',count:2,text:'2 Treffer'},
    {term:'Nord Teil 2',count:1,text:'1 Treffer'},
    {term:'Kein Mustertreffer',count:0,text:'Keine passenden Treffer.'},
  ];
  for(const entry of searches) {
    await input.fill(entry.term);
    await expect(status).toHaveText(entry.text);
    await expect(status).toBeVisible();
    await expect(items).toHaveCount(entry.count);
    await expect(input).toBeFocused();
    expect(await status.evaluate((node,initial)=>node===initial,initialStatus)).toBe(true);
  }

  await input.fill('');
  await expect(status).toBeEmpty();
  await expect(items).toHaveCount(defaultCount);
  await input.fill('Nord Teil 2');
  await input.press('ArrowDown');
  await expect(dialog.getByRole('button',{name:/Nord Teil 2/})).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(trigger).toBeFocused();
  await expect(dialog).toBeHidden();
});
