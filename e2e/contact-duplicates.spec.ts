import { test, expect } from '@playwright/test';
import { signIn } from './session';

const existing=[
  ...Array.from({length:200},(_,index)=>({id:'sample-'+String(index).padStart(3,'0'),name:'Beispiel '+index,email:''})),
  {id:'sample-200',name:'Mira Montage',email:'alt@example.test'},
  {id:'sample-201',name:'Mira Service',email:'montage@example.test'},
  {id:'sample-202',name:'Mira Montage',email:'montage@example.test'},
];

test('Dubletten aus allen geladenen Seiten anzeigen und bewusst einen Kontakt anlegen',async({page})=>{
  const posts:unknown[]=[];
  const contacts=[...existing];
  await page.route('**/api/v1/contacts?*',route=>{
    const cursor=new URL(route.request().url()).searchParams.get('cursor');
    expect(['start',existing[199].id]).toContain(cursor);
    const start=cursor==='start'?0:200;
    return route.fulfill({json:contacts.slice(start,start+200)});
  });
  await page.route('**/api/v1/contacts',route=>{
    const input=route.request().postDataJSON();
    posts.push(input);
    const created={id:'saved-'+posts.length,...input};
    contacts.push(created);
    return route.fulfill({status:201,json:created});
  });

  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).click();
  await page.getByText('Kontakt anlegen',{exact:true}).click();
  const create=page.getByRole('group').filter({has:page.getByRole('button',{name:'Kontakt speichern',exact:true})}).first();
  const name=create.getByRole('textbox',{name:'Name',exact:true});
  const email=create.getByRole('textbox',{name:'E-Mail',exact:true});
  await name.fill('  MIRA Montage  ');
  await email.fill('  Montage@example.test  ');
  await create.getByRole('button',{name:'Kontakt speichern',exact:true}).click();
  const warning=page.getByRole('region',{name:'Mögliche Dubletten',exact:true});
  await expect(warning.getByRole('listitem')).toHaveCount(3);
  await expect(warning).toBeFocused();
  expect(posts).toHaveLength(0);

  await warning.getByRole('button',{name:'Mira Service · montage@example.test',exact:true}).click();
  await expect(page.getByRole('region',{name:'Mira Service',exact:true})).toBeFocused();
  const override=warning.getByRole('button',{name:'Trotzdem anlegen',exact:true});
  await override.click();
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Abbrechen',exact:true}).click();
  await expect(dialog).toBeHidden();
  await expect(override).toBeFocused();
  await expect(name).toHaveValue('  MIRA Montage  ');
  await expect(email).toHaveValue('  Montage@example.test  ');
  await expect(warning.getByRole('listitem')).toHaveCount(3);
  expect(posts).toHaveLength(0);

  await name.fill('Mira geänderte Eingabe');
  await expect(warning).toBeHidden();
  expect(posts).toHaveLength(0);
  await name.fill('  MIRA Montage  ');
  await create.getByRole('button',{name:'Kontakt speichern',exact:true}).click();
  await override.click();
  await dialog.getByRole('button',{name:'Kontakt anlegen',exact:true}).evaluate((button)=>{
    button.click();
    button.click();
  });
  await expect(dialog).toBeHidden();
  await expect(warning).toBeHidden();
  expect(posts).toEqual([{name:'MIRA Montage',email:'Montage@example.test',phone:'',notes:''}]);

  await name.fill('Kontakt ohne E-Mail');
  await email.clear();
  await create.getByRole('button',{name:'Kontakt speichern',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Kontakt ohne E-Mail',exact:true})).toBeVisible();
  expect(posts).toHaveLength(2);
  await expect(warning).toBeHidden();
});

for(const outcome of ['Erfolg','Fehler'] as const) {
  test(`Bei der laufenden Anlage einer Dublette zeigt Desk nach einem Ansichtswechsel den ${outcome}`,async({page})=>{
    let posts=0;
    const contacts=existing.slice(-3);
    const release=Promise.withResolvers<void>();
    await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:contacts}));
    await page.route('**/api/v1/contacts',async route=>{
      posts++;
      await release.promise;
      if(outcome==='Erfolg') {
        const created={...route.request().postDataJSON(),id:'created',name:'Mira Montage Neu'};
        contacts.push(created);
        return route.fulfill({status:201,json:created});
      }
      await route.fulfill({status:409,json:{error:'Kontakt konnte nicht gespeichert werden.'}});
    });
    try {
      await signIn(page);
      const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
      const openContacts=navigation.getByRole('button',{name:'Kontakte',exact:true});
      await navigation.getByRole('button',{name:'Übersicht',exact:true}).click();
      await openContacts.click();
      await page.getByRole('button',{name:'Neuer Kontakt',exact:true}).click();
      const name=page.getByRole('textbox',{name:'Name',exact:true});
      const submit=page.getByRole('button',{name:'Kontakt speichern',exact:true});
      await name.fill('Mira Montage');
      await submit.click();
      await page.getByRole('button',{name:'Trotzdem anlegen',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Neuen Kontakt anlegen',exact:true});
      await dialog.getByRole('button',{name:'Kontakt anlegen',exact:true}).click();
      await expect.poll(()=>posts).toBe(1);
      await page.goBack();
      await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
      await openContacts.click();
      const retry=page.getByRole('button',{name:'Letzten Vorgang erneut senden',exact:true});
      await expect(name).toHaveValue('Mira Montage');
      await expect(name).toBeDisabled();
      await expect(retry).toBeVisible();
      await expect(retry).toBeDisabled();
      release.resolve();
      if(outcome==='Erfolg') {
        await expect(page.getByRole('region',{name:'Mögliche Dubletten',exact:true})).toBeHidden();
        await expect(page.getByRole('button',{name:'Mira Montage Neu',exact:true})).toBeVisible();
      } else {
        await expect(page.getByRole('alert')).toHaveText('Kontakt konnte nicht gespeichert werden.');
        await expect(name).toHaveValue('Mira Montage');
        await expect(name).toBeEditable();
        await expect(submit).toBeEnabled();
      }
      await expect(retry).toHaveCount(0);
      expect(posts).toBe(1);
    } finally {
      release.resolve();
    }
  });
}
