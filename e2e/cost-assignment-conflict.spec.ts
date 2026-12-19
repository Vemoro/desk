import { expect,test,type Page,type Response } from '@playwright/test';
import { chooseObject,projectByName,signIn } from './session';

async function openCosts(page:Page) {
  await page.getByRole('navigation',{name:'Hauptnavigation'})
    .getByRole('button',{name:'Ist-Kosten',exact:true}).click();
}

test('Eine konkurrierend gelöste Belegzuordnung bleibt außerhalb der gefilterten Liste prüfbar',async({page,browser,baseURL})=>{
  await signIn(page);
  const first=await projectByName(page,'Büroinstallation Westflügel');
  const second=await projectByName(page,'Veranstaltungsbetreuung im Kulturhaus');
  const reference='KONFLIKT-'+crypto.randomUUID();
  const cents=2380;
  const seeded=await page.request.post('/api/v1/costs',{headers:{Origin:new URL(page.url()).origin},data:{entries:[
    {project_id:first.id,source:'manual',reference,name:'Musterbeleg zur Zuordnung',cents},
  ]}});
  expect(seeded.status(),await seeded.text()).toBe(201);
  const [cost]=await seeded.json() as {id:string}[];
  const path='/api/v1/costs/'+cost.id;
  const isAssignment=(response:Response)=>new URL(response.url()).pathname===path && response.request().method()==='PATCH';
  const totals=()=>Promise.all([first,second].map(async({id})=>{
    const response=await page.request.get('/api/v1/projects/'+id+'/controlling');
    expect(response.ok()).toBeTruthy();
    return (await response.json() as {actual:number}).actual;
  }));
  const row=(session:Page)=>session.getByRole('row').filter({has:session.getByText(reference,{exact:true})});
  const choiceName='Projekt für '+reference;
  const choice=row(page).getByRole('combobox',{name:choiceName,exact:true});
  const filter=page.getByRole('combobox',{name:'Zuordnung filtern'});
  const withAssignment=await totals();
  await page.reload();
  await openCosts(page);
  await filter.selectOption({label:'Zugeordnet'});
  await expect(choice).toHaveValue(first.name);

  const otherContext=await browser.newContext({baseURL});
  try {
    const other=await otherContext.newPage();
    await signIn(other,'noah@example.test');
    await openCosts(other);
    const otherChoice=row(other).getByRole('combobox',{name:choiceName,exact:true});
    await expect(otherChoice).toHaveValue(first.name);
    const removal=other.waitForResponse(isAssignment);
    await chooseObject(other,otherChoice,'Ohne Zuordnung');
    const removed=await removal;
    expect(removed.status()).toBe(200);
    expect(await removed.json()).toMatchObject({project_id:null,auto_assignment_blocked:true});
    await expect(otherChoice).toHaveValue('');
    const withoutAssignment=await totals();
    expect(withoutAssignment).toEqual([withAssignment[0]-cents,withAssignment[1]]);

    await expect(choice).toHaveValue(first.name);
    const rejected=page.waitForResponse(isAssignment);
    await chooseObject(page,choice,second.name);
    const rejectedResponse=await rejected;
    expect(rejectedResponse.status()).toBe(409);
    expect(rejectedResponse.request().postDataJSON()).toMatchObject({
      project_id:second.id,expected_assignment:{project_id:first.id,auto_assignment_blocked:false},
    });

    const title='Zuordnung für '+reference+' prüfen';
    const conflict=page.getByRole('region',{name:title,exact:true});
    await expect(conflict).toBeVisible();
    await expect(conflict.getByRole('alert')).toContainText('Die Zuordnung wurde inzwischen geändert.');
    await expect(conflict).toContainText('Ohne Zuordnung');
    await expect(conflict).toContainText('Automatische Zuordnung gesperrt.');
    await expect(row(page)).toHaveCount(0);
    await expect(filter).toHaveValue('assigned');
    await expect(conflict.getByRole('heading',{name:title,exact:true})).toBeFocused();
    expect(await totals()).toEqual(withoutAssignment);

    const retry=conflict.getByRole('combobox',{name:choiceName,exact:true});
    await expect(retry).toHaveValue('');
    await page.keyboard.press('Tab');
    await expect(retry).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog=page.getByRole('dialog');
    const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
    await expect(search).toBeFocused();
    await search.fill(second.name);
    await expect(dialog.getByRole('button').filter({hasText:second.name})).toBeVisible();
    const saved=page.waitForResponse(isAssignment);
    await page.keyboard.press('Enter');
    const savedResponse=await saved;
    expect(savedResponse.status()).toBe(200);
    expect(savedResponse.request().postDataJSON()).toMatchObject({
      project_id:second.id,expected_assignment:{project_id:null,auto_assignment_blocked:true},
    });
    expect(await savedResponse.json()).toMatchObject({project_id:second.id,auto_assignment_blocked:false});
    await expect(conflict).toHaveCount(0);
    await expect(choice).toHaveValue(second.name);
    expect(await totals()).toEqual([withoutAssignment[0],withoutAssignment[1]+cents]);
  } finally {
    await otherContext.close();
  }
});
