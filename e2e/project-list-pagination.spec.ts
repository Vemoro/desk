import { expect,test,type Page,type Route } from '@playwright/test';
import pg from 'pg';
import { chooseObject,project,signIn } from './session';

const projectPath='/api/v1/projects';
const pageSize=200;
type Project={id:string;name:string};

async function fixture(page:Page) {
  const database=process.env.DATABASE_URL;
  if(!database || !new URL(database).pathname.endsWith('_demo')) {
    throw new Error('Der Browserfall benötigt eine isolierte DATABASE_URL mit Endung _demo.');
  }
  const client=new pg.Client({connectionString:database});
  const contact=crypto.randomUUID();
  const marker='000 Musterauftrag '+contact.slice(0,8)+' ';
  const name=(index:number)=>marker+String(index).padStart(3,'0');
  // Die Namen ordnen sich vor den restlichen Musteraufträgen der geteilten Browser-Datenbank ein.
  const costCenter='K-'+contact.slice(0,8);
  await client.connect();
  async function cleanup() {
    try {
      await client.query('delete from projects where contact_id=$1',[contact]);
      await client.query('delete from contacts where id=$1',[contact]);
    } finally { await client.end(); }
  }
  try {
    await client.query('insert into contacts(id,name) values($1,$2)',[contact,marker.trim()]);
    const {rows}=await client.query<Project>(
      "insert into projects(name,contact_id,cost_center) select $1||lpad(n::text,3,'0'),$2,case when n=$3 then $4 else '' end"
      +' from generate_series(1,$3) n returning id,name',[marker,contact,pageSize+1,costCenter]);
    const projects=rows.sort((left,right)=>left.name.localeCompare(right.name));
    const rename=async(nextName:string)=>{
      const result=await page.request.patch(projectPath+'/'+projects[0].id,{
        headers:{Origin:new URL(page.url()).origin},data:{name:nextName},
      });
      expect(result.ok(),await result.text()).toBe(true);
    };
    return {marker,name,costCenter,projects,rename,cleanup};
  } catch(error) {
    await cleanup();
    throw error;
  }
}

function projectList(url:URL) {
  return url.pathname===projectPath && url.searchParams.has('limit');
}

function firstPage(url:URL) {
  return url.searchParams.get('cursor')==='start'
    || (!url.searchParams.has('cursor') && url.searchParams.get('offset')==='0');
}

async function renameBetweenPages(page:Page,rename:()=>Promise<void>) {
  const pages:Project[][]=[];
  const route=async(route:Route)=>{
    const response=await route.fetch();
    expect(response.ok(),await response.text()).toBe(true);
    pages.push(await response.json() as Project[]);
    if(firstPage(new URL(route.request().url()))) await rename();
    await route.fulfill({response});
  };
  await page.route(projectList,route);
  return {pages,stop:()=>page.unroute(projectList,route)};
}

async function checkReloadAfterFailedPage(page:Page,marker:string) {
  const failFollowUp=(request:Route)=>firstPage(new URL(request.request().url()))
    ? request.continue() : request.fulfill({status:503,json:{error:'Musterfehler auf Folgeseite'}});
  await page.route(projectList,failFollowUp);
  await page.reload();
  await expect(page.getByRole('alert')).toHaveText('Desk-Daten konnten nicht geladen werden.');
  await expect(page.getByRole('heading',{name:'Ist-Kosten',exact:true})).toBeHidden();
  await page.unroute(projectList,failFollowUp);

  await page.reload();
  await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Projekte',exact:true}).click();
  await page.getByRole('searchbox',{name:'Projekte suchen'}).fill(marker.trim());
  await expect(page.getByRole('row').getByRole('button',{name:new RegExp(marker)})).toHaveCount(pageSize+1);
}

test('Projektliste, Suche, Auswahl und CSV-Vorschau finden Projekte trotz einer Umbenennung an der Seitengrenze',async({page})=>{
  const data=await fixture(page);
  const target=data.projects.at(-1)!;
  const renamed=data.name(999);
  try {
    const desk=await renameBetweenPages(page,()=>data.rename(renamed));
    await signIn(page);
    await desk.stop();
    expect(desk.pages[0]).toHaveLength(pageSize);

    // Prüft den zusammengeführten Datenbestand unabhängig von der Trefferbegrenzung der Suche und Auswahl.
    const allProjectIds=new Set(data.projects.map(project=>project.id));
    const receivedIds=desk.pages.flat().map(project=>project.id).filter(id=>allProjectIds.has(id));
    expect(receivedIds.sort()).toEqual([...allProjectIds].sort());

    await project(page,target.name);
    await expect(page).toHaveURL(new RegExp('#projects/'+target.id+'$'));
    await page.locator('.breadcrumb').getByRole('button',{name:'Projekte',exact:true}).click();
    await page.getByRole('button',{name:'Suchen in Desk',exact:true}).click();
    const search=page.getByRole('dialog',{name:'Desk durchsuchen'}).getByRole('searchbox');
    await search.fill(data.name(2).slice(0,-1));
    await expect(page.getByRole('list',{name:'Suchtreffer'}).locator('strong').filter({hasText:/00[2-5]$/})).toHaveText([2,3,4,5].map(data.name));
    await search.fill(target.name);
    await search.press('Enter');
    await expect(page).toHaveURL(new RegExp('#projects/'+target.id+'$'));

    await page.getByRole('navigation',{name:'Hauptnavigation'}).getByRole('button',{name:'Ist-Kosten',exact:true}).click();
    await page.getByText('Kosten einzeln erfassen',{exact:true}).click();
    const selection=page.getByRole('combobox',{name:'Projekt',exact:true});
    await selection.press('Enter');
    const options=page.getByRole('dialog',{name:'Projekt wählen'});
    await options.getByRole('searchbox',{name:'Einträge suchen'}).fill(data.name(2).slice(0,-1));
    await expect(options.getByRole('list',{name:'Einträge'}).locator('strong').filter({hasText:/00[2-5]$/})).toHaveText([2,3,4,5].map(data.name));
    await options.getByRole('button',{name:'Auswahl schließen'}).click();
    await chooseObject(page,selection,target.name);
    await expect(selection).toHaveAttribute('data-choice-value',target.id);

    // Die CSV-Vorschau führt ihren eigenen Abruf aus. Stelle die ursprüngliche Reihenfolge erneut her.
    await data.rename(data.name(1));
    const costPreview=await renameBetweenPages(page,()=>data.rename(renamed));
    await page.getByText('Kosten aus CSV übernehmen',{exact:true}).click();
    await page.getByRole('textbox',{name:'CSV-Inhalt',exact:true}).fill(
      'reference;name;amount;cost_center\nB-333;Musterbeleg;15,00;'+data.costCenter);
    await page.getByRole('button',{name:'CSV prüfen',exact:true}).click();
    const preview=page.getByRole('region',{name:'Importvorschau',exact:true});
    await expect(preview.getByRole('row').filter({hasText:'B-333'})).toContainText(target.name);
    await costPreview.stop();
    expect(costPreview.pages[0]).toHaveLength(pageSize);
    await checkReloadAfterFailedPage(page,data.marker);
  } finally { await data.cleanup(); }
});
