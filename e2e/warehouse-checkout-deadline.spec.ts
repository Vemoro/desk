import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

const zero=new Date('2028-05-17T09:59:59.998Z');
const deadline='2028-05-17T10:00:00.000Z';
const project={id:'buero',name:'Büroinstallation Westflügel',stage:'cancelled'};
const otherProject={id:'kultur',name:'Veranstaltungsbetreuung im Kulturhaus',stage:'confirmed'};
const first={id:'montage',name:'Montagekoffer',code:'GER-20',kind:'equipment'};
const second={id:'messtechnik',name:'Messkoffer',code:'GER-21',kind:'equipment'};
const consumable={id:'kabelbinder',name:'Kabelbinder',code:'MAT-21',kind:'consumable'};
const main={id:'haupt',name:'Hauptlager'};
const side={id:'werkstatt',name:'Werkstatt'};
const sample={project_id:project.id,item_id:first.id,location_id:main.id,status:'released',quantity:2,
  starts_at:'2028-05-17T09:00:00Z',ends_at:deadline,ends_at_submillisecond:0,checked_out:1};

async function setupCheckouts(page:Page) {
  const reservations=[
    {...sample,id:'ende-exakt',ends_at:'2028-05-17T12:00:00+02:00'},
    {...sample,id:'ende-mikro',item_id:second.id,ends_at_submillisecond:500},
    {...sample,id:'ende-spaeter',location_id:side.id,ends_at:'2028-05-17T10:30:00Z'},
    {...sample,id:'ende-vorbei',project_id:otherProject.id,ends_at:'2028-05-17T09:45:00Z'},
    {...sample,id:'vollstaendig-zurueck',location_id:side.id,item_id:second.id,checked_out:0},
    {...sample,id:'verbraucht',item_id:consumable.id,ends_at:'2028-05-17T09:30:00Z',checked_out:0},
  ];
  await page.clock.install({time:new Date('2028-05-17T09:59:30Z')});
  await page.clock.pauseAt(zero);
  for (const [path,json] of Object.entries({
    items:[first,second,consumable],locations:[main,side],projects:[project,otherProject],reservations,
  })) {
    await page.route('**/api/v1/'+path+'?*',route=>route.fulfill({json}));
  }
  await page.route('**/api/v1/stock',route=>route.fulfill({json:[]}));
  await signIn(page);
}

async function openCheckouts(page:Page) {
  await setupCheckouts(page);
  await page.goto('/#warehouse');
  await page.reload();
  const panel=page.locator('section.panel').filter({
    has:page.getByRole('heading',{name:'Offene Ausgaben',exact:true}),
  });
  await expect(panel.getByText('4 offene Ausgaben',{exact:true})).toBeVisible();
  return panel;
}

test('Offene Ausgaben erreichen ihre Zeitgrenze mit gespeicherter Präzision',async({page})=>{
  const panel=await openCheckouts(page);
  const filter=panel.getByRole('checkbox',{name:'Nur ab Einsatzende',exact:true});
  const reached=panel.getByText('Einsatzende erreicht',{exact:true});
  let bookings=0;
  await page.route('**/api/v1/movements',route=>{
    if(route.request().method()==='POST') bookings++;
    return route.continue();
  });
  await expect(filter).not.toBeChecked();
  await expect(reached).toHaveCount(1);
  await filter.press('Space');
  await expect(filter).toBeChecked();
  await expect(panel.getByText('1 offene Ausgabe',{exact:true})).toBeVisible();
  await panel.getByRole('combobox',{name:'Projekt filtern'}).selectOption(project.id);
  await panel.getByRole('combobox',{name:'Lagerort filtern'}).selectOption(main.id);
  await expect(panel.getByText('Keine offenen Ausgaben für diese Filter.')).toBeVisible();
  await page.clock.runFor(2);
  await expect(panel.getByText('1 offene Ausgabe',{exact:true})).toBeVisible();
  await expect(panel.getByText(first.name,{exact:true})).toBeVisible();
  await expect(panel.getByText(second.name,{exact:true})).toHaveCount(0);
  await page.clock.runFor(1);
  await expect(panel.getByText('2 offene Ausgaben',{exact:true})).toBeVisible();
  await expect(reached).toHaveCount(2);
  await panel.getByRole('combobox',{name:'Artikel filtern'}).selectOption(second.id);
  await expect(panel.getByText('1 offene Ausgabe',{exact:true})).toBeVisible();
  const result=panel.getByRole('row').filter({has:page.getByText(second.name,{exact:true})});
  await expect(result.locator('[data-label="Ausgegeben"]')).toHaveText('1');
  await result.getByRole('button',{name:/Rückgabe erfassen/}).press('Enter');
  await expect(page.getByRole('combobox',{name:'Projektreservierung',exact:true})).toHaveValue('ende-mikro');
  await expect(page.getByRole('spinbutton',{name:'Menge',exact:true})).toBeFocused();
  expect(bookings).toBe(0);
  await panel.getByRole('button',{name:'Filter zurücksetzen',exact:true}).click();
  await expect(filter).not.toBeChecked();
  await expect(panel.getByText('4 offene Ausgaben',{exact:true})).toBeVisible();
});

test('Rückkehr zur Lageransicht aktualisiert die Zeitgrenze ohne Neuladen',async({page})=>{
  const panel=await openCheckouts(page);
  await panel.getByRole('checkbox',{name:'Nur ab Einsatzende',exact:true}).check();
  await expect(panel.getByText('1 offene Ausgabe',{exact:true})).toBeVisible();
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.setSystemTime(new Date('2028-05-17T10:00:00.001Z'));
  await expect(panel.getByText('1 offene Ausgabe',{exact:true})).toBeVisible();
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(panel.getByText('3 offene Ausgaben',{exact:true})).toBeVisible();
  await expect(panel.getByText('Einsatzende erreicht',{exact:true})).toHaveCount(3);
});

test('Die Übersicht übernimmt die genaue Zeitgrenze aus den offenen Ausgaben',async({page})=>{
  await setupCheckouts(page);
  await page.goto('/#dashboard');
  const metric=page.getByRole('link',{name:/Offene Ausgaben ab Einsatzende/});
  await page.clock.setSystemTime(new Date('2028-05-17T09:40:00Z'));
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(metric.locator('strong')).toHaveText('0');
  await page.clock.setSystemTime(zero);
  await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await expect(metric.locator('strong')).toHaveText('1');
  await page.clock.runFor(2);
  await expect(metric.locator('strong')).toHaveText('2');
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.setSystemTime(new Date('2028-05-17T10:00:00.001Z'));
  await expect(metric.locator('strong')).toHaveText('2');
  await page.evaluate(()=>{
    Object.defineProperty(document,'visibilityState',{configurable:true,value:'visible'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect(metric.locator('strong')).toHaveText('3');
  await metric.press('Enter');
  const heading=page.getByRole('heading',{name:'Offene Ausgaben',exact:true});
  await expect(heading).toBeFocused();
  await expect(page.getByRole('checkbox',{name:'Nur ab Einsatzende'})).toBeChecked();
  await expect(page.getByText('3 offene Ausgaben',{exact:true})).toBeVisible();
  await expect(page.getByRole('row').filter({hasText:consumable.name})).toHaveCount(0);
  const panel=page.locator('section.panel').filter({has:heading});
  await panel.getByRole('button',{name:'Filter zurücksetzen',exact:true}).click();
  await expect(page.getByText('4 offene Ausgaben',{exact:true})).toBeVisible();
});
