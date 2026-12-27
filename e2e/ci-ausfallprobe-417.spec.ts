import { expect,test } from '@playwright/test';

test('Absichtlicher Browserfehler für den CI-Abnahmenachweis',async({page})=>{
  await page.goto('/');
  expect(true,'Dieser Fehler ist für die Workflow-Gegenprobe beabsichtigt').toBe(false);
});
