import { mkdir } from 'node:fs/promises';
import { expect, test } from '@playwright/test';
import { project,signIn } from './session';

const output='build/screenshots';
const examples=[
  {directory:'veranstaltungsbetreuung',name:'Veranstaltungsbetreuung im Kulturhaus'},
  {directory:'bueroinstallation',name:'Büroinstallation Westflügel'},
];

for (const theme of ['light','dark'] as const) {
  for (const viewport of [{name:'desktop',width:1440,height:950},{name:'smartphone',width:390,height:844}]) {
    test(`Haben-Tagesimport Ausgangsansicht ${theme} ${viewport.name}`,async({page})=>{
      const {name,width,height}=viewport;
      await page.setViewportSize({width,height});
      await page.clock.setFixedTime(new Date('2026-03-20T10:00:00Z'));
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:false,habenCosts:true,zammad:false}}));
      const message='Der Buchungstag umfasst mehr als 500 Ist-Kosten-Zeilen. Verwende den schrittweisen Tagesabruf über die REST-API.';
      await page.route('**/api/v1/integrations/haben/costs/preview',route=>{
        expect(route.request().postDataJSON()).toEqual({from:'2026-03-20',to:'2026-03-20'});
        return route.fulfill({status:400,json:{error:message}});
      });
      await signIn(page);
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme);
      if(name==='smartphone') await page.getByRole('button',{name:'Menü',exact:true}).click();
      await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
      await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Haben-Ist-Kosten abrufen'});
      await dialog.getByLabel('Buchungsdatum von').fill('2026-03-20');
      await dialog.getByLabel('Buchungsdatum bis').fill('2026-03-20');
      await dialog.getByRole('button',{name:'Vorschau laden'}).click();
      await expect(dialog.getByRole('alert')).toHaveText(message);
      await page.screenshot({path:`${output}/haben-tagesimport-vorher-${name}-${theme}.png`,animations:'disabled'});
    });
  }
}
for(const theme of ['hell','dunkel']) {
  test(`Doku-Bilder ${theme}`,async({page})=>{
    await page.setViewportSize({width:1440,height:950});
    await signIn(page);
    if(theme==='dunkel') await page.getByRole('button',{name:'Dunkles Design'}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme==='hell'?'light':'dark');
    for(const {directory,name} of examples) {
      const projectOutput=`${output}/${directory}`;
      await mkdir(projectOutput,{recursive:true});
      await project(page,name);
      await expect(page.getByRole('heading',{name,level:1,exact:true})).toBeVisible();
      for(const [tab,image,label] of [
        ['Kanban','kanban','Aufgaben'],['Ressourcen & Kalkulation','ressourcenplanung','Ressourcenplanung'],
        ['Controlling','controlling','Belegbezogene Ist-Kosten'],
      ]) {
        await page.getByRole('link',{name:tab,exact:true}).click();
        await expect(page.getByRole('heading',{name:label,exact:true})).toBeVisible();
        await page.screenshot({path:`${projectOutput}/${image}-${theme}.png`,animations:'disabled',fullPage:true});
      }
    }
    await page.getByRole('button',{name:'Projektlager',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Bestand je Lagerort'})).toBeVisible();
    await page.screenshot({path:`${output}/projektlager-${theme}.png`,animations:'disabled',fullPage:true});
    await page.setViewportSize({width:375,height:812});
    await page.screenshot({path:`${output}/projektlager-${theme}-handy.png`,animations:'disabled',fullPage:true});
    await page.getByRole('button',{name:'Menü',exact:true}).click();
    await expect(page.getByRole('navigation',{name:'Hauptnavigation'})).toBeVisible();
    await page.screenshot({path:`${output}/navigation-${theme}-handy-offen.png`,animations:'disabled',fullPage:true});
  });
}

test.describe('Projektliste mit festen Terminen',()=>{
  test.use({timezoneId:'Europe/Berlin'});
  for(const theme of ['hell','dunkel'] as const) {
    test(`Projektliste ${theme}`,async({page})=>{
      const contactId='11111111-1111-4111-8111-111111111111';
      await page.clock.setFixedTime(new Date('2028-10-28T22:30:00Z'));
      await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:[
        {id:contactId,name:'Muster Auftragsservice',email:'kontakt@example.test'},
      ]}));
      await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[
        {id:'muster-kulturhaus',name:'Veranstaltungsbetreuung im Kulturhaus',stage:'confirmed',due:'2028-10-30',contact_id:contactId},
        {id:'muster-west',name:'Büroinstallation Westflügel',stage:'planning',due:'2028-11-05',contact_id:contactId},
        {id:'muster-lager',name:'Lagerumbau',stage:'inquiry',due:'2028-11-06',contact_id:contactId},
        {id:'muster-wartung',name:'Wartung im Kontor',stage:'planning',due:null,contact_id:contactId},
      ]}));
      await page.setViewportSize({width:1440,height:950});
      await signIn(page);
      if(theme==='dunkel') await page.getByRole('button',{name:'Dunkles Design'}).click();
      await expect(page.locator('html')).toHaveAttribute('data-theme',theme==='hell'?'light':'dark');
      await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
      await expect(page.getByText('4 Projekte gefunden.')).toBeVisible();
      await page.screenshot({path:`${output}/projektliste-${theme}.png`,animations:'disabled',fullPage:true});
      const due=page.getByRole('combobox',{name:'Fälligkeit'});
      await due.selectOption('next7');
      await expect(page.getByText('2 Projekte gefunden.')).toBeVisible();
      await page.screenshot({path:`${output}/projektliste-naechste-7-tage-${theme}.png`,animations:'disabled',fullPage:true});
      await due.selectOption('all');
      await expect(page.getByText('4 Projekte gefunden.')).toBeVisible();
      await page.setViewportSize({width:390,height:844});
      await expect(page.getByRole('button',{name:'Menü',exact:true})).toBeVisible();
      await page.screenshot({path:`${output}/projektliste-${theme}-handy.png`,animations:'disabled',fullPage:true});
      await due.selectOption('next7');
      await expect(page.getByText('2 Projekte gefunden.')).toBeVisible();
      await page.screenshot({path:`${output}/projektliste-naechste-7-tage-${theme}-handy.png`,animations:'disabled',fullPage:true});
    });
  }
});

