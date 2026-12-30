import { expect,test } from '@playwright/test';
import { signIn } from './session';

for(const viewport of [{width:1440,height:960},{width:390,height:844}]) {
  test(`Desk bleibt bei gesperrtem Speicher mit ${viewport.width} Pixeln bedienbar`,async({page})=>{
    const errors:Error[]=[];
    page.on('pageerror',error=>errors.push(error));
    await page.setViewportSize(viewport);
    await page.addInitScript(()=>{
      Object.defineProperty(window,'localStorage',{configurable:true,get(){
        throw new DOMException('Speicherzugriff gesperrt','SecurityError');
      }});
    });
    await signIn(page);
    const theme=page.locator('html');
    await expect(theme).toHaveAttribute('data-theme','light');

    const menu=page.getByRole('button',{name:'Menü',exact:true});
    const mobile=viewport.width<701;
    if(mobile) {
      await menu.click();
    } else {
      await page.getByRole('button',{name:'Seitenleiste einklappen'}).click();
      await expect(page.getByRole('button',{name:'Seitenleiste ausklappen'})).toBeVisible();
    }
    await page.getByRole('button',{name:'Dunkles Design'}).click();
    await expect(theme).toHaveAttribute('data-theme','dark');
    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
    await expect(page.getByRole('heading',{name:'Projekte',exact:true,level:1})).toBeVisible();
    if(mobile) await expect(menu).toHaveAttribute('aria-expanded','false');
    expect(errors).toEqual([]);
  });
}

test('Bei voller Quote wirken Anzeigeoptionen im Tab und der gespeicherte Stand bleibt erhalten',async({page})=>{
  const errors:Error[]=[];
  page.on('pageerror',error=>errors.push(error));
  await page.addInitScript(()=>{
    if(!sessionStorage.getItem('prefs-quote-vorbereitet')) {
      localStorage.setItem('desk-theme','dark');
      localStorage.setItem('desk-compact-sidebar','true');
      sessionStorage.setItem('prefs-quote-vorbereitet','1');
    }
    const original=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value) {
      if(this===localStorage && ['desk-theme','desk-compact-sidebar'].includes(key)) {
        throw new DOMException('Quote überschritten','QuotaExceededError');
      }
      return original.call(this,key,value);
    };
  });

  await signIn(page);
  const theme=page.locator('html');
  const expand=page.getByRole('button',{name:'Seitenleiste ausklappen'});
  await expect(theme).toHaveAttribute('data-theme','dark');
  await expect(expand).toBeVisible();
  await page.getByRole('button',{name:'Helles Design'}).click();
  await expand.click();
  await expect(theme).toHaveAttribute('data-theme','light');
  await expect(page.getByRole('button',{name:'Seitenleiste einklappen'})).toBeVisible();

  await page.setViewportSize({width:390,height:844});
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  await menu.click();
  await page.getByRole('button',{name:'Dunkles Design'}).click();
  await expect(theme).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Helles Design'}).click();
  await expect(theme).toHaveAttribute('data-theme','light');

  await page.reload();
  await expect(menu).toHaveAttribute('aria-expanded','false');
  await page.setViewportSize({width:1440,height:960});
  await expect(theme).toHaveAttribute('data-theme','dark');
  await expect(expand).toBeVisible();
  expect(errors).toEqual([]);
});

test('Design und Leiste werden bei verfügbarem Speicher nach Neuladen wiederhergestellt',async({page})=>{
  await signIn(page);
  await page.getByRole('button',{name:'Dunkles Design'}).click();
  await page.getByRole('button',{name:'Seitenleiste einklappen'}).click();
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
  await expect(page.getByRole('button',{name:'Seitenleiste ausklappen'})).toBeVisible();
});
