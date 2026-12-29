import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const action = process.argv[2];
assert.ok(['create', 'upgrade', 'rollback'].includes(action));
const baseURL = process.env.DESK_ORIGIN;
const password = process.env.DESK_ADMIN_PASSWORD;
const projectFile = process.env.DESK_PROBE_PROJECT_FILE;
assert.ok(baseURL && password && projectFile);
const browser = await chromium.launch();
const context = await browser.newContext({ baseURL });
const page = await context.newPage();
const title = 'Büroinstallation ARM64';
const contactName = 'Muster Auftragsservice ARM64';

try {
  assert.equal((await context.request.get('/api/v1/projects')).status(), 401);
  await page.goto('/');
  await page.getByLabel('E-Mail').fill('admin@example.test');
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button', { name: 'Anmelden', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible();

  if (action === 'create') {
    await page.getByRole('button', { name: 'Kontakte', exact: true }).click();
    await page.getByText('Kontakt anlegen', { exact: true }).click();
    await page.getByLabel('Name', { exact: true }).fill(contactName);
    await page.getByRole('button', { name: 'Kontakt speichern' }).click();
    await expect(page.getByRole('status').getByText('Kontakt angelegt.', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Projekte', exact: true }).first().click();
    await page.getByText('Projekt anlegen', { exact: true }).click();
    await page.getByLabel('Projektname').fill(title);
    await page.getByLabel('Interessent').press('Enter');
    const choices = page.getByRole('dialog');
    await choices.getByRole('searchbox', { name: 'Einträge suchen' }).fill(contactName);
    await choices.getByRole('button').filter({ has: page.getByText(contactName, { exact: true }) }).click();
    await expect(choices).toBeHidden();
    await page.getByRole('button', { name: 'Projekt speichern' }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    await page.waitForURL(/#projects\/[a-f0-9-]+$/);
    const contacts = await context.request.get('/api/v1/contacts').then(response => response.json());
    const contact = contacts.find(row => row.name === contactName);
    assert.ok(contact?.id);
    const project = { id: page.url().split('/').at(-1), contact_id: contact.id, name: title };
    async function create(path, data) {
      const response = await context.request.post('/api/v1/' + path, { data, headers: { Origin: baseURL } });
      assert.equal(response.status(), 201, path);
      return response.json();
    }
    const location = await create('locations', { name: 'Musterlager ARM64' });
    const item = await create('items', { name: 'Musterband ARM64', code: 'ARM-BAND', kind: 'consumable' });
    const movement = await create('movements', {
      action: 'receive', item_id: item.id, location_id: location.id, project_id: project.id,
      quantity: 12, delivery_reference: 'ARM64-MUSTER-01',
    });
    const stock = await context.request.get('/api/v1/stock').then(response => response.json());
    const balance = stock.find(row => row.item_id === item.id && row.location_id === location.id);
    assert.deepEqual(balance, { item_id: item.id, location_id: location.id, physical: 12, reserved: 0, free: 12 });
    await writeFile(projectFile, JSON.stringify({ project, balance, movementId: movement.id }), { mode: 0o600, flag: 'wx' });
    console.log('0.4.0.0 initial browser sign-in, synthetic project and warehouse receipt passed.');
  } else {
    const expected = JSON.parse(await readFile(projectFile, 'utf8'));
    await page.getByRole('button', { name: 'Projekte', exact: true }).first().click();
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const response = await context.request.get('/api/v1/projects/' + expected.project.id);
    assert.equal(response.status(), 200);
    const saved = await response.json();
    assert.deepEqual({ id: saved.id, contact_id: saved.contact_id, name: saved.name }, expected.project);
    const stock = await context.request.get('/api/v1/stock').then(response => response.json());
    const balance = stock.find(row => row.item_id === expected.balance.item_id && row.location_id === expected.balance.location_id);
    const expectedBalance = action === 'upgrade' ? { ...expected.balance, minimum: null, below_minimum: false } : expected.balance;
    assert.deepEqual(balance, expectedBalance);
    const movements = await context.request.get('/api/v1/movements').then(response => response.json());
    const receipt = movements.find(row => row.id === expected.movementId);
    assert.equal(receipt.action, 'receive');
    assert.equal(receipt.project_id, expected.project.id);
    assert.equal(receipt.quantity, 12);
    assert.equal(receipt.delivery_reference, 'ARM64-MUSTER-01');
    console.log(action + ': browser sign-in, project, contact, warehouse receipt and stock passed.');
  }
} finally {
  await browser.close();
}
