import { expect,test } from '@playwright/test';
import { signIn } from './session';
const rows=Array.from({length:100},(_,i)=>({
  id:String(i+1).padStart(8,'0')+'-0000-4000-8000-000000000001',
  entryId:'00000000-0000-4000-8000-000000000002',bookingDate:'2026-03-20',
  costCenters:{kost1:'K-20',kost2:'K-300'},amount:6040+i,currency:'EUR',
  documentId:null,reversesEntryId:null,replacesDocumentId:null,suggestedProjectId:null,
}));
const origin='https://haben.example.test';
const end='**/api/v1/integrations/haben/costs';
for(const theme of ['hell','dunkel']) for(const device of ['desktop','handy']) {
  test(theme+' '+device,async({page})=>{
    await page.setViewportSize(device==='desktop'?{width:1440,height:950}:{width:375,height:812});
    await page.clock.setFixedTime(new Date('2026-03-20T10:00:00Z'));
    await page.route('**/api/v1/integrations',r=>r.fulfill({json:{haben:false,habenCosts:true,zammad:false}}));
    await page.route(end+'/preview',r=>r.fulfill({json:{origin,dimension:'kost2',rows,blockedReason:null,revision:'a'.repeat(64)}}));
    await page.route(end+'/day',r=>{
      const preparing=r.request().postDataJSON().action==='start';
      return r.fulfill({json:{id:'00000000-0000-4000-8000-000000000003',day:'2026-03-20',
        origin,dimension:'kost2',phase:preparing?'prepare':'ready',count:preparing?0:501,
        rows:preparing?[]:rows,blockedReason:null,imported:null}});
    });
    await signIn(page);
    if(device==='handy') await page.getByRole('button',{name:'Menü',exact:true}).click();
    if(theme==='dunkel') await page.getByRole('button',{name:'Dunkles Design'}).click();
    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    await page.getByRole('button',{name:'Haben-Ist-Kosten abrufen'}).click();
    const dialog=page.getByRole('dialog',{name:'Haben-Ist-Kosten abrufen'});
    await dialog.getByLabel('Buchungsdatum von').fill('2026-03-20');
    await dialog.getByLabel('Buchungsdatum bis').fill('2026-03-20');
    await dialog.getByRole('button',{name:'Vorschau laden'}).click();
    await expect(dialog.getByRole('heading',{name:'Vorschau der Buchungszeilen'})).toBeFocused();
    await page.screenshot({path:process.env.DESK492_SHOTS+'/'+theme+'-'+device+'.png',animations:'disabled'});
  });
}
