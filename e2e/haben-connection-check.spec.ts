import { expect,test } from '@playwright/test';
import { holdRoute,signIn } from './session';

for(const mobile of [false,true]) {
  test.describe(mobile?'Haben-Prüfung am Smartphone':'Haben-Prüfung mit Tastatur',()=>{
    test.use({viewport:mobile?{width:390,height:844}:{width:1440,height:950},isMobile:mobile,hasTouch:mobile});
    test('Kontaktzugriff nur auf Aktion prüfen und alte Rückmeldung beim Wiederholen entfernen',async({page})=>{
      const first=holdRoute();
      const last=holdRoute();
      let calls=0;
      await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:true}}));
      await page.route('**/api/v1/integrations/haben/check',route=>{
        expect(route.request().postDataJSON()).toEqual({});
        calls++;
        if(calls===1) return first.resolve(route);
        if(calls===2) return last.resolve(route);
        return route.fulfill({json:{origin:'https://haben.example.test'}});
      });
      await signIn(page);
      if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
      const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
      await navigation.getByRole('button',{name:'Einstellungen',exact:true}).click();
      const integrations=page.getByRole('link',{name:/^Integrationen /});
      await integrations.click();
      const button=page.getByRole('button',{name:'Haben-Kontaktzugriff prüfen',exact:true});
      const busy=page.getByRole('button',{name:'Kontaktzugriff wird geprüft …',exact:true});
      const succeeded=page.getByRole('status').filter({hasText:'Kontaktzugriff auf'});
      const failure=page.getByRole('alert').filter({hasText:'kontakte:lesen'});
      await expect(page.getByText('Haben konfiguriert',{exact:true})).toBeVisible();
      expect(calls).toBe(0);
      if(mobile) await button.tap();
      else await button.press('Enter');
      const pending=await first.request;
      await expect(busy).toBeDisabled();
      if(!mobile) {
        await page.getByRole('link',{name:/^Team /}).press('Enter');
        await integrations.press('Enter');
        await expect(busy).toBeDisabled();
        await navigation.getByRole('button',{name:'Projekte',exact:true}).press('Enter');
        await navigation.getByRole('button',{name:'Einstellungen',exact:true}).press('Enter');
        await integrations.press('Enter');
        await expect(busy).toBeDisabled();
      }
      await pending.fulfill({json:{origin:'https://haben.example.test'}});
      await expect(succeeded).toHaveText('Kontaktzugriff auf https://haben.example.test bestätigt.');

      if(mobile) await button.tap();
      else await button.press('Enter');
      const retry=await last.request;
      await expect(succeeded).toHaveCount(0);
      await retry.fulfill({status:502,json:{error:'Prüfe das Tokenrecht kontakte:lesen.'}});
      await expect(failure).toBeVisible();
      if(mobile) await button.tap();
      else await button.press('Enter');
      await expect(succeeded).toBeVisible();
      await expect(failure).toHaveCount(0);
      expect(calls).toBe(3);
    });
  });
}
