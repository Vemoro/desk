import { expect,test,type Page } from '@playwright/test';
import { projectByName,signIn } from './session';

const officeName='Büroinstallation Westflügel';
const venueName='Veranstaltungsbetreuung im Kulturhaus';
const searchText='Montagekoffer';
const matchingResource='Montagekoffer (MUSTER-031)';
const otherResource='Montageband';
const initialWeek='2028-05-15';
const bookingsRoute='**/api/v1/planning/reservations?*';

async function mockWeek(page:Page) {
  const office=await projectByName(page,officeName);
  const venue=await projectByName(page,venueName);
  const reads:string[]=[];
  let expired=false;
  let quantity=1;
  await page.route(bookingsRoute,route=>{
    const params=new URL(route.request().url()).searchParams;
    reads.push(route.request().url());
    if(expired) return route.fulfill({status:401,json:{error:'Anmeldung erforderlich.'}});
    const day=new Date(params.get('from')!);
    day.setUTCHours(day.getUTCHours()+10);
    const booking={
      resource_kind:'item',location_id:'warehouse',location_name:'Hauptlager',quantity:1,status:'firm',
      starts_at:day.toISOString(),ends_at:new Date(day.getTime()+3600000).toISOString(),
    };
    return route.fulfill({json:[
      {...booking,id:'office-case',project_id:office.id,project_name:office.name,
        resource_id:'case',resource_name:searchText,inventory_number:'MUSTER-031',quantity},
      {...booking,id:'venue-tape',project_id:venue.id,project_name:venue.name,
        resource_id:'tape',resource_name:otherResource,inventory_number:null},
    ]});
  });
  return {reads,changeQuantity:(value:number)=>{quantity=value;},expire:()=>{expired=true;},restore:()=>{expired=false;}};
}

function search(page:Page) {
  return page.getByRole('searchbox',{name:'Buchungen suchen'});
}

async function openPlanning(page:Page,mobile=false) {
  if(mobile) await page.getByRole('button',{name:'Menü',exact:true}).tap();
  const planning=page.getByRole('button',{name:'Wochenplanung',exact:true});
  if(mobile) await planning.tap();
  else await planning.press('Enter');
}

async function selectAndSearch(page:Page) {
  await page.getByLabel('Datum der Woche').fill(initialWeek);
  await search(page).fill(searchText);
  await expect(page.getByRole('heading',{name:matchingResource,exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:otherResource,exact:true})).toHaveCount(0);
}

async function expectFilteredWeek(page:Page,week=initialWeek) {
  await expect(page.getByLabel('Datum der Woche')).toHaveValue(week);
  await expect(search(page)).toHaveValue(searchText);
  await expect(page.getByRole('heading',{name:matchingResource,exact:true})).toBeVisible();
  await expect(page.getByRole('heading',{name:otherResource,exact:true})).toHaveCount(0);
}

for(const mobile of [false,true]) {
  test.describe(mobile?'Smartphone':'Desktop',()=>{
    if(mobile) test.use({hasTouch:true,viewport:{width:375,height:812}});

    test('Wochenplanung behält die Suche nach Projektbesuch und Navigation',async({page})=>{
      await signIn(page);
      const {reads,changeQuantity}=await mockWeek(page);
      await openPlanning(page,mobile);
      await selectAndSearch(page);
      const project=page.getByRole('button',{name:officeName,exact:true});
      const showProject=async()=>{
        if(mobile) await project.tap();
        else await project.press('Enter');
        await expect(page.getByRole('heading',{name:officeName,exact:true})).toBeVisible();
      };
      await showProject();
      changeQuantity(2);
      await page.goBack();
      await expectFilteredWeek(page);
      await expect(page.getByText('Fest reserviert · Menge 2',{exact:true})).toBeVisible();
      await showProject();
      changeQuantity(3);
      await openPlanning(page,mobile);
      await expectFilteredWeek(page);
      await expect(page.getByText('Fest reserviert · Menge 3',{exact:true})).toBeVisible();

      await page.getByRole('button',{name:'Nächste Woche',exact:true}).click();
      await expectFilteredWeek(page,'2028-05-22');
      expect(reads.length).toBeGreaterThanOrEqual(4);
      expect(reads.every(url=>!url.toLowerCase().includes(searchText.toLowerCase()))).toBeTruthy();
      expect(page.url()).not.toContain(searchText);
      const persisted=await page.evaluate(()=>[...Object.values(localStorage),...Object.values(sessionStorage)]);
      expect(persisted.join(' ')).not.toContain(searchText);
      await page.getByRole('button',{name:'Suche zurücksetzen',exact:true}).press('Enter');
      await expect(search(page)).toBeEmpty();
      await expect(search(page)).toBeFocused();
      await expect(page.getByRole('heading',{name:otherResource,exact:true})).toBeVisible();
    });
  });
}

test('Wochenplanung leert die Suche bei Neuladen und beim Sitzungsende',async({page})=>{
  await signIn(page);
  const {expire,restore}=await mockWeek(page);
  await openPlanning(page);
  await selectAndSearch(page);
  await page.reload();
  await expect(search(page)).toBeEmpty();

  await selectAndSearch(page);
  await page.getByRole('button',{name:'Abmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Anmelden',exact:true})).toBeVisible();
  async function signInWithoutReload() {
    await page.getByLabel('E-Mail').fill('mira@example.test');
    await page.getByLabel('Passwort').fill(process.env.DESK_DEMO_PASSWORD!);
    await page.getByRole('button',{name:'Anmelden',exact:true}).click();
    await expect(search(page)).toBeEmpty();
  }
  await signInWithoutReload();

  await selectAndSearch(page);
  await page.getByRole('button',{name:officeName,exact:true}).press('Enter');
  await expect(page.getByRole('heading',{name:officeName,exact:true})).toBeVisible();
  expire();
  await page.goBack();
  await expect(page.getByRole('status')).toHaveText('Bitte erneut anmelden, um die Wochenplanung zu öffnen.');
  restore();
  await signInWithoutReload();
});
