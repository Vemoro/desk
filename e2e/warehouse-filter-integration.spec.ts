import { expect,test } from '@playwright/test';
import { signIn } from './session';

test('Bestand, Ausgaben und Bewegungen behalten ihre Filter beim Zurücksetzen des Bestands',async({page})=>{
  const booking={project_id:'office',status:'firm',checked_out:1};
  const motion={quantity:1,project_id:'office',created_at:'2028-05-17T09:00:00Z'};
  const fixtures={
    projects:[{id:'office',name:'Musterinstallation',stage:'running'}],
    items:[
      {id:'kit',name:'Montagekoffer',code:'MK-01',inventory_number:'INV-0101',kind:'equipment'},
      {id:'reserve-kit',name:'Montagekoffer',code:'MK-02',inventory_number:'INV-0102',kind:'equipment'},
      {id:'west-kit',name:'Montagekoffer',code:'MK-03',inventory_number:'INV-0103',kind:'equipment'},
      {id:'checkout-kit',name:'Montagekoffer',code:'MK-04',inventory_number:'INV-0104',kind:'equipment'},
      {id:'accessories',name:'Kabelbinder',code:'KB-01',kind:'consumable'},
      {id:'tool',name:'Messgerät',code:'MG-01',kind:'equipment'},
    ],
    locations:[{id:'ost',name:'Musterlager Ost'},{id:'west',name:'Musterlager West'}],
    reservations:[
      {...booking,id:'r1',item_id:'checkout-kit',location_id:'ost'},
      {...booking,id:'r2',item_id:'tool',location_id:'west'},
    ],
    movements:[
      {...motion,id:'m1',action:'receive',location_id:'ost',item_id:'kit',delivery_reference:'LS-01'},
      {...motion,id:'m2',action:'issue',location_id:'west',item_id:'tool'},
    ],
  };
  for(const [resource,json] of Object.entries(fixtures)){
    await page.route('**/api/v1/'+resource+'?*',route=>route.fulfill({json}));
  }
  await page.route('**/api/v1/stock',route=>route.fulfill({json:[
    {item_id:'kit',location_id:'ost',physical:1,reserved:0,free:1},
    {item_id:'west-kit',location_id:'west',physical:1,reserved:0,free:1},
    {item_id:'reserve-kit',location_id:'ost',physical:1,reserved:1,free:0},
    {item_id:'accessories',location_id:'ost',physical:1,reserved:0,free:1},
  ]}));
  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projektlager',exact:true}).click();
  const panel=(name:string)=>page.locator('section.panel').filter({has:page.getByRole('heading',{name,exact:true})});
  const stock=panel('Bestand je Lagerort');
  const checkout=panel('Offene Ausgaben');
  const movement=panel('Lagerbewegungen');
  const stockRows=stock.locator('tbody tr');
  const checkoutRows=checkout.locator('tbody tr');
  const movementRows=movement.locator('tbody tr');
  const search=stock.getByRole('searchbox',{name:'Bestand suchen'});
  const location=stock.getByLabel('Lagerort filtern');
  const available=stock.getByRole('checkbox',{name:'Nur mit freiem Bestand'});
  const article=checkout.getByLabel('Artikel filtern');
  const kind=movement.getByLabel('Bewegungsart filtern');
  await expect(stockRows).toHaveCount(4);
  await search.fill('Montagekoffer');
  await location.selectOption('ost');
  await available.check();
  await article.selectOption('tool');
  await kind.selectOption('receive');

  await expect(stockRows).toHaveCount(1);
  await expect(stockRows.getByRole('cell')).toHaveText(['Montagekoffer (INV-0101)','Musterlager Ost','1','0','1']);
  await expect(checkoutRows).toHaveCount(1);
  await expect(checkoutRows).toContainText('Messgerät');
  await expect(checkoutRows.getByRole('link',{name:'Musterinstallation'})).toHaveAttribute('href','#projects/office');
  await expect(movementRows).toHaveCount(1);
  await expect(movementRows).toContainText('LS-01');
  await expect(movement.getByRole('button',{name:'CSV herunterladen'})).toBeEnabled();

  await stock.getByRole('button',{name:'Filter zurücksetzen'}).click();
  await expect(stockRows).toHaveCount(4);
  await expect(search).toHaveValue('');
  await expect(location).toHaveValue('');
  await expect(available).not.toBeChecked();
  await expect(article).toHaveValue('tool');
  await expect(checkoutRows).toHaveCount(1);
  await expect(checkoutRows).toContainText('Messgerät');
  await expect(kind).toHaveValue('receive');
  await expect(movementRows).toHaveCount(1);
  await expect(movementRows).toContainText('LS-01');
});
