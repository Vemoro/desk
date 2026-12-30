import { expect,test,type Page } from '@playwright/test';
import type { HabenCostDayInput, HabenCostDayResponse } from '../src/server/haben-cost-day-contract';
import { holdRoute,signIn } from './session';

const endpoint='**/api/v1/integrations/haben/costs/day';
const date='2026-03-20';
const id='11111111-1111-4111-8111-111111111111';
const origin='https://haben.example.test';

function costRow(index:number):HabenCostDayResponse['rows'][number] {
  return {
    id:String(index+1).padStart(8,'0')+'-0000-4000-8000-000000000001',
    entryId:id,bookingDate:date,costCenters:{kost1:null,kost2:'K-20'},amount:6000,currency:'EUR',
    documentId:null,reversesEntryId:null,replacesDocumentId:null,suggestedProjectId:null,
  };
}

async function openDayImport(page:Page) {
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:false,habenCosts:true,zammad:false}}));
  await signIn(page);
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen'}).click();
  const dialog=page.getByRole('dialog',{name:'Haben-Ist-Kosten abrufen'});
  await dialog.getByLabel('Buchungsdatum von').fill(date);
  await dialog.getByLabel('Buchungsdatum bis').fill(date);
  return dialog;
}

function simulateDay(page:Page,total:number,loseFinalResponse:boolean) {
  let phase:HabenCostDayResponse['phase']='prepare';
  let count=0;
  let commits=0;
  let pausePreparation=true;
  const actions:HabenCostDayInput[]=[];
  const held=holdRoute();
  function response(offset=0):HabenCostDayResponse {
    const rows=phase==='ready' ? Array.from({length:Math.min(100,count-offset)},(_,index)=>costRow(offset+index)) : [];
    return {phase,count,id,day:date,origin,dimension:'kost2',rows,blockedReason:null,imported:phase==='done'?count:null};
  }
  const route=page.route(endpoint,async route=>{
    const action=route.request().postDataJSON() as HabenCostDayInput;
    actions.push(action);
    if(action.action==='start') {
      expect(action.day).toBe(date);
      phase='prepare';
      count=0;
    }
    else expect(action.id).toBe(id);
    if(action.action==='preview') return route.fulfill({json:response(action.offset)});
    if(action.action==='confirm' && phase==='ready') {
      phase='verify';
      count=0;
    }
    if(action.action==='advance') {
      if(pausePreparation && phase==='prepare' && count===100) {
        pausePreparation=false;
        held.resolve(route);
        return;
      }
      count=Math.min(count+100,total);
      if(phase==='prepare' && count===total) phase='ready';
      else if(phase==='verify' && count===total) {
        phase='done';
        commits++;
        if(loseFinalResponse) return route.abort();
      }
    }
    return route.fulfill({json:response()});
  });
  async function releasePreparation() {
    const request=await held.request;
    count=200;
    await request.fulfill({json:response()});
  }
  return {route,releasePreparation,actions,commits:()=>commits};
}

for(const total of [501,1200]) {
  test(`Tagesimport für ${total} Zeilen über Vorschauseiten und eine Bestätigung`,async({page})=>{
    const simulate=simulateDay(page,total,total===501);
    await simulate.route;
    const dialog=await openDayImport(page);
    const confirm=dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'});
    await dialog.getByRole('button',{name:'Vorschau laden'}).click();
    await expect(dialog.getByRole('status')).toContainText('100 Zeilen gelesen');
    await expect(confirm).toHaveCount(0);
    expect(simulate.commits()).toBe(0);
    await simulate.releasePreparation();
    await expect(dialog.getByRole('heading',{name:'Vorschau der Buchungszeilen'})).toBeFocused();
    const pages=dialog.getByRole('navigation',{name:'Vorschauseiten'});
    await expect(pages).toContainText(`Zeilen 1–100 von ${total}`);
    const next=pages.getByRole('button',{name:'Weiter'});
    for(let offset=100;offset<total;offset+=100) {
      await next.click();
      await expect(pages).toContainText(`Zeilen ${offset+1}–${Math.min(offset+100,total)} von ${total}`);
      await expect(dialog.getByRole('row')).toHaveCount(Math.min(100,total-offset)+1);
    }
    await expect(next).toBeDisabled();
    await pages.getByRole('button',{name:'Zurück'}).click();
    await expect(next).toBeEnabled();
    if(total===501) {
      await dialog.getByRole('button',{name:'Vorschau laden'}).click();
      await expect(pages).toContainText('Zeilen 1–100 von 501');
      await expect(dialog.getByRole('button',{name:'Zeile 00000001'})).toBeVisible();
    }
    expect(simulate.actions.filter(action=>action.action==='confirm')).toHaveLength(0);
    expect(simulate.commits()).toBe(0);

    await confirm.click();
    if(total===501) {
      await expect(dialog.getByRole('alert')).toContainText('Setze die Übernahme fort');
      await dialog.getByRole('button',{name:'Übernahme fortsetzen'}).click();
    }
    await expect(dialog).toHaveCount(0);
    await expect(page.getByText('Haben-Ist-Kosten für den 20.03.2026 übernommen.',{exact:true})).toBeVisible();
    expect(simulate.commits()).toBe(1);
    expect(simulate.actions.filter(action=>action.action==='confirm')).toHaveLength(total===501?2:1);
  });
}

test('Eine abgelaufene Tagesvorschau erfordert einen neuen Start',async({page})=>{
  const actions:string[]=[];
  await page.route(endpoint,route=>{
    const {action}=route.request().postDataJSON() as HabenCostDayInput;
    actions.push(action);
    if(action==='confirm') return route.fulfill({status:409,json:{error:'Die Tagesvorschau ist abgelaufen.'}});
    return route.fulfill({json:{id,day:date,phase:action==='start'?'prepare':'ready',count:1,
      origin,dimension:'kost2',rows:[costRow(0)],blockedReason:null,imported:null}});
  });
  const dialog=await openDayImport(page);
  const inspect=dialog.getByRole('button',{name:'Vorschau laden'});
  await inspect.click();
  const confirm=dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'});
  await confirm.click();
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(dialog.getByRole('alert')).toContainText('Lade die Tagesvorschau erneut');
  await expect(confirm).toHaveCount(0);
  await inspect.click();
  await expect(confirm).toBeVisible();
  expect(actions).toEqual(['start','advance','confirm','start','advance']);
});
