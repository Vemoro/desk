import { readFile } from 'node:fs/promises';
import { expect,test,type Page } from '@playwright/test';
import { project,signIn } from './session';

test.use({timezoneId:'Europe/Berlin'});

async function openPlanning(page:Page) {
  const booking={project_id:'office',location_id:'east',status:'firm',quantity:1,checked_out:0};
  const first={starts_at:'2028-10-29T00:15:00Z',ends_at:'2028-10-29T00:45:00.123Z',ends_at_submillisecond:456};
  const second={starts_at:'2028-10-29T01:15:00Z',ends_at:'2028-10-29T01:45:00Z'};
  const fixtures={
    projects:[
      {id:'office',name:'Musterinstallation',stage:'confirmed'},
      {id:'maintenance',name:'Musterwartung',stage:'confirmed'},
    ],
    items:[
      {id:'kit',name:'Montagekoffer',inventory_number:'INV-0101',kind:'equipment'},
      {id:'material',name:'=Musterband; "Rolle"',kind:'consumable'},
    ],
    locations:[{id:'east',name:'Musterlager Ost'},{id:'west',name:'Musterlager West'}],
    reservations:[
      {...booking,...first,starts_at:'2028-10-29T00:15:00.001Z',starts_at_submillisecond:25,id:'person-booking',user_id:'person',location_id:null},
      {...booking,...first,id:'kit-booking',item_id:'kit'},
      {...booking,...second,id:'material-booking',item_id:'material',quantity:3},
      {...booking,starts_at:'2028-10-29T02:00:00Z',ends_at:'2028-10-29T02:30:00Z',id:'tentative-booking',item_id:'kit',status:'tentative'},
      {...booking,starts_at:'2028-10-29T02:30:00Z',ends_at:'2028-10-29T03:00:00Z',id:'west-booking',item_id:'kit',location_id:'west'},
      {...booking,starts_at:'2028-10-29T03:00:00Z',ends_at:'2028-10-29T03:30:00Z',id:'foreign-booking',item_id:'kit',project_id:'maintenance'},
    ],
  };
  for(const [resource,json] of Object.entries(fixtures)){
    await page.route('**/api/v1/'+resource+'?*',route=>route.fulfill({json}));
  }
  await page.route('**/api/v1/users',route=>route.fulfill({json:[{id:'person',name:'Noah Beispiel',email:'noah@example.test'}]}));
  await signIn(page);
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.click();
  await project(page,'Musterinstallation');
  await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Ressourcenplanung',exact:true})});
}

const heading='Ressource;Beginn;Ende;Menge;Status;Lagerort';
const equipment='"Montagekoffer (INV-0101)";"2028-10-29T02:15:00+02:00";"2028-10-29T02:45:00.123456+02:00";1;"Fest reserviert";"Musterlager Ost"';
const supplies='"\'=Musterband; ""Rolle""";"2028-10-29T02:15:00+01:00";"2028-10-29T02:45:00+01:00";3;"Fest reserviert";"Musterlager Ost"';

test('Vormerkungs-CSV hält Projektauswahl, Filter, Zeiten und Reihenfolge ein',async({page})=>{
  const panel=await openPlanning(page);
  const button=panel.getByRole('button',{name:'Vormerkungen als CSV herunterladen',exact:true});
  const rows=panel.locator('tbody tr');
  const resource=panel.getByLabel('Ressourcentyp');
  const condition=panel.getByLabel('Status filtern');
  const location=panel.getByRole('combobox',{name:'Lagerort',exact:true});

  await resource.selectOption('user');
  await expect(rows).toHaveCount(1);
  await expect(button).toBeEnabled();
  const personnelEvent=page.waitForEvent('download');
  await button.click();
  const personnel=await personnelEvent;
  expect(await readFile((await personnel.path())!,'utf8')).toBe('\uFEFF'+[
    heading,
    '"Noah Beispiel";"2028-10-29T02:15:00.001025+02:00";"2028-10-29T02:45:00.123456+02:00";1;"Fest reserviert";""',
  ].join('\r\n'));

  await resource.selectOption('item');
  await condition.selectOption('firm');
  await location.selectOption('east');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('INV-0101');
  await expect(rows.last()).toContainText('Musterband');
  await expect(button).toBeEnabled();
  await page.getByRole('link',{name:'Verlauf',exact:true}).focus();
  await page.keyboard.press('Tab');
  await expect(button).toBeFocused();
  const event=page.waitForEvent('download');
  await page.keyboard.press('Enter');
  const csv=await event;
  expect(csv.suggestedFilename()).toBe('vormerkungen.csv');
  expect(await readFile((await csv.path())!,'utf8')).toBe('\uFEFF'+[heading,equipment,supplies].join('\r\n'));

  await panel.getByLabel('Ressourcen suchen').fill('Kein Treffer');
  await expect(rows).toHaveCount(0);
  await expect(button).toBeDisabled();
});

for(const theme of ['light','dark'] as const) {
  test.describe(theme,()=>{
    test.use({hasTouch:true,viewport:{width:390,height:844}});
    test('Vormerkungs-CSV per Touch herunterladen',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      const panel=await openPlanning(page);
      await panel.getByLabel('Ressourcentyp').selectOption('item');
      await panel.getByLabel('Status filtern').selectOption('firm');
      await panel.getByRole('combobox',{name:'Lagerort',exact:true}).selectOption('east');
      const button=panel.getByRole('button',{name:'Vormerkungen als CSV herunterladen',exact:true});
      await expect(button).toBeEnabled();
      await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport();
      const event=page.waitForEvent('download');
      await button.tap();
      expect(await readFile((await (await event).path())!,'utf8')).toBe('\uFEFF'+[heading,equipment,supplies].join('\r\n'));
    });
  });
}
