import { expect, test, type Page } from '@playwright/test';
import { holdRoute, project, settleResponse, signIn } from './session';

const contactName='Kontor Muster';
const firstEmail='eins@example.test';
const secondEmail='zwei@example.test';
const phone='+49 30 555 0102';
const storedPhone='+49 30  555 0102';
const assignedName='Musterinstallation';
const missingName='Musterwartung';
async function openTarget(page:Page,{saveError,sameDetails=false}:{saveError?:string;sameDetails?:boolean}={}){
  const contacts=[
    {id:'first',name:contactName,email:sameDetails?secondEmail:firstEmail,phone:sameDetails?phone:''},
    {id:'second',name:sameDetails?'Kontor  Muster':contactName,email:secondEmail,phone:sameDetails?storedPhone:phone},
  ];
  const projects=[
    {id:'assigned',name:assignedName,stage:'planning',contact_id:'first'},
    {id:'missing',name:missingName,stage:'planning',contact_id:'unknown'},
  ];
  const writes:{projectId:string;body:Record<string,string|null>}[]=[];
  await page.route('**/api/v1/contacts?*',route=>route.fulfill({json:contacts}));
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:projects}));
  await page.route(/\/api\/v1\/projects\/(assigned|missing)$/,route=>{
    expect(route.request().method()).toBe('PATCH');
    const projectId=new URL(route.request().url()).pathname.split('/').at(-1)!;
    const body=route.request().postDataJSON();
    writes.push({projectId,body});
    if(saveError && writes.length===1) return route.fulfill({status:400,json:{error:saveError}});
    const saved=projects.find(row=>row.id===projectId)!;
    saved.contact_id=body.contact_id;
    return route.fulfill({json:saved});
  });
  await signIn(page);
  const menu=page.getByRole('button',{name:'Menü',exact:true});
  if(await menu.isVisible()) await menu.tap();
  await project(page,assignedName);
  const panel=page.locator('section.panel').filter({has:page.getByRole('heading',{name:'Projektdaten',exact:true})});
  return {panel,writes,choice:panel.getByRole('combobox',{name:'Kontakt',exact:true}),
    dialog:page.getByRole('dialog',{name:'Kontakt wählen',exact:true}),
    save:panel.getByRole('button',{name:'Projektdaten speichern',exact:true})};
}

test('Projektdetail öffnet den tatsächlich gespeicherten Kontakt per ID',async({page})=>{
  const {panel,choice,dialog,save,writes}=await openTarget(page);
  const action=panel.getByRole('link',{name:contactName,exact:true});
  const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
  const firstLabel=`${contactName} · ${firstEmail}`;
  const secondLabel=`${contactName} · ${secondEmail} · ${phone}`;
  await expect(action).toHaveAttribute('href','#contacts/first');
  await expect(choice).toHaveValue(firstLabel);
  await choice.press('Enter');
  await expect(search).toBeFocused();
  await expect(dialog.getByRole('button',{name:`${contactName} ${firstEmail}`,exact:true})).toBeVisible();
  const second=dialog.getByRole('button',{name:`${contactName} ${secondEmail} · ${phone}`,exact:true});
  await expect(second).toBeVisible();
  await search.fill(secondEmail);
  await expect(dialog.getByRole('list',{name:'Einträge'}).getByRole('button')).toHaveCount(1);
  await search.press('ArrowDown');
  await expect(second).toBeFocused();
  await second.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(choice).toHaveValue(secondLabel);
  await choice.press('Enter');
  await search.fill(firstEmail);
  await search.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(choice).toBeFocused();
  await expect(choice).toHaveValue(secondLabel);
  expect(writes).toEqual([]);
  await expect(action).toHaveAttribute('href','#contacts/first');
  await action.focus();
  await page.keyboard.press('Enter');
  let detail=page.getByRole('region',{name:contactName,exact:true});
  await expect(detail.getByLabel('E-Mail')).toHaveValue(firstEmail);

  await page.goBack();
  await expect(choice).toHaveValue(firstLabel);
  await choice.press('Enter');
  await search.fill(secondEmail);
  await search.press('Enter');
  await save.click();
  await expect(action).toHaveAttribute('href','#contacts/second');
  expect(writes).toEqual([{projectId:'assigned',body:{contact_id:'second',expected_fields:{contact_id:'first'}}}]);
  await page.reload();
  await expect(action).toHaveAttribute('href','#contacts/second');
  await expect(choice).toHaveValue(secondLabel);
  await action.click();
  detail=page.getByRole('region',{name:contactName,exact:true});
  await expect(detail.getByLabel('E-Mail')).toHaveValue(secondEmail);
});

