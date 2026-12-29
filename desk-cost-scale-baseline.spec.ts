import { expect,test } from '@playwright/test';
import { project,signIn } from './session';
test('Kostenlisten mit großen Datenmengen auf main messen',async({page})=>{
  test.setTimeout(120000);
  await signIn(page);
  const cdp=await page.context().newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate',{rate:4});
  await page.evaluate(()=>{
    const timings:number[]=[];
    Object.assign(window,{deskProbeTimings:timings});
    new PerformanceObserver(list=>timings.push(...list.getEntries().map(entry=>Math.round(entry.duration))))
      .observe({entryTypes:['longtask']});
  });
  const result=[];
  for(const name of ['global','projekt']) {
    if(name==='global') await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    else {
      await project(page,'Büroinstallation Westflügel');
      await page.getByRole('link',{name:'Controlling'}).click();
    }
    const search=page.getByRole('searchbox',{name:'Belege suchen'});
    const table=page.getByRole('table').filter({hasText:'Materialprobe'}).first();
    const rows=table.locator('tbody > tr');
    await expect(rows).toHaveCount(process.env.DESK_SCALE_CANDIDATE?50:name==='global'?1703:1201);
    const nodes=await table.evaluate(el=>el.querySelectorAll('*').length);
    await search.fill(name==='global'?'MUSTER-SKALA-1700':'MUSTER-SKALA-1200');
    await expect(rows).toHaveCount(1);
    const start=Date.now();
    await search.fill('');
    await expect(rows).toHaveCount(process.env.DESK_SCALE_CANDIDATE?50:name==='global'?1703:1201);
    const ms=Date.now()-start;
    const longTasks=await page.evaluate(()=>((window as unknown as {deskProbeTimings:number[]}).deskProbeTimings).splice(0));
    result.push({name,rows:await rows.count(),nodes,resetMs:ms,topLongTask:Math.max(...longTasks,0)});
  }
  console.info(JSON.stringify(result));
});