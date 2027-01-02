import { expect,test,type Page } from '@playwright/test';
import type { HabenCostDayInput, HabenCostDayResponse } from '../src/server/haben-cost-day-contract';
import { holdRoute,signIn } from './session';

const endpoint='**/api/v1/integrations/haben/costs/day';
const statusEndpoint=endpoint+'/status';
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

async function openDayDialog(page:Page) {
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:false,habenCosts:true,zammad:false}}));
  await signIn(page);
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.tap();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen'}).click();
  return page.getByRole('dialog',{name:'Haben-Ist-Kosten abrufen'});
}

async function openDayImport(page:Page) {
  const dialog=await openDayDialog(page);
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
  const status=page.route(statusEndpoint,route=>route.fulfill({json:{
    operation:phase==='verify' || phase==='done' ? {id,day:date,phase,imported:phase==='done'?count:null} : null,
  }}));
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
  return {route:Promise.all([route,status]),releasePreparation,actions,commits:()=>commits};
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


test('Verlorene Abschlussantwort wird nach Neuladen ohne erneute Bestätigung sichtbar',async({page})=>{
  const simulate=simulateDay(page,1,true);
  await simulate.route;
  const dialog=await openDayImport(page);
  await dialog.getByRole('button',{name:'Vorschau laden'}).click();
  await dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Setze die Übernahme fort');
  expect(simulate.commits()).toBe(1);
  const completedActions=[...simulate.actions];
  await page.reload();
  await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen'}).click();
  await expect(dialog.getByRole('status')).toContainText('Neu übernommene Zeilen: 1');
  expect(simulate.actions).toEqual(completedActions);
});

test('Nach Neuladen zeigt der Tagesimport das gespeicherte Ergebnis ohne neuen Abruf',async({page})=>{
  const result={id,day:date,phase:'done',imported:0};
  let posts=0;
  await page.route(statusEndpoint,route=>route.fulfill({json:{operation:result}}));
  await page.route(endpoint,route=>{posts++;return route.abort();});
  const dialog=await openDayDialog(page);
  await expect(dialog.getByRole('status')).toContainText('Neu übernommene Zeilen: 0');
  await page.reload();
  await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen'}).click();
  await expect(dialog.getByRole('status')).toContainText('Buchungstag 20.03.2026 abgeschlossen.');
  await expect(dialog.getByRole('button',{name:'Übernahme fortsetzen'})).toHaveCount(0);
  expect(posts).toBe(0);
});

test('Ein wieder geöffneter Prüfstand wird erst auf Aktion fortgesetzt',async({page})=>{
  const actions:HabenCostDayInput[]=[];
  await page.route(statusEndpoint,route=>route.fulfill({json:{operation:{id,day:date,phase:'verify',imported:null}}}));
  await page.route(endpoint,route=>{
    const action=route.request().postDataJSON() as HabenCostDayInput;
    actions.push(action);
    return route.fulfill({json:{id,day:date,phase:'done',origin,dimension:'kost2',count:1,rows:[],blockedReason:null,imported:1}});
  });
  const dialog=await openDayDialog(page);
  const resume=dialog.getByRole('button',{name:'Übernahme fortsetzen'});
  await expect(resume).toBeVisible();
  expect(actions).toEqual([]);
  await resume.press('Enter');
  await expect(dialog).toHaveCount(0);
  expect(actions).toEqual([{action:'confirm',id}]);
});

test('Bei Statusfehler und neuerem Tagesimport muss Desk erst den gültigen Stand anzeigen',async({page})=>{
  const actions:HabenCostDayInput[]=[];
  let reads=0;
  await page.route(statusEndpoint,route=>{
    reads++;
    if(reads===1) return route.fulfill({status:503,json:{error:'Muster Fehler'}});
    return route.fulfill({json:{operation:reads===2?null:{id,day:date,phase:'done',imported:1}}});
  });
  await page.route(endpoint,route=>{
    const action=route.request().postDataJSON() as HabenCostDayInput;
    actions.push(action);
    if(actions.length===1) return route.fulfill({status:409,json:{error:'Der Tagesimport wurde geändert.',code:'haben_day_state_changed'}});
    return route.fulfill({json:{id,day:date,phase:action.action==='start'?'prepare':'ready',count:1,
      origin,dimension:'kost2',rows:[costRow(0)],blockedReason:null,imported:null}});
  });
  const dialog=await openDayDialog(page);
  await expect(dialog.getByRole('alert')).toContainText('Tagesimport-Status konnte nicht geladen werden');
  await expect(dialog.getByRole('button',{name:'Vorschau laden'})).toHaveCount(0);
  await dialog.getByRole('button',{name:'Status erneut laden'}).click();
  const from=dialog.getByLabel('Buchungsdatum von');
  const to=dialog.getByLabel('Buchungsdatum bis');
  await from.fill(date);
  await to.fill(date);
  await dialog.getByRole('button',{name:'Vorschau laden'}).click();
  await expect(dialog.getByRole('status')).toContainText('Neu übernommene Zeilen: 1');
  expect(actions).toEqual([{action:'start',day:date,expected:null}]);
  await dialog.getByRole('button',{name:'Neuen Abruf beginnen'}).click();
  await dialog.getByRole('button',{name:'Vorschau laden'}).click();
  await expect(dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'})).toBeVisible();
  expect(actions).toEqual([{action:'start',day:date,expected:null},
    {action:'start',day:date,expected:{id,phase:'done'}},{action:'advance',id}]);
});


for(const scenario of [
  {code:'haben_day_stale',message:'Die Tagesvorschau wurde geändert oder ist abgelaufen. Lade sie erneut.'},
  {code:'haben_cost_preview_conflict',message:'Die Ist-Kosten haben sich seit der Vorschau geändert.'},
  {code:'haben_day_source_changed',message:'Die Haben-Verbindung wurde seit der Vorschau geändert.'},
]) {
  test(`Wiederaufnahme meldet ${scenario.code} und ermöglicht einen neuen Abruf`,async({page})=>{
    let reads=0;
    await page.route(statusEndpoint,route=>{
      reads++;
      const operation=reads===1 || scenario.code==='haben_cost_preview_conflict' ? {id,day:date,phase:'verify',imported:null} : null;
      return route.fulfill({json:{operation}});
    });
    await page.route(endpoint,route=>route.fulfill({status:409,json:{error:scenario.message,code:scenario.code}}));
    const dialog=await openDayDialog(page);
    const resume=dialog.getByRole('button',{name:'Übernahme fortsetzen'});
    await resume.click();
    await expect(dialog.getByRole('alert')).toContainText(scenario.message);
    await expect(resume).toHaveCount(0);
    if(scenario.code!=='haben_day_stale') {
      await expect(dialog.getByRole('status')).toContainText('neue Vorschau erforderlich');
      expect(reads).toBe(scenario.code==='haben_cost_preview_conflict'?2:1);
      await dialog.getByRole('button',{name:'Neuen Abruf beginnen'}).click();
    } else {
      expect(reads).toBe(2);
    }
    await expect(dialog.getByRole('button',{name:'Vorschau laden'})).toBeVisible();
  });
}

for(const afterConflict of ['same','newer','done','expired','status-error'] as const) {
  test('Vorschaukonflikt im geöffneten Dialog: '+afterConflict,async({page})=>{
    const newerId='22222222-2222-4222-8222-222222222222';
    let phase:HabenCostDayResponse['phase']='prepare';
    let reads=0;
    const actions:HabenCostDayInput[]=[];
    const currentId=afterConflict==='newer'?newerId:id;
    const currentPhase=afterConflict==='done'?'done':'verify';
    const expected=afterConflict==='expired'?null:{id:currentId,phase:currentPhase};
    await page.route(statusEndpoint,route=>{
      reads++;
      if(afterConflict==='status-error' && reads===2) {
        return route.fulfill({status:503,json:{error:'Muster-Statusfehler'}});
      }
      const operation=phase==='verify' && expected ? {...expected,day:date,imported:currentPhase==='done'?1:null} : null;
      return route.fulfill({json:{operation}});
    });
    await page.route(endpoint,route=>{
      const action=route.request().postDataJSON() as HabenCostDayInput;
      actions.push(action);
      if(action.action==='start') phase='prepare';
      else if(action.action==='confirm') phase='verify';
      else if(phase==='verify') return route.fulfill({status:409,json:{
        error:'Die Haben-Vorschau ist nicht mehr aktuell. Prüfe den Zeitraum erneut.',code:'haben_cost_preview_conflict',
      }});
      else phase='ready';
      return route.fulfill({json:{id,day:date,phase,origin,dimension:'kost2',count:1,
        rows:phase==='ready'?[costRow(0)]:[],blockedReason:null,imported:null}});
    });
    const dialog=await openDayImport(page);
    const inspect=dialog.getByRole('button',{name:'Vorschau laden'});
    const confirm=dialog.getByRole('button',{name:'Geprüfte Zeilen übernehmen'});
    await inspect.click();
    await confirm.click();
    const conflict=dialog.getByText('Die Haben-Vorschau ist nicht mehr aktuell.',{exact:false});
    await expect(conflict).toBeFocused();
    if(afterConflict==='status-error') {
      await expect(dialog.getByText('Der Tagesimport-Status konnte nicht geladen werden.')).toBeVisible();
      await expect(inspect).toHaveCount(0);
      await dialog.getByRole('button',{name:'Status erneut laden'}).click();
      await expect(conflict).toBeVisible();
    }
    const resume=dialog.getByRole('button',{name:'Übernahme fortsetzen'});
    const restart=dialog.getByRole('button',{name:'Neuen Abruf beginnen'});
    const from=dialog.getByLabel('Buchungsdatum von');
    if(afterConflict==='expired') {
      await expect(inspect).toBeVisible();
      await expect(conflict).toBeFocused();
      await expect(restart).toHaveCount(0);
    } else {
      await expect(restart).toBeVisible();
      if(afterConflict==='newer') await expect(resume).toBeVisible();
      else await expect(resume).toHaveCount(0);
      if(afterConflict==='done') await expect(dialog.getByRole('status')).toContainText('Neu übernommene Zeilen: 1');
      await restart.press('Enter');
      await expect(from).toBeFocused();
    }
    expect(actions.map(action=>action.action)).toEqual(['start','advance','confirm','advance']);
    await expect(from).toHaveValue(date);
    await expect(dialog.getByLabel('Buchungsdatum bis')).toHaveValue(date);
    await inspect.click();
    await expect(confirm).toBeVisible();
    expect(actions.slice(4)).toEqual([
      {action:'start',day:date,expected},{action:'advance',id},
    ]);
  });
}