test('Fehlender Kontakt erfordert eine neue Auswahl vor dem Speichern',async({page})=>{
  const {panel,choice,dialog,save,writes}=await openTarget(page);
  await project(page,missingName);
  await expect(panel.getByText('Kontakt nicht verfügbar',{exact:true})).toBeVisible();
  const action=panel.getByRole('link',{name:contactName,exact:true});
  await expect(action).toHaveCount(0);
  await expect(choice).toHaveValue('');
  await save.click();
  await expect(choice).toBeFocused();
  await expect(choice).toHaveAccessibleDescription('Wähle einen Eintrag.');
  expect(writes).toEqual([]);
  await choice.press('Enter');
  const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
  await search.fill(secondEmail);
  await search.press('Enter');
  await expect(choice).not.toHaveAttribute('aria-invalid','true');
  await expect(action).toHaveCount(0);
  await save.click();
  await expect(action).toHaveAttribute('href','#contacts/second');
  expect(writes).toEqual([{projectId:'missing',body:{contact_id:'second',expected_fields:{contact_id:'unknown'}}}]);
});

test.describe('Kontaktauswahl per Touch',()=>{
  test.use({viewport:{width:375,height:812},hasTouch:true,isMobile:true});

  test('Gleich dargestellte Kontakte bleiben trotz unterschiedlicher Leerzeichen per ID auswählbar',async({page})=>{
    const {panel,choice,dialog,save,writes}=await openTarget(page,{sameDetails:true});
    const action=panel.getByRole('link',{name:contactName,exact:true});
    await expect(choice).toHaveValue(`${contactName} · ${secondEmail} · ${phone} · first`);
    await choice.tap();
    const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
    const second=dialog.getByRole('button',{name:`${contactName} ${secondEmail} · ${phone} · second`,exact:true});
    await search.fill(storedPhone);
    await expect(second).toBeVisible();
    await search.fill(phone);
    await expect(dialog.getByRole('button',{name:`${contactName} ${secondEmail} · ${phone} · first`,exact:true})).toBeVisible();
    await second.tap();
    await expect(dialog).toBeHidden();
    await expect(choice).toHaveValue(`${contactName} · ${secondEmail} · ${phone} · second`);
    await expect(action).toHaveAttribute('href','#contacts/first');
    expect(writes).toEqual([]);
    await save.tap();
    await expect(action).toHaveAttribute('href','#contacts/second');
  });
});

test('Eine Haben-Rückmeldung bleibt beim zugehörigen Kontakt',async({page})=>{
  const origin='https://haben.example.test';
  const desk={name:contactName,email:'zwei@example.test',phone:''};
  const haben={name:'Kontor aus Haben',email:'kontakt@example.test',phone:''};
  const confirmation=holdRoute();
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/contacts/second/haben',route=>route.request().postDataJSON().prefer
    ? confirmation.resolve(route)
    : route.fulfill({json:{
      action:'conflict',haben_id:'muster',origin,desk,haben,
    }}));
  const {panel}=await openTarget(page);
  await panel.getByRole('link',{name:contactName,exact:true}).click();
  const detail=page.getByRole('region',{name:contactName,exact:true});
  await expect(detail.getByLabel('E-Mail')).toHaveValue('eins@example.test');
  const list=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
  await list.getByRole('row').filter({hasText:'zwei@example.test'}).getByRole('button',{name:contactName}).click();
  await expect(detail.getByLabel('E-Mail')).toHaveValue('zwei@example.test');
  await detail.getByText('Haben-Kontakt',{exact:true}).click();
  const habenId=detail.getByLabel('Vorhandene Haben-Kontakt-ID');
  await habenId.fill('muster-zweiter-kontakt');
  await detail.getByRole('button',{name:'Abgleichen',exact:true}).click();
  await expect(detail.getByRole('button',{name:'Haben übernehmen'})).toBeVisible();
  await expect(detail.getByText('Abgeglichen mit '+origin,{exact:true})).toBeVisible();
  await detail.getByRole('button',{name:'Haben übernehmen'}).click();
  const request=await confirmation.request;
  expect(request.request().postDataJSON()).toEqual({prefer:'haben',link_id:'muster',expected_origin:origin,
    expected_comparison:{desk,haben}});
  await settleResponse(page,request,{action:'pulled'});
  await page.goBack();
  await expect(detail.getByLabel('E-Mail')).toHaveValue('eins@example.test');
  await expect(habenId).toHaveValue('');
  await expect(detail.getByRole('button',{name:'Haben übernehmen'})).toHaveCount(0);
});