for(const theme of ['hell','dunkel'] as const) {
  for(const mobile of [false,true]) {
    test(`Kontaktentwurf beim Projektwechsel ${theme} ${mobile?'Smartphone':'Desktop'}`,async({page})=>{
      const contactName='Kulturhaus am Park';
      const projectName='Veranstaltungsbetreuung im Kulturhaus';
      await page.clock.setFixedTime(new Date('2028-05-01T10:00:00Z'));
      await page.setViewportSize(mobile?{width:390,height:844}:{width:1440,height:950});
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme==='hell'?'light':'dark');
      await signIn(page);
      if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).click();
      await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Kontakte',exact:true}).click();
      await page.getByRole('button',{name:contactName,exact:true}).click();
      await page.getByRole('region',{name:contactName,exact:true}).getByLabel('Notiz',{exact:true})
        .fill('Rückruf am Donnerstag um 14 Uhr.');
      await page.getByRole('region',{name:'Zugehörige Projekte',exact:true})
        .getByRole('button',{name:projectName,exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Kontaktentwurf verwerfen?',exact:true});
      const project=page.getByRole('heading',{name:projectName,level:1,exact:true});
      await expect(dialog.or(project)).toBeVisible();
      await page.screenshot({path:`${output}/kontaktentwurf-projektwechsel-${theme}${mobile?'-handy':''}.png`,animations:'disabled'});
    });
  }
}

for(const theme of ['hell','dunkel'] as const) {
  for(const mobile of [false,true]) {
    test(`Projektdatenentwurf nach Ansichtswechsel ${theme} ${mobile?'Smartphone':'Desktop'}`,async({page})=>{
      await page.clock.setFixedTime(new Date('2028-05-01T10:00:00Z'));
      await page.setViewportSize(mobile?{width:390,height:844}:{width:1440,height:950});
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme==='hell'?'light':'dark');
      await signIn(page);
      if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).click();
      await project(page,'Büroinstallation Westflügel');
      const notes=page.getByRole('textbox',{name:'Projektnotiz',exact:true});
      await notes.fill('Entwurf: Zugang mit dem Musterteam besprechen.');
      const tabs=page.getByRole('navigation',{name:'Projektansichten',exact:true});
      await tabs.getByRole('link',{name:'Kanban',exact:true}).click();
      await expect(page.getByRole('heading',{name:'Aufgaben',exact:true})).toBeVisible();
      await tabs.getByRole('link',{name:'Überblick',exact:true}).click();
      await expect(notes).toBeVisible();
      await notes.scrollIntoViewIfNeeded();
      await page.screenshot({path:`${output}/projektdaten-entwurf-${theme}${mobile?'-handy':''}.png`,animations:'disabled'});
    });
  }
}
