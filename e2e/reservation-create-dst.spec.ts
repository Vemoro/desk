import { expect,test,type Page,type Request } from '@playwright/test';
import { project,signIn } from './session';

const cases=[
  {
    label:'ausgelassene Ortszeit',
    timeZone:'Europe/Berlin',
    start:'2027-03-28T02:30',end:'2027-03-28T04:30',
    field:'Von',correction:'2027-03-28T03:30',
    problem:'Diese Ortszeit gibt es in der Browser-Zeitzone nicht. Wähle eine andere Uhrzeit.',
    times:{starts_at:'2027-03-28T01:30:00.000Z',ends_at:'2027-03-28T02:30:00.000Z'},
  },
  {
    label:'doppelte Ortszeit',
    timeZone:'Europe/Berlin',
    start:'2027-10-31T01:30',end:'2027-10-31T02:30',
    field:'Bis',correction:'2027-10-31T03:30',
    problem:'Diese Ortszeit kommt am Tag der Zeitumstellung zweimal vor. Wähle eine eindeutige Uhrzeit.',
    times:{starts_at:'2027-10-30T23:30:00.000Z',ends_at:'2027-10-31T02:30:00.000Z'},
  },
  {
    label:'historische Sekundenlücke in Colombo',
    timeZone:'Asia/Colombo',
    start:'1880-01-01T00:00',end:'1880-01-01T01:00',
    field:'Von',correction:'1880-01-01T00:01',
    problem:'Diese Ortszeit gibt es in der Browser-Zeitzone nicht. Wähle eine andere Uhrzeit.',
    times:{starts_at:'1879-12-31T18:41:28.000Z',ends_at:'1879-12-31T19:40:28.000Z'},
  },
];

const colomboTest=test.extend({timezoneId:'Asia/Colombo'});

function reservationPost(request:Request) {
  return request.method()==='POST' && new URL(request.url()).pathname==='/api/v1/reservations';
}

async function projectReservations(page:Page,projectId:string) {
  const response=await page.request.get('/api/v1/reservations');
  expect(response.ok()).toBeTruthy();
  const data=await response.json() as {id:string;project_id:string;starts_at:string;ends_at:string}[];
  return data.filter(row=>row.project_id===projectId);
}

for(const type of ['Personal','Inventar']) {
  for(const entry of cases) {
    const testInTimeZone=entry.timeZone==='Asia/Colombo'?colomboTest:test;
    testInTimeZone(`${type} vormerken prüft ${entry.label} vor dem Speichern`,async({page})=>{
      const posts:Request[]=[];
      page.on('request',request=>{if(reservationPost(request)) posts.push(request);});
      await signIn(page);
      await project(page,'Büroinstallation Westflügel');
      const projectId=new URL(page.url()).hash.split('/').at(-1)!;
      const previous=await projectReservations(page,projectId);
      await page.getByRole('link',{name:'Ressourcen & Kalkulation',exact:true}).click();
      await page.locator('summary').filter({hasText:new RegExp('^'+type+' vormerken$')}).click();
      const save=page.getByRole('button',{name:type==='Personal'?'Person vormerken':'Inventar vormerken',exact:true});
      const form=page.locator('form').filter({has:save});
      if(type==='Personal'){
        await form.getByLabel('Person',{exact:true}).selectOption({label:'Noah Beispiel'});
      }else{
        await form.getByLabel('Artikel',{exact:true}).selectOption({label:'Kabelbinder, Packung'});
        await form.getByLabel('Lagerort',{exact:true}).selectOption({label:'Hauptlager'});
      }
      const start=form.getByLabel('Von',{exact:true});
      const end=form.getByLabel('Bis',{exact:true});
      const invalid=form.getByLabel(entry.field,{exact:true});
      await start.fill(entry.start);
      await end.fill(entry.end);
      await save.press('Enter');
      await expect(form.getByText(entry.problem,{exact:true})).toBeVisible();
      await expect(invalid).toBeFocused();
      await expect(invalid).toHaveAttribute('aria-invalid','true');
      await expect(invalid).toHaveAccessibleDescription(`Die Zeitzone für neue Eingaben ist ${entry.timeZone}. ${entry.problem}`);
      await expect(start).toHaveValue(entry.start);
      await expect(end).toHaveValue(entry.end);
      expect(await projectReservations(page,projectId)).toEqual(previous);
      expect(posts).toHaveLength(0);

      await invalid.fill(entry.correction);
      const saved=page.waitForResponse(response=>reservationPost(response.request()));
      await save.press('Enter');
      const response=await saved;
      expect(response.status()).toBe(201);
      const result=await response.json() as {id:string};
      expect(posts).toHaveLength(1);
      expect(posts[0].postDataJSON()).toMatchObject(entry.times);
      const newRows=(await projectReservations(page,projectId)).filter(row=>!previous.some(old=>old.id===row.id));
      expect(newRows).toHaveLength(1);
      expect(newRows[0]).toMatchObject({id:result.id,...entry.times});
    });
  }
}