test('Eine veraltete Haben-Auswahl zeigt neue Werte und wartet auf eine neue Tastaturbestätigung',async({page})=>{
  const origin='https://haben.example.test';
  const desk={name:contactName,email:'eins@example.test',phone:''};
  const haben={name:'Kontor aus Haben',email:'kontakt@example.test',phone:''};
  const updated={...haben,email:'zentrale@example.test'};
  const updatedAgain={...updated,email:'service@example.test'};
  const requests:unknown[]=[];
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/contacts/first/haben',async route=>{
    const request=route.request().postDataJSON();
    requests.push(request);
    if(!request.prefer) return route.fulfill({json:{action:'conflict',haben_id:'muster',origin,desk,haben}});
    if(requests.length===2) return route.fulfill({json:{
      action:'conflict',haben_id:'muster',origin,desk,haben:updated,comparison_changed:true,
    }});
    if(requests.length===3) return route.fulfill({json:{
      action:'conflict',haben_id:'muster',origin,desk,haben:updatedAgain,comparison_changed:true,
    }});
    return route.fulfill({json:{action:'pushed'}});
  });
  const {panel}=await openTarget(page);
  await panel.getByRole('link',{name:contactName,exact:true}).click();
  const detail=page.getByRole('region',{name:contactName,exact:true});
  await detail.getByText('Haben-Kontakt',{exact:true}).press('Enter');
  await detail.getByRole('button',{name:'Abgleichen',exact:true}).press('Enter');
  const choose=detail.getByRole('button',{name:'Desk übernehmen',exact:true});
  await expect(detail.getByRole('cell',{name:haben.email,exact:true})).toBeVisible();
  await choose.focus();
  await page.keyboard.down('Enter');
  const status=detail.getByRole('status');
  await expect(status).toContainText('inzwischen geändert');
  await expect(status).toBeFocused();
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(detail.getByRole('cell',{name:updated.email,exact:true})).toBeVisible();
  expect(requests).toEqual([{},{
    prefer:'desk',link_id:'muster',expected_origin:origin,expected_comparison:{desk,haben},
  }]);
  await page.keyboard.press('Tab');
  await expect(choose).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(detail.getByRole('cell',{name:updatedAgain.email,exact:true})).toBeVisible();
  await expect(status).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(choose).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(detail.getByRole('status')).toHaveText('Abgleich abgeschlossen.');
  expect(requests).toHaveLength(4);
  expect(requests[2]).toEqual({
    prefer:'desk',link_id:'muster',expected_origin:origin,expected_comparison:{desk,haben:updated},
  });
  expect(requests[3]).toEqual({
    prefer:'desk',link_id:'muster',expected_origin:origin,expected_comparison:{desk,haben:updatedAgain},
  });
});

for(const returnToFirst of [false,true]) test(returnToFirst
  ? 'Browser-Zurück zeigt den noch ausstehenden Haben-Konflikt des ersten Kontakts'
  : 'Verspätete Haben-Rückmeldung lässt den Konflikt des geöffneten Kontakts stehen',async({page})=>{
  const conflict=(email:string)=>({
    action:'conflict',haben_id:'muster',origin:'https://haben.example.test',desk:{name:contactName,email,phone:''},
    haben:{name:'Kontor aus Haben',email:'kontakt@example.test',phone:''},
  });
  const firstPending=holdRoute();
  const secondPending=holdRoute();
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{haben:true,zammad:false}}));
  await page.route('**/api/v1/contacts/first/haben',firstPending.resolve);
  await page.route('**/api/v1/contacts/second/haben',secondPending.resolve);
  const {panel}=await openTarget(page);
  await panel.getByRole('link',{name:contactName,exact:true}).click();
  const detail=page.getByRole('region',{name:contactName,exact:true});
  await detail.getByText('Haben-Kontakt',{exact:true}).click();
  const sync=detail.getByRole('button',{name:'Abgleichen',exact:true});
  await sync.click();
  const firstRequest=await firstPending.request;
  const list=page.getByRole('region',{name:'Interessenten und Kontakte',exact:true});
  await list.getByRole('row').filter({hasText:'zwei@example.test'}).getByRole('button',{name:contactName}).click();
  await expect(detail.getByLabel('E-Mail')).toHaveValue('zwei@example.test');
  await sync.click();
  const secondRequest=await secondPending.request;
  if(returnToFirst) await page.goBack();
  const [visibleEmail,otherEmail]=returnToFirst
    ? ['eins@example.test','zwei@example.test'] : ['zwei@example.test','eins@example.test'];
  const [visibleRequest,otherRequest]=returnToFirst ? [firstRequest,secondRequest] : [secondRequest,firstRequest];
  await expect(detail.getByLabel('E-Mail')).toHaveValue(visibleEmail);
  await settleResponse(page,visibleRequest,conflict(visibleEmail));
  const resolveConflict=detail.getByRole('button',{name:'Haben übernehmen'});
  try {
    await expect(resolveConflict).toBeVisible();
  } finally {
    await settleResponse(page,otherRequest,conflict(otherEmail));
  }
  await expect(resolveConflict).toBeVisible();
  await expect(detail.getByRole('cell',{name:visibleEmail,exact:true})).toBeVisible();
});

test('Fehler beim Speichern des Projekts bleibt im Projekt',async({page})=>{
  const message='Projekt konnte nicht gespeichert werden.';
  const {panel,choice,dialog,save,writes}=await openTarget(page,{saveError:message});
  await choice.press('Enter');
  const search=dialog.getByRole('searchbox',{name:'Einträge suchen'});
  await search.fill(secondEmail);
  await search.press('Enter');
  await save.click();
  await expect(page.getByRole('alert')).toHaveText(message);
  const link=panel.getByRole('link',{name:contactName,exact:true});
  await expect(link).toHaveAttribute('href','#contacts/first');
  await expect(choice).toHaveValue(`${contactName} · ${secondEmail} · ${phone}`);
  await save.click();
  await expect(link).toHaveAttribute('href','#contacts/second');
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
});
