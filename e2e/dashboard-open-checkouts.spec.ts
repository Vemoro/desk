import { expect,test,type Page } from '@playwright/test';
import { signIn } from './session';

async function write(page:Page,path:string,data:object,method='POST') {
  const response=await page.request.fetch('/api/v1/'+path,{method,headers:{Origin:new URL(page.url()).origin},data});
  expect(response.ok(),await response.text()).toBeTruthy();
  return response.json();
}

test('Offene Ausgaben aus abgesagten Aufträgen führen zur Rückgabe und verschwinden erst nach vollständiger Rückgabe',async({page})=>{
  await signIn(page);
  const suffix=crypto.randomUUID().slice(0,8);
  const item=await write(page,'items',{name:'Musterkoffer '+suffix,code:'R-'+suffix,kind:'equipment'});
  const location=await write(page,'locations',{name:'Musterlager '+suffix});
  const contact=await write(page,'contacts',{name:'Muster Auftragsservice '+suffix});
  const first=await write(page,'projects',{name:'Büroinstallation '+suffix,contact_id:contact.id,offer_ref:'ANG-1'});
  const second=await write(page,'projects',{name:'Veranstaltungsbetreuung '+suffix,contact_id:contact.id,offer_ref:'ANG-2'});
  await write(page,'movements',{action:'receive',item_id:item.id,location_id:location.id,quantity:4});
  const now=Date.now();
  const reserve=async(projectId:string,endAfter:number)=>{
    for(const stage of ['planning','offered','confirmed']) await write(page,'projects/'+projectId+'/stage',{stage},'PATCH');
    const reservation=await write(page,'reservations',{
      project_id:projectId,item_id:item.id,location_id:location.id,quantity:2,
      starts_at:new Date(now-60_000).toISOString(),ends_at:new Date(now+endAfter).toISOString(),
    });
    await write(page,'reservations/'+reservation.id,{status:'firm'},'PATCH');
    await write(page,'movements',{action:'issue',reservation_id:reservation.id,quantity:2});
    return reservation;
  };
  const ended=await reserve(first.id,60*60_000);
  await reserve(second.id,180*60_000);
  await write(page,'projects/'+first.id+'/stage',{stage:'cancelled'},'PATCH');
  await page.clock.setFixedTime(new Date(now+120*60_000));
  await page.goto('/?uebersicht=1#dashboard');
  const metric=page.getByRole('link',{name:/Offene Ausgaben ab Einsatzende/});
  await expect(metric).toBeVisible();
  const initial=Number(await metric.locator('strong').innerText());
  expect(initial).toBeGreaterThanOrEqual(1);
  const movements:unknown[]=[];
  page.on('request',request=>{
    if(request.method()==='POST' && new URL(request.url()).pathname==='/api/v1/movements') movements.push(request.postDataJSON());
  });
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Offene Ausgaben',exact:true})});
  const filter=panel.getByRole('checkbox',{name:'Nur ab Einsatzende'});
  const firstRow=panel.getByRole('row').filter({hasText:first.name});
  const secondRow=panel.getByRole('row').filter({hasText:second.name});
  async function returnOne(expectedWrites:number) {
    await metric.press('Enter');
    await expect(filter).toBeChecked();
    await expect(secondRow).toHaveCount(0);
    await expect(panel.getByRole('row')).toHaveCount(initial+1);
    expect(movements).toHaveLength(expectedWrites);
    await firstRow.getByRole('button',{name:/Rückgabe erfassen/}).press('Enter');
    await expect(page.getByRole('combobox',{name:'Projektreservierung'})).toHaveValue(ended.id);
    await page.getByRole('button',{name:'Bewegung buchen',exact:true}).click();
    await expect(page.getByText('Lagerbewegung gebucht.',{exact:true})).toBeVisible();
    await page.goBack();
  }
  await returnOne(0);
  await expect(metric.locator('strong')).toHaveText(String(initial));
  await returnOne(1);
  await expect(metric.locator('strong')).toHaveText(String(initial-1));
  expect(movements).toEqual(Array(2).fill({action:'return',reservation_id:ended.id,quantity:1}));

  await metric.press('Enter');
  await expect(filter).toBeChecked();
  const navigation=page.getByRole('navigation',{name:'Hauptnavigation'});
  await navigation.getByRole('button',{name:'Projektlager',exact:true}).click();
  await expect(filter).not.toBeChecked();
  await expect(firstRow).toHaveCount(0);
  await expect(secondRow).toBeVisible();
});
