import { test, expect } from '@playwright/test';
import type { HabenCostAssignmentGroup } from '../src/server/haben-cost-group-contract';
import { signIn } from './session';

const office={id:'a95a6662-130b-427e-b6e5-44bcfb2b65c1',name:'Büroinstallation Westflügel'};
const event={id:'cf2af854-183c-4a64-a681-460cb5ef3bed',name:'Veranstaltungsbetreuung'};
const originalEntry='340d4934-0e61-4bd0-9c3e-454d34a98cef';
const originalCost='4a6330ed-5ede-4b6e-96db-e48139941b0f';
const reversedCost='d6416327-7ad2-4287-adca-57d923e66056';

function fixtureGroup(projectId:string|null):HabenCostAssignmentGroup {
  return [originalCost,reversedCost].reduce<HabenCostAssignmentGroup>((group,id,index)=>{
    const reversal=index===1;
    group.lines.push({
      id,project_id:projectId,auto_assignment_blocked:false,
      booking:{
        id,entryId:reversal?reversedCost:originalEntry,bookingDate:'2026-03-20',
        costCenters:{kost1:'K-20',kost2:'K-300'},amount:reversal?-6000:6000,currency:'EUR',
        documentId:originalCost,reversesEntryId:reversal?originalEntry:null,replacesDocumentId:null,
      },
    });
    return group;
  },{lines:[]});
}

test('Beide Haben-Zeilen bleiben trotz Listenfilter sichtbar und brauchen nach Konflikt eine neue Bestätigung',async({page})=>{
  const attempts:unknown[]=[];
  let group=fixtureGroup(null);
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[office,event]}));
  await page.route('**/api/v1/costs?*',route=>route.fulfill({json:group.lines.map((line,index)=>({
    id:line.id,project_id:line.project_id,source:'haben-api',reference:line.id,haben_linked:true,
    name:index===0?'Aufwand Musterbeleg':'Gegenbuchung Musterbeleg',cost_center:'K-20',cents:line.booking.amount,
  }))}));
  await page.route('**/api/v1/integrations/haben/costs/*/assignment',route=>{
    if (route.request().method()==='GET') return route.fulfill({json:group});
    const body=route.request().postDataJSON();
    attempts.push(body);
    if(attempts.length===1) {
      group=fixtureGroup(event.id);
      return route.fulfill({status:409,json:{error:'Die Buchungsgruppe oder ihre Projektzuordnung wurde geändert.'}});
    }
    group=fixtureGroup(body.project_id);
    return route.fulfill({json:group});
  });

  await signIn(page,'noah@example.test');
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
  const search=page.getByRole('searchbox',{name:'Belege suchen'});
  await search.fill('Aufwand Musterbeleg');
  const filter=page.getByLabel('Zuordnung filtern');
  await filter.selectOption('unassigned');
  await expect(page.getByText('Gegenbuchung Musterbeleg',{exact:true})).toHaveCount(0);
  const trigger=page.getByRole('row').filter({hasText:'Aufwand Musterbeleg'}).getByRole('button',{name:'Gemeinsam zuordnen'});
  await trigger.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Haben-Buchungen gemeinsam zuordnen',exact:true});
  await expect(dialog.getByRole('row')).toHaveCount(3);
  await expect(dialog.getByRole('cell',{name:/Gegenbuchung/})).toBeVisible();
  const picker=dialog.getByRole('combobox',{name:'Projekt für alle gezeigten Zeilen'});
  await expect(picker).toBeFocused();
  await picker.press('Enter');
  const choices=page.getByRole('dialog',{name:'Projekt für alle gezeigten Zeilen wählen',exact:true});
  await choices.getByRole('searchbox',{name:'Einträge suchen'}).fill(office.name);
  await choices.getByRole('button').filter({hasText:office.name}).click();
  const confirm=dialog.getByRole('button',{name:'Zuordnung speichern'});
  await confirm.press('Enter');
  await expect(dialog.getByRole('alert')).toBeFocused();
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button',{name:'Gruppe erneut laden'}).press('Enter');
  await expect(dialog.getByText(event.name,{exact:true})).toBeVisible();
  await expect(picker).toHaveValue(office.name);
  await confirm.press('Enter');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toHaveCount(0);
  await expect(filter).toBeFocused();
  expect(attempts).toEqual([null,event.id].map(project=>({
    project_id:office.id,expected:[originalCost,reversedCost].map(id=>({id,project_id:project,auto_assignment_blocked:false})),
  })));

  await filter.selectOption('');
  await search.fill('');
  const fromOther=page.getByRole('row').filter({hasText:'Gegenbuchung Musterbeleg'}).getByRole('button',{name:'Gemeinsam zuordnen'});
  await fromOther.press('Enter');
  await expect(dialog.getByRole('row')).toHaveCount(3);
  await expect(dialog.getByRole('cell',{name:/Aufwand/})).toBeVisible();
  await expect(confirm).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(fromOther).toBeFocused();
});
