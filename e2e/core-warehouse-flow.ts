import { expect, type Locator, type Page } from '@playwright/test';
import { chooseObject } from './session';

type NamedRecord={id:string;name:string};
type Article=NamedRecord & {label:string};
type Movement='Wareneingang'|'Ausgabe'|'Rückgabe'|'Verbrauch';

function panel(page:Page,title:string) {
  return page.locator('section.panel').filter({has:page.getByRole('heading',{name:title,exact:true})});
}

async function openWarehouse(page:Page) {
  await page.getByRole('navigation',{name:'Hauptnavigation'})
    .getByRole('button',{name:'Projektlager',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Projektlager',exact:true})).toBeVisible();
}

function articleRows(page:Page,section:Locator,warehouse:NamedRecord,item:Article) {
  return section.getByRole('table').getByRole('row')
    .filter({has:page.getByRole('cell',{name:item.label,exact:true})})
    .filter({has:page.getByRole('cell',{name:warehouse.name,exact:true})});
}

async function expectPhysicalStock(page:Page,stock:Locator,warehouse:NamedRecord,item:Article,quantity:number) {
  const row=articleRows(page,stock,warehouse,item);
  await expect(row.locator('[data-label="Physisch"]')).toHaveText(String(quantity));
}

async function filterProjectLocation(section:Locator,project:NamedRecord,warehouse:NamedRecord) {
  await section.getByLabel('Projekt filtern',{exact:true}).selectOption(project.id);
  await section.getByLabel('Lagerort filtern',{exact:true}).selectOption(warehouse.id);
}

async function expectMovement(page:Page,history:Locator,project:NamedRecord,warehouse:NamedRecord,item:Article,
  movement:Movement,quantity:number) {
  const row=articleRows(page,history,warehouse,item)
    .filter({has:page.getByRole('cell',{name:movement,exact:true})})
    .filter({has:page.getByRole('link',{name:project.name,exact:true})});
  await expect(row).toBeVisible();
  await expect(row.getByRole('link',{name:project.name,exact:true})).toHaveAttribute('href',`#projects/${project.id}`);
  await expect(row.locator('[data-label="Menge"]')).toHaveText(String(quantity));
}

export async function receiveProjectMaterials(page:Page,project:NamedRecord,warehouse:NamedRecord,
  equipment:Article,consumable:Article):Promise<void> {
  await openWarehouse(page);
  const stock=panel(page,'Bestand je Lagerort');
  const history=panel(page,'Lagerbewegungen');
  await filterProjectLocation(history,project,warehouse);

  const receiveSummary=page.locator('summary').filter({hasText:/^Wareneingang$/});
  const receipt=stock.locator('details').filter({has:receiveSummary});
  await receipt.locator('summary').click();
  const article=receipt.getByRole('combobox',{name:'Artikel',exact:true});
  for(const [item,quantity] of [[equipment,1],[consumable,4]] as const) {
    await chooseObject(page,article,item.label);
    await expect(article).toHaveAttribute('data-choice-value',item.id);
    await receipt.getByLabel('Lagerort',{exact:true}).selectOption(warehouse.id);
    await receipt.getByLabel('Projektbezug',{exact:true}).selectOption(project.id);
    await receipt.getByLabel('Menge',{exact:true}).fill(String(quantity));
    await receipt.getByRole('button',{name:'Wareneingang buchen',exact:true}).click();
    await expectPhysicalStock(page,stock,warehouse,item,quantity);
    await expectMovement(page,history,project,warehouse,item,'Wareneingang',quantity);
  }
}

export async function bookProjectMovements(page:Page,project:NamedRecord,warehouse:NamedRecord,
  equipment:Article,consumable:Article,reservations:{equipment:string;consumable:string}):Promise<void> {
  await openWarehouse(page);
  const stock=panel(page,'Bestand je Lagerort');
  const checkouts=panel(page,'Offene Ausgaben');
  const history=panel(page,'Lagerbewegungen');
  await filterProjectLocation(history,project,warehouse);
  await filterProjectLocation(checkouts,project,warehouse);
  await checkouts.getByLabel('Artikel filtern',{exact:true}).selectOption(equipment.id);

  const checkout=articleRows(page,checkouts,warehouse,equipment)
    .filter({has:page.getByRole('link',{name:project.name,exact:true})});
  await expect(checkout).toHaveCount(0);
  await expectPhysicalStock(page,stock,warehouse,equipment,1);
  await expectPhysicalStock(page,stock,warehouse,consumable,4);

  const bookingSummary=page.locator('summary').filter({hasText:/^Ausgabe, Rückgabe oder Verbrauch$/});
  const booking=stock.locator('details').filter({has:bookingSummary});
  await booking.locator('summary').click();
  for(const [movement,reservationId,item,physical] of [
    ['Ausgabe',reservations.equipment,equipment,0],
    ['Rückgabe',reservations.equipment,equipment,1],
    ['Verbrauch',reservations.consumable,consumable,3],
  ] as const) {
    await booking.getByLabel('Bewegungsart',{exact:true}).selectOption({label:movement});
    await booking.getByLabel('Projektreservierung',{exact:true}).selectOption(reservationId);
    await booking.getByLabel('Menge',{exact:true}).fill('1');
    await booking.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
    await expectPhysicalStock(page,stock,warehouse,item,physical);
    await expectMovement(page,history,project,warehouse,item,movement,1);
    if(movement==='Ausgabe') {
      await expect(checkout).toBeVisible();
      await expect(checkout.locator('[data-label="Ausgegeben"]')).toHaveText('1');
    } else if(movement==='Rückgabe') {
      await expect(checkout).toHaveCount(0);
    }
  }
  await expect(articleRows(page,history,warehouse,equipment)).toHaveCount(3);
  await expect(articleRows(page,history,warehouse,consumable)).toHaveCount(2);
}
