import { strict as assert } from 'node:assert';
import { readFile, writeFile } from 'node:fs/promises';
import { chromium, expect } from '@playwright/test';

const action = process.argv[2];
assert.ok(action === 'create' || action === 'restart');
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
    await writeFile(projectFile, JSON.stringify(project), { mode: 0o600, flag: 'wx' });
    console.log('Browser sign-in, contact and project creation passed.');
  } else {
    const expected = JSON.parse(await readFile(projectFile, 'utf8'));
    await page.getByRole('button', { name: 'Projekte', exact: true }).first().click();
    await page.getByRole('button', { name: title, exact: true }).click();
    await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
    const response = await context.request.get('/api/v1/projects/' + expected.id);
    assert.equal(response.status(), 200);
    const saved = await response.json();
    assert.deepEqual({ id: saved.id, contact_id: saved.contact_id, name: saved.name }, expected);
    console.log('Fresh browser sign-in and persisted contact/project association passed.');
  }
} finally {
  await browser.close();
}
