import { chromium, expect } from '@playwright/test';
import { demoOrigin, guestEmail } from './settings';

const origin = demoOrigin(process.env.DESK_DEMO_ORIGIN);
const password = process.env.DESK_DEMO_GUEST_PASSWORD;
if (!password) throw new Error('Gastpasswort für die Browserprüfung setzen.');

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ baseURL:origin, locale:'de-DE' });
  await page.goto('/');
  await page.getByLabel('E-Mail', {exact:true}).fill(guestEmail);
  await page.getByLabel('Passwort', {exact:true}).fill(password);
  await page.getByRole('button', {name:'Anmelden',exact:true}).click();
  const navigation = page.getByRole('navigation', {name:'Hauptnavigation'});
  await expect(page.getByRole('heading', {name:'Übersicht',exact:true})).toBeVisible();
  await navigation.getByRole('button', {name:'Projekte',exact:true}).click();
  await expect(page.getByRole('button', {name:'Büroinstallation Westflügel',exact:true})).toBeVisible();
  await page.getByRole('button', {name:'Veranstaltungsbetreuung im Kulturhaus',exact:true}).click();
  await expect(page.getByLabel('Rechnungsreferenz', {exact:true})).toHaveValue('DEMO-RE-101');
  await page.getByRole('link', {name:'Kanban',exact:true}).click();
  await expect(page.getByRole('region', {name:'Erledigt',exact:true}).getByRole('button', {name:/Technikbedarf abgleichen/})).toBeVisible();
  await page.getByRole('link', {name:'Ressourcen & Kalkulation',exact:true}).click();
  await expect(page.getByRole('heading', {name:'Ressourcenplanung',exact:true})).toBeVisible();
  await expect(page.getByText('Geplantes Material', {exact:true})).toBeVisible();
  await page.getByRole('link', {name:'Controlling',exact:true}).click();
  await expect(page.getByRole('row').filter({hasText:'DEMO-BEL-101'})).toContainText('Verwendetes Material');
  await navigation.getByRole('button', {name:'Projektlager',exact:true}).click();
  const journal = page.locator('section.panel').filter({has:page.getByRole('heading', {name:'Lagerbewegungen',exact:true})});
  for (const action of ['Wareneingang','Ausgabe','Rückgabe','Verbrauch']) {
    await expect(journal.getByRole('cell', {name:action,exact:true}).first()).toBeVisible();
  }
  await page.getByRole('button', {name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading', {name:'Anmelden',exact:true})).toBeVisible();
  console.log('Demo-Kernablauf vom Login bis zur Rechnungsreferenz im Chromium geprüft.');
} finally {
  await browser.close();
}
