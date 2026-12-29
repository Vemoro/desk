import { expect,test } from '@playwright/test';
import { project,signIn } from './session';
for(const theme of ['hell','dunkel']) for(const device of ['desktop','handy']) {
  test(theme+' '+device,async({page})=>{
    test.setTimeout(90000);
    await page.setViewportSize({width:1440,height:950});
    await page.clock.setFixedTime(new Date('2026-03-20T10:00:00Z'));
    await signIn(page);
    if(theme==='dunkel') await page.getByRole('button',{name:'Dunkles Design'}).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme',theme==='hell'?'light':'dark');
    await page.setViewportSize(device==='desktop'?{width:1440,height:950}:{width:375,height:812});
    const nav=page.getByRole('navigation',{name:'Hauptnavigation'});
    async function menu() {
      if(device==='handy') await page.getByRole('button',{name:'Menü',exact:true}).click();
    }
    await menu();
    await nav.getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Belege und Zuordnung'})).toBeVisible();
    await expect(page.getByText('Materialprobe 1201',{exact:true})).toBeAttached();
    await page.screenshot({path:process.env.DESK_COST_SCALE_IMAGES+'/global-'+theme+'-'+device+'.png',animations:'disabled'});
    await menu();
    await project(page,'Büroinstallation Westflügel');
    await page.getByRole('link',{name:'Controlling'}).click();
    await expect(page.getByRole('heading',{name:'Belegbezogene Ist-Kosten'})).toBeVisible();
    await expect(page.getByText('Materialprobe 0001',{exact:true})).toBeAttached();
    if(device==='handy') await page.getByRole('heading',{name:'Belegbezogene Ist-Kosten'}).evaluate(element=>element.scrollIntoView({block:'start'}));
    await page.screenshot({path:process.env.DESK_COST_SCALE_IMAGES+'/projekt-'+theme+'-'+device+'.png',animations:'disabled'});
    if(process.env.DESK_SCALE_CANDIDATE) {
      const pages=page.getByRole('navigation',{name:'Belegseiten'});
      const next=pages.getByRole('button',{name:'Weiter'});
      await page.evaluate(()=>window.scrollTo(0,2000));
      await expect(next).toBeInViewport();
      await next.press('Enter');
      await expect(pages).toContainText('Belege 51–100 von 1201');
      await expect(next).toBeFocused();
      await expect(page.getByText('Materialprobe 0051',{exact:true})).toBeAttached();
    }
  });
}
