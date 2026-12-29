import { test, expect, type Page } from '@playwright/test';
import type { HabenCostLine } from '../src/server/haben-cost-preview-contract';
import { signIn } from './session';

const endpoint='**/api/v1/integrations/haben/costs';
const origin='https://haben.example.test';
const range={from:'2026-03-01',to:'2026-03-31'};
const line:HabenCostLine={
  id:'9d6f002c-95fb-4b79-9c70-59c36cf7dd05',entryId:'68815a91-3f75-4373-ba60-f83223d0ce78',
  bookingDate:'2026-03-20',costCenters:{kost1:'K-20',kost2:'K-300'},amount:-6040,currency:'EUR',
  documentId:'a2582211-9ee3-495f-b1db-2efc24ef879d',reversesEntryId:'340d4934-0e61-4bd0-9c3e-454d34a98cef',replacesDocumentId:null,
};

async function openCosts(page:Page,enabled:boolean,email?:string) {
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:false,habenCosts:enabled,zammad:false}}));
  await signIn(page,email);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  return page.getByRole('button',{name:'Haben-Ist-Kosten abrufen',exact:true});
}

test('Haben-Import erfordert Einrichtung und Administrationsrolle',async({page,browser})=>{
  const disabled=await openCosts(page,false);
  await expect(disabled).toHaveCount(0);
  const memberContext=await browser.newContext({baseURL:new URL(page.url()).origin});
  try {
    const member=await openCosts(await memberContext.newPage(),true,'noah@example.test');
    await expect(member).toHaveCount(0);
  } finally {
    await memberContext.close();
  }
});

test('Haben-Vorschau zeigt Gegenbuchungen und erzwingt neue Prüfung vor der Übernahme',async({page})=>{
  const attempts:unknown[]=[];
  let previewCount=0;
  let imported=false;
  await page.route(endpoint+'/preview',route=>{
    expect(route.request().postDataJSON()).toEqual(range);
    previewCount++;
    return route.fulfill({json:{
      origin,dimension:'kost2',rows:[{...line,suggestedProjectId:null}],
      blockedReason:previewCount===1?'Haben-CSV-Kosten sind vorhanden.':null,
      revision:previewCount===1?null:String(previewCount).repeat(64),
    }});
  });
  await page.route(endpoint+'/confirm',route=>{
    attempts.push(route.request().postDataJSON());
    if(attempts.length===1) return route.fulfill({status:409,json:{error:'Die Haben-Vorschau ist nicht mehr aktuell.'}});
    imported=true;
    return route.fulfill({json:{imported:1}});
  });
  await page.route('**/api/v1/costs?*',route=>route.fulfill({json:imported?[{
    id:'desk-cost',reference:origin+'#'+line.id,source:'haben-api',name:'Haben-Gegenbuchung',
    cents:line.amount,cost_center:'K-300',project_id:null,
  }]:[]}));
  await page.route(endpoint+'/desk-cost',route=>route.fulfill({json:line}));
  const trigger=await openCosts(page,true);
  await trigger.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Haben-Ist-Kosten abrufen'});
  const from=dialog.getByLabel('Buchungsdatum von');
  const to=dialog.getByLabel('Buchungsdatum bis');
  const inspect=dialog.getByRole('button',{name:'Vorschau laden'});
  const confirm=dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'});
  await expect(from).toBeFocused();
  await from.fill(range.from);
  await to.fill(range.to);
  await inspect.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Haben-CSV-Kosten');
  await expect(dialog.getByRole('heading',{name:'Vorschau der Buchungszeilen'})).toBeFocused();
  await expect(dialog.getByRole('row').filter({hasText:'Gegenbuchung'})).toContainText('K-300');
  await expect(dialog.getByRole('row').filter({hasText:'Gegenbuchung'})).toContainText('-60,40');
  await dialog.getByRole('button',{name:'Zeile '+line.id.slice(0,8)}).press('Enter');
  await expect(dialog.getByText('Beleg-ID '+line.documentId,{exact:true})).toBeVisible();
  await expect(dialog.getByText('Gegenbuchung zu '+line.reversesEntryId,{exact:true})).toBeVisible();
  await expect(confirm).toHaveCount(0);
  expect(attempts).toHaveLength(0);

  await inspect.press('Enter');
  await expect(confirm).toBeVisible();
  await to.fill('2026-04-01');
  await expect(confirm).toHaveCount(0);
  await to.fill(range.to);
  await inspect.press('Enter');
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('Lade die Vorschau erneut');
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(to).toHaveValue(range.to);
  await expect(confirm).toHaveCount(0);

  await inspect.press('Enter');
  await confirm.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  expect(attempts).toEqual([{...range,revision:'3'.repeat(64)},{...range,revision:'4'.repeat(64)}]);
  await page.getByRole('button',{name:'Buchungsdetails'}).click();
  const details=page.getByRole('dialog',{name:'Haben-Buchungsdetails'});
  await expect(details.getByText(line.documentId!,{exact:true})).toBeVisible();
  await expect(details.getByText(line.reversesEntryId!,{exact:true})).toBeVisible();
});
