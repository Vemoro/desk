import { chromium, expect, type Browser } from '@playwright/test';
import { demoOrigin, guestEmail } from './settings';

const origin = demoOrigin(process.env.DESK_DEMO_ORIGIN);
const password = process.env.DESK_DEMO_GUEST_PASSWORD;
if (origin !== 'http://localhost:4321' || !password) {
  throw new Error('Die Besucherprobe braucht den isolierten Demo-Gateway auf Loopback.');
}

async function visit(browser: Browser) {
  const page = await browser.newPage({ baseURL: origin, locale: 'de-DE' });
  const result = { ok: false, limited: 0, serverErrors: 0, elapsedMs: 0 };
  const started = Date.now();
  page.on('response', (response) => {
    if (new URL(response.url()).origin !== origin) return;
    if (response.status() === 429) result.limited++;
    if (response.status() >= 500) result.serverErrors++;
  });
  try {
    await page.goto('/', { timeout: 15_000 });
    await page.getByLabel('E-Mail', { exact: true }).fill(guestEmail, { timeout: 10_000 });
    await page.getByLabel('Passwort', { exact: true }).fill(password!, { timeout: 10_000 });
    await page.getByRole('button', { name: 'Anmelden', exact: true }).click({ timeout: 10_000 });
    await expect(page.getByRole('heading', { name: 'Übersicht', exact: true })).toBeVisible();
    await page.getByRole('navigation', { name: 'Hauptnavigation' })
      .getByRole('button', { name: 'Projekte', exact: true }).click({ timeout: 10_000 });
    await page.getByRole('button', { name: 'Veranstaltungsbetreuung im Kulturhaus', exact: true })
      .click({ timeout: 10_000 });
    await expect(page.getByLabel('Rechnungsreferenz', { exact: true })).toHaveValue('DEMO-RE-101');
    result.ok = true;
  } catch (error) {
    console.log(JSON.stringify({ diagnostic: error instanceof Error ? error.name : 'Unbekannt' }));
  } finally {
    result.elapsedMs = Date.now() - started;
    await page.close();
  }
  return result;
}

const browser = await chromium.launch();
try {
  for (const visitors of [3, 5]) {
    await Bun.sleep(1250);
    const visits = await Promise.all(Array.from({ length: visitors }, () => visit(browser)));
    await Bun.sleep(1250);
    const ready = await fetch(origin + '/api/v1/ready', { signal: AbortSignal.timeout(10_000) });
    console.log(JSON.stringify({
      visitors,
      completed: visits.filter((visit) => visit.ok).length,
      limited: visits.reduce((sum, visit) => sum + visit.limited, 0),
      serverErrors: visits.reduce((sum, visit) => sum + visit.serverErrors, 0),
      elapsedMs: visits.map((visit) => visit.elapsedMs),
      readyAfterward: ready.ok,
    }));
    if (!ready.ok) throw new Error('Demo nach der Besucherprobe nicht bereit.');
  }
} finally {
  await browser.close();
}
