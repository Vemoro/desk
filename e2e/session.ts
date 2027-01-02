import { expect, type Locator, type Page, type Route } from '@playwright/test';

export const ticketRevision='1f9f8bc5-eed2-443c-ac2c-c8292189f2ad';

export function holdRoute(){
  let resolve!:(route:Route)=>void;
  const request=new Promise<Route>(done=>{resolve=done;});
  return {request,resolve};
}

export async function settleResponse(page:Page,route:Route,json:unknown,status=200){
  const response=page.waitForResponse(result=>result.request()===route.request());
  await route.fulfill({status,json});
  await (await response).finished();
  await page.evaluate(()=>new Promise<void>(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
}

// Exercise server-side account guards when an already open tab received no session signals.
export async function suppressSessionSignals(page:Page) {
  await page.addInitScript(()=>{
    window.addEventListener('storage',event=>{
      if(event.key==='desk-session-change') event.stopImmediatePropagation();
    },true);
    document.addEventListener('visibilitychange',event=>event.stopImmediatePropagation(),true);
  });
}

export async function signIn(page:Page,email='mira@example.test') {
  const password=process.env.DESK_DEMO_PASSWORD;
  if(!password) throw new Error('DESK_DEMO_PASSWORD fehlt.');
  await page.goto('/');
  await page.getByLabel('E-Mail').fill(email);
  await page.getByLabel('Passwort').fill(password);
  await page.getByRole('button',{name:'Anmelden',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Übersicht',exact:true})).toBeVisible();
}

export async function project(page:Page,name:string) {
  await page.getByRole('button',{name:'Projekte',exact:true}).first().click();
  await page.getByRole('button',{name,exact:true}).click();
  await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
}

export async function projectByName(page:Page,name:string) {
  const limit=50;
  for(let offset=0;;offset+=limit) {
    const response=await page.request.get('/api/v1/projects',{params:{limit,offset}});
    expect(response.ok()).toBeTruthy();
    const projects=await response.json() as {id:string;name:string}[];
    const project=projects.find(row=>row.name===name);
    if(project) return project;
    if(projects.length<limit) throw new Error(`Das Musterprojekt „${name}“ fehlt.`);
  }
}

export async function chooseObject(page:Page,control:Locator,label:string) {
  await expect(control).toBeEnabled();
  await control.press('Enter');
  const dialog=page.getByRole('dialog');
  await dialog.getByRole('searchbox',{name:'Einträge suchen'}).fill(label);
  await dialog.getByRole('button').filter({has:page.getByText(label,{exact:true})}).click();
  await expect(dialog).toBeHidden();
}
