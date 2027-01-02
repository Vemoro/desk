import { expect,test } from '@playwright/test';
import { holdRoute,signIn } from './session';

for(const mobile of [false,true]) {
  test.describe(mobile?'Kontaktimport am Smartphone':'Kontaktimport mit Tastatur',()=>{
    test.use({viewport:mobile?{width:390,height:844}:{width:1440,height:950},isMobile:mobile,hasTouch:mobile});
    const status=mobile ? 502 : 409;
    test(`Teilabbruch (HTTP ${status}) aktualisiert die Kontakte und erlaubt einen erneuten Import`,async({page})=>{
      let imports=0;
      const first=holdRoute();
      const contacts=[
        {id:'10000000-0000-4000-8000-000000000001',name:'Muster Kontakt Teilfortschritt',email:'',phone:'',notes:''},
        {id:'10000000-0000-4000-8000-000000000002',name:'Muster Kontakt nach Wiederholung',email:'',phone:'',notes:''},
      ];
      await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
      await page.route('**/api/v1/haben/contacts/import',route=>{
        imports++;
        if(imports===1) return first.resolve(route);
        return route.fulfill({status:201,json:{imported:1}});
      });
      await page.route('**/api/v1/contacts?*',async route=>{
        const upstream=await route.fetch();
        const json=await upstream.json();
        await route.fulfill({response:upstream,json:[...json,...contacts.slice(0,imports)]});
      });
      await signIn(page);
      if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
      const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
      const contactsEntry=navigation.getByRole('button',{name:'Kontakte',exact:true});
      if(mobile) await contactsEntry.tap();
      else await contactsEntry.press('Enter');
      const start=page.getByRole('button',{name:'Aus Haben importieren',exact:true});
      await expect(start).toBeVisible();
      if(mobile) await start.tap();
      else await start.press('Enter');

      const pending=await first.request;
      if(!mobile) {
        const projectsEntry=navigation.getByRole('button',{name:'Projekte',exact:true});
        await projectsEntry.press('Enter');
        await contactsEntry.press('Enter');
        await expect(start).toHaveAttribute('aria-disabled','true');
        await projectsEntry.press('Enter');
      }
      const reason=mobile ? ' HABEN antwortet mit HTTP 503.' : '';
      await pending.fulfill({status,json:{code:'haben_contact_import_incomplete',imported:1,
        error:`Haben-Kontaktimport unvollständig. 1 Kontakt wurde übernommen.${reason} Starte den Import erneut.`}});
      const incomplete=page.getByRole('alert').filter({hasText:'Haben-Kontaktimport unvollständig'});
      await expect(incomplete).toContainText(`1 Kontakt wurde übernommen.${reason}`);
      if(!mobile) await contactsEntry.press('Enter');
      await expect(page.getByText('Haben-Kontakte importiert.',{exact:true})).toHaveCount(0);
      await expect(page.getByRole('button',{name:contacts[0].name,exact:true})).toBeVisible();
      await expect(page.getByRole('button',{name:contacts[1].name,exact:true})).toHaveCount(0);

      if(mobile) await start.tap();
      else await start.press('Enter');
      await expect(incomplete).toHaveCount(0);
      await expect(page.getByRole('status').filter({hasText:'Haben-Kontakte importiert.'})).toBeVisible();
      for(const row of contacts) {
        await expect(page.getByRole('button',{name:row.name,exact:true})).toHaveCount(1);
      }
      expect(imports).toBe(2);
    });
  });
}
