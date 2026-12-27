import { expect,test,type Page } from '@playwright/test';
import { holdRoute,projectByName,settleResponse,signIn } from './session';

async function prepare(page:Page,day:string) {
  await signIn(page);
  const project=await projectByName(page,'Büroinstallation Westflügel');
  const headers={Origin:new URL(page.url()).origin};
  async function create(path:string,data:object) {
    const response=await page.request.post('/api/v1/'+path,{headers,data});
    expect(response.status(),await response.text()).toBe(201);
    return await response.json() as {id:string};
  }
  const item=await create('items',{name:'Muster-Montagekoffer',code:'MUSTER-415-'+day,kind:'equipment'});
  const location=await create('locations',{name:'Muster Hauptlager '+day});
  const other=await create('locations',{name:'Muster Außenlager '+day});
  for(const [place,quantity] of [[location,4],[other,8]] as const) {
    await create('movements',{action:'receive',item_id:item.id,location_id:place.id,quantity});
  }
  function reserve(quantity:number) {
    return create('reservations',{project_id:project.id,item_id:item.id,location_id:location.id,quantity,
      starts_at:day+'T09:00:00Z',ends_at:day+'T12:00:00Z'});
  }
  const existing=await reserve(3);
  const firm=await page.request.patch('/api/v1/reservations/'+existing.id,{headers,data:{status:'firm'}});
  expect(firm.status(),await firm.text()).toBe(200);
  const requested=await reserve(2);
  const stock=await page.request.get('/api/v1/stock');
  expect(stock.ok()).toBeTruthy();
  expect(await stock.json()).toEqual(expect.arrayContaining([
    expect.objectContaining({item_id:item.id,location_id:location.id,free:4}),
    expect.objectContaining({item_id:item.id,location_id:other.id,free:8}),
  ]));
  await page.goto('/?reservierungsbestand=415#projects/'+project.id+'/planning');
  await page.getByLabel('Am Datum').fill(day);
  return {existing,requested};
}

test('Eine verspätete Ablehnung verdrängt den Hinweis des neuen Buchungsversuchs nicht',async({page})=>{
  const day='2090-03-19';
  const {requested}=await prepare(page,day);
  const booking=page.getByRole('row').filter({hasText:'Muster-Montagekoffer'})
    .filter({has:page.getByRole('button',{name:'Fest reservieren',exact:true})});
  const button=booking.getByRole('button',{name:'Fest reservieren',exact:true});
  const delayed=holdRoute();
  let attempts=0;
  await page.route('**/api/v1/reservations/'+requested.id,async route=>{
    if(route.request().method()==='PATCH' && attempts++===0) delayed.resolve(route);
    else await route.continue();
  });
  await button.click();
  const first=await delayed.request;
  const old=await first.fetch();
  expect(old.status()).toBe(409);

  await booking.getByRole('button',{name:'Zeitraum ändern',exact:true}).click();
  const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
  await dialog.getByLabel('Von',{exact:true}).fill(day+'T11:00');
  await dialog.getByLabel('Bis',{exact:true}).fill(day+'T12:00');
  await dialog.getByRole('button',{name:'Zeitraum speichern',exact:true}).click();
  await expect(dialog).toHaveCount(0);
  await expect(booking).toContainText('11:00');

  await button.click();
  const alert=booking.getByRole('alert');
  await expect(alert).toContainText('1 Stück verfügbar, 2 Stück benötigt');
  await settleResponse(page,first,await old.json(),409);
  await expect(alert).toContainText('1 Stück verfügbar, 2 Stück benötigt');
  await expect(button).toHaveAccessibleDescription(/1 Stück verfügbar, 2 Stück benötigt/);
});

const variants=[{mobile:false,theme:'light'},{mobile:true,theme:'dark'}] as const;
for(const [index,{mobile,theme}] of variants.entries()) {
  test.describe(mobile?'Smartphone':'Desktop',()=>{
    if(mobile) test.use({viewport:{width:375,height:812},hasTouch:true});

    test('Materialkonflikt nennt verfügbare und benötigte Menge im beantragten Zeitraum',async({page})=>{
      await page.addInitScript(value=>localStorage.setItem('desk-theme',value),theme);
      const day=`2090-03-${15+index}`;
      const {existing,requested}=await prepare(page,day);
      const booking=page.getByRole('row').filter({hasText:'Muster-Montagekoffer'})
        .filter({has:page.getByRole('button',{name:'Fest reservieren',exact:true})});
      const button=booking.getByRole('button',{name:'Fest reservieren',exact:true});
      const conflict=page.waitForResponse(response=>response.request().method()==='PATCH'
        && new URL(response.url()).pathname==='/api/v1/reservations/'+requested.id);
      if(mobile) await button.tap();
      else await button.press('Enter');
      expect((await conflict).status()).toBe(409);
      const alert=booking.getByRole('alert');
      await expect(alert).toContainText('1 Stück verfügbar, 2 Stück benötigt');
      await expect(alert).toBeInViewport({ratio:1});
      await expect(button).toHaveAccessibleDescription(/1 Stück verfügbar, 2 Stück benötigt/);
      await expect(booking).toContainText('Vorgemerkt');
      const response=await page.request.get('/api/v1/reservations?limit=200');
      expect(response.ok()).toBeTruthy();
      expect(await response.json()).toEqual(expect.arrayContaining([
        expect.objectContaining({id:existing.id,status:'firm'}),
        expect.objectContaining({id:requested.id,status:'tentative'}),
      ]));
      await booking.getByRole('button',{name:'Zeitraum ändern',exact:true}).click();
      const dialog=page.getByRole('dialog',{name:'Zeitraum ändern',exact:true});
      await dialog.getByLabel('Von',{exact:true}).fill(day+'T15:00');
      await dialog.getByLabel('Bis',{exact:true}).fill(day+'T17:00');
      await dialog.getByRole('button',{name:'Zeitraum speichern',exact:true}).click();
      await expect(dialog).toHaveCount(0);
      await expect(booking).toContainText('15:00');
      await expect(alert).toHaveCount(0);
    });
  });
}
