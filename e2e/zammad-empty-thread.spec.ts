import { expect, test, type Page, type Route } from '@playwright/test';
import { holdRoute, project, settleResponse, signIn, ticketRevision } from './session';

const projectName='Musterinstallation';
const emptyLabel='Dieses Ticket enthält noch keine Nachrichten.';
const loadingLabel='Ticketverlauf wird geladen …';
const ticket={revision:ticketRevision,id:42,number:'42',title:'Anfrage vom Musterbüro',url:'https://zammad.example.test/'};
const path='**/api/v1/projects/muster/zammad';
const outgoing=[{id:'attempt',subject:'Angebot gesendet',status:'sent'}];

test('Der Fokus bleibt beim Tab-Umlauf im kleinen Ticketdialog sichtbar',async({page})=>{
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[{id:'muster',name:projectName,stage:'planning'}]}));
  await page.route('**/api/v1/projects/muster/zammad/ticket-creation',route=>route.fulfill({json:{state:'idle'}}));
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:true,haben:false}}));
  await signIn(page);
  await project(page,projectName);
  await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
  await page.setViewportSize({width:390,height:320});
  const trigger=page.getByRole('button',{name:'Ticket anlegen',exact:true});
  await trigger.click();
  const dialog=page.getByRole('dialog',{name:'Ticket anlegen'});
  const first=dialog.getByLabel('Betreff');
  await expect(first).toBeFocused();
  for(let index=0;index<5;index++) {
    await page.keyboard.press('Tab');
    expect(await dialog.evaluate(element=>{
      const focus=document.activeElement;
      if(!focus || !element.contains(focus)) return false;
      const bounds=focus.getBoundingClientRect();
      return focus.contains(document.elementFromPoint(bounds.x+bounds.width/2,bounds.y+bounds.height/2));
    })).toBe(true);
  }
  await expect(first).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
});

async function openTarget(page:Page) {
  const record={id:'muster',name:projectName,stage:'planning',zammad_ticket_id:42,zammad_ticket_revision:ticketRevision};
  await page.route('**/api/v1/projects?*',route=>route.fulfill({json:[record]}));
  await page.route('**/api/v1/integrations',route=>route.fulfill({json:{zammad:true,haben:false}}));
  await signIn(page);
  await project(page,projectName);
  await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
}

test('Leerer Ticketverlauf unterscheidet sich von Laden und einer Suche ohne Treffer',async({page})=>{
  let finish!:()=>void;
  const gate=new Promise<void>(resolve=>{finish=resolve;});
  let emptyResponse=true;
  await page.route(path,async route=>{
    const empty=emptyResponse;
    if(empty) await gate;
    await route.fulfill({json:{
      ticket,outgoing,articles:empty ? [] : [
        {id:1,subject:'Montage bestätigt',body:'Der Termin steht.',created_at:'2028-05-17T09:00:00Z'},
      ],
    }});
  });
  const history=page.getByRole('region',{name:'Ticketverlauf',exact:true});
  const empty=history.getByText(emptyLabel,{exact:true});
  const loading=page.getByRole('status').filter({hasText:loadingLabel});
  try {
    await openTarget(page);
    await expect(loading).toBeVisible();
    await expect(history).toHaveAttribute('aria-busy','true');
    await expect(empty).toHaveCount(0);
  } finally {
    finish();
  }

  await expect(empty).toBeVisible();
  await expect(loading).toHaveCount(0);
  await expect(history).toHaveAttribute('aria-busy','false');
  await expect(page.getByRole('row',{name:/Angebot gesendet.*An Zammad übergeben/})).toBeVisible();
  await page.getByText('Antwort schreiben',{exact:true}).click();
  const subject=page.getByLabel('Betreff',{exact:true});
  await subject.fill('Rückfrage zum Termin');

  emptyResponse=false;
  await page.getByRole('button',{name:'Verlauf aktualisieren',exact:true}).click();
  await expect(history.getByText('Montage bestätigt',{exact:true})).toBeVisible();
  await expect(empty).toHaveCount(0);
  await history.getByRole('searchbox',{name:'Ticketverlauf durchsuchen'}).fill('Transport');
  await expect(history.getByText('Keine Nachrichten für diese Suche.',{exact:true})).toBeVisible();
  await expect(empty).toHaveCount(0);
  await expect(subject).toHaveValue('Rückfrage zum Termin');
});

test('Fehler beim ersten Abruf zeigt keinen leeren Ticketverlauf',async({page})=>{
  const problem='Verlauf vorübergehend nicht verfügbar.';
  await page.route(path,route=>route.fulfill({status:503,json:{error:problem}}));
  await openTarget(page);

  const history=page.getByRole('region',{name:'Ticketverlauf',exact:true});
  await expect(history.getByRole('alert')).toHaveText(problem);
  await expect(history.getByText(emptyLabel,{exact:true})).toHaveCount(0);
  await expect(history).toHaveAttribute('aria-busy','false');
  await expect(page.getByRole('status').filter({hasText:loadingLabel})).toHaveCount(0);
});

test('Lokale Sendeversuche bleiben beim ersten 502 sichtbar und folgen nur der passenden Revision',async({page})=>{
  const attempt={id:'618af50d-66d5-4acd-8f83-87c6c807e414',subject:'Montageangebot',status:'unknown',
    recipient:'kunde@example.test',attempted_at:'2026-11-25T10:00:00.000Z'};
  const otherAttempt={...attempt,subject:'Versuch anderer Zuordnung'};
  const otherRevision='5e603ba2-4c09-46f8-85df-47b6e853cea9';
  let phase:'matching'|'mismatch'|'recovered'='matching';
  await page.route(path,route=>{
    if(phase==='recovered') return route.fulfill({json:{ticket,articles:[],outgoing:[attempt]}});
    return route.fulfill({status:502,json:{code:'zammad_history_unavailable',error:'Verlauf vorübergehend nicht verfügbar.',
      revision:phase==='matching'?ticket.revision:otherRevision,outgoing:[phase==='matching'?attempt:otherAttempt]}});
  });
  await openTarget(page);
  const history=page.getByRole('region',{name:'Ticketverlauf'});
  await expect(history.getByRole('alert')).toHaveText('Verlauf vorübergehend nicht verfügbar.');
  const saved=page.getByRole('row',{name:/Montageangebot.*Ausgang unklar/});
  await expect(saved).toBeVisible();
  await expect(history.getByText(emptyLabel,{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Ticketverknüpfung lösen',exact:true})).toHaveCount(0);
  await expect(saved.getByRole('button',{name:'Prüfen'})).toBeVisible();

  phase='mismatch';
  const refresh=page.getByRole('button',{name:'Verlauf aktualisieren',exact:true});
  await refresh.click();
  await expect(history.getByRole('alert')).toHaveText('Die Ticketverknüpfung hat sich geändert. Lade die Projektseite erneut.');
  await expect(page.getByText('Versuch anderer Zuordnung')).toHaveCount(0);
  await expect(saved).toBeVisible();
  await expect(saved.getByRole('button',{name:'Prüfen'})).toHaveCount(0);

  phase='recovered';
  await refresh.click();
  await expect(history.getByRole('alert')).toHaveCount(0);
  await expect(saved.getByRole('button',{name:'Prüfen'})).toBeVisible();
});

test('Eine ungültige Zammad-Adresse sperrt die externen Aktionen',async({page})=>{
  const problem='ZAMMAD_URL muss eine HTTPS-Basisadresse sein.';
  await page.route(path,route=>route.fulfill({json:{articles:[],outgoing,problem}}));
  await openTarget(page);
  await expect(page.getByRole('region',{name:'Ticketverlauf'}).getByRole('alert')).toHaveText(problem);
  await expect(page.getByRole('button',{name:'Antwort schreiben'})).toHaveCount(0);
  await expect(page.getByRole('row',{name:/Angebot gesendet.*An Zammad übergeben/})).toBeVisible();
});

test('Eine neue Zuordnung derselben Ticket-ID ersetzt keinen offenen Entwurf',async({page})=>{
  let reconnected=false;
  const nextRevision='58dd8045-3d91-4aeb-93ac-2185a4adaabe';
  await page.route(path,route=>route.fulfill({json:reconnected ? {
    ...thread('Neu verknüpft'),ticket:{...ticket,revision:nextRevision},
  } : thread('Alte Zuordnung')}));
  await openTarget(page);
  const history=page.getByRole('region',{name:'Ticketverlauf'});
  await expect(history.getByText('Alte Zuordnung')).toBeVisible();
  await history.getByRole('button',{name:'In Notiz zitieren'}).click();
  await expect(page.getByRole('textbox',{name:'Interne Notiz'})).toHaveValue(/Alte Zuordnung/);

  reconnected=true;
  await page.getByRole('button',{name:'Verlauf aktualisieren'}).click();
  await expect(history.getByRole('alert')).toHaveText('Die Ticketverknüpfung hat sich geändert. Lade die Projektseite erneut.');
  await expect(history.getByText('Alte Zuordnung')).toHaveCount(0);
  await expect(history.getByText('Neu verknüpft')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Notiz hinzufügen'})).toHaveCount(0);
});

test('Ein Adresskonflikt schließt die Wiederholung und lässt den lokalen Versuch sichtbar',async({page})=>{
  const pending=holdRoute();
  const attempts=[{id:'muster-versuch',subject:'Prüfung Montageangebot',status:'unknown'}];
  await page.route(path,route=>route.fulfill({json:{ticket,articles:[],outgoing:attempts}}));
  await openTarget(page);
  const retry=page.getByRole('button',{name:'Erneut senden'});
  await expect(retry).toBeVisible();
  await page.route(path,route=>pending.resolve(route));
  await page.getByRole('button',{name:'Verlauf aktualisieren'}).click();
  const refresh=await pending.request;
  await retry.click();
  const dialog=page.getByRole('dialog',{name:'Zammad-Sendeversuch wiederholen'});
  await expect(dialog).toBeVisible();

  await settleResponse(page,refresh,{articles:[],outgoing:attempts,problem:'Dieses Ticket gehört zu einer anderen Zammad-Adresse.'});
  await expect(dialog).toHaveCount(0);
  await expect(retry).toHaveCount(0);
  await expect(page.getByRole('row',{name:/Prüfung Montageangebot.*Ausgang unklar/})).toBeVisible();
  await page.route(path,route=>route.fulfill({status:502,json:{error:'Verlauf vorübergehend nicht verfügbar.'}}));
  await page.getByRole('button',{name:'Verlauf aktualisieren'}).click();
  await expect(page.getByRole('alert')).toHaveText('Verlauf vorübergehend nicht verfügbar.');
  await expect(page.getByRole('button',{name:'Antwort schreiben'})).toHaveCount(0);
  await expect(retry).toHaveCount(0);
});

test('Ein beim Prüfen gemeldeter Adresskonflikt hat Vorrang vor einem laufenden Abruf',async({page})=>{
  const problem='Dieses Ticket gehört zu einer anderen Zammad-Adresse.';
  const previous={
    ...thread('Alter Verlauf'),outgoing:[{id:'muster-versuch',subject:'Prüfung Montageangebot',status:'unknown'}],
  };
  await page.route(path,route=>route.fulfill({json:previous}));
  await page.route(path+'/outgoing/muster-versuch',route=>route.fulfill({
    status:409,json:{error:problem,code:'zammad_ticket_origin_conflict'},
  }));
  await openTarget(page);
  const history=page.getByRole('region',{name:'Ticketverlauf'});
  await expect(history.getByText('Alter Verlauf')).toBeVisible();
  const pending=holdRoute();
  await page.route(path,route=>pending.resolve(route),{times:1});
  await page.getByRole('button',{name:'Verlauf aktualisieren'}).click();
  const refresh=await pending.request;
  await page.getByRole('button',{name:'Prüfen',exact:true}).click();
  await expect(history.getByRole('alert')).toHaveText(problem);
  await settleResponse(page,refresh,previous);
  await expect(history.getByRole('alert')).toHaveText(problem);
  await expect(history.getByText('Alter Verlauf')).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Erneut senden'})).toHaveCount(0);
  await expect(page.getByRole('row',{name:/Prüfung Montageangebot.*Ausgang unklar/})).toBeVisible();
  await page.getByRole('button',{name:'Verlauf aktualisieren'}).click();
  await expect(history.getByText('Alter Verlauf')).toBeVisible();
  await expect(page.getByRole('button',{name:'Erneut senden'})).toBeVisible();
});

function thread(subject:string) {
  return {ticket,outgoing:[],articles:[{id:1,kind:'internal-note',subject,body:'Synthetischer Ticketverlauf.'}]};
}

for(const fromOpening of [false,true]){
  test(fromOpening ? 'Ein erneuter Abruf beim Öffnen behält den jüngsten Fehler'
    : 'Eine ältere Antwort beendet den jüngsten manuellen Abruf nicht',async({page})=>{
    const older=holdRoute();
    const newer=holdRoute();
    const previous={...thread('Bisheriger Verlauf'),outgoing};
    const current=thread('Aktueller Verlauf');
    const currentError='Aktueller Abruf fehlgeschlagen';
    const olderTitle='Verspäteter Verlauf';
    const oldRequests:Route[]=[];
    let phase:'initial'|'older'|'newer'|'recovered'=fromOpening?'older':'initial';
    await page.route(path,route=>{
      expect(route.request().method()).toBe('GET');
      if(phase==='initial') return route.fulfill({json:previous});
      if(phase==='older'){
        oldRequests.push(route);
        return older.resolve(route);
      }
      if(phase==='newer') return newer.resolve(route);
      return route.fulfill({json:current});
    });
    await openTarget(page);
    const history=page.getByRole('region',{name:'Ticketverlauf',exact:true});
    const loading=page.getByRole('status').filter({hasText:loadingLabel});
    const refresh=page.getByRole('button',{name:'Verlauf aktualisieren',exact:true});
    const visibleVersion=history.getByText('Aktueller Verlauf',{exact:true});
    const previousVersion=history.getByText('Bisheriger Verlauf',{exact:true});
    const outgoingStatus=page.getByRole('row',{name:/Angebot gesendet.*An Zammad übergeben/});
    let newRequest:Route|undefined;
    if(!fromOpening){
      await expect(previousVersion).toBeVisible();
      phase='older';
      await refresh.click();
    }
    await older.request;
    try {
      await expect(loading).toBeVisible();
      await expect(history).toHaveAttribute('aria-busy','true');
      await expect(refresh).toBeEnabled();
      phase='newer';
      await refresh.press('Enter');
      await expect(refresh).toBeFocused();
      newRequest=await newer.request;

      if(fromOpening){
        await settleResponse(page,newRequest,{error:currentError},503);
        await expect(history.getByRole('alert')).toHaveText(currentError);
        await expect(loading).toHaveCount(0);
        for(const request of oldRequests) await settleResponse(page,request,thread(olderTitle));
        await expect(history.getByRole('alert')).toHaveText(currentError);
      }else{
        await expect(previousVersion).toBeVisible();
        await expect(outgoingStatus).toBeVisible();
        for(const request of oldRequests) await settleResponse(page,request,{error:'Alter Abruffehler'},503);
        await expect(loading).toBeVisible();
        await expect(history).toHaveAttribute('aria-busy','true');
        await expect(history.getByRole('alert')).toHaveCount(0);
        await expect(previousVersion).toBeVisible();
        await expect(outgoingStatus).toBeVisible();
        await settleResponse(page,newRequest,current);
        await expect(visibleVersion).toBeVisible();
      }
      await expect(history.getByText(olderTitle,{exact:true})).toHaveCount(0);
      await expect(loading).toHaveCount(0);
      await expect(history).toHaveAttribute('aria-busy','false');

      phase='recovered';
      const recovery=page.waitForResponse(response=>response.url().endsWith('/api/v1/projects/muster/zammad'));
      await refresh.click();
      expect((await recovery).ok()).toBe(true);
      await expect(visibleVersion).toBeVisible();
      await expect(history.getByRole('alert')).toHaveCount(0);
    } finally {
      await Promise.all(oldRequests.map(request=>request.abort().catch(()=>{})));
      await newRequest?.abort().catch(()=>{});
    }
  });
}

for(const staleStatus of [200,503]){
  test(`Verspäteter Ticketabruf (${staleStatus}) überschreibt weder aktuellen Stand noch Entwurf`,async({page})=>{
    const older=holdRoute();
    let phase:'initial'|'older'|'newer'|'recovered'='initial';
    const oldTitle='Alter Verlauf';
    const oldError='Alter Abruffehler';
    const currentTitle='Aktueller Verlauf';
    const currentError='Aktueller Abruffehler';
    await page.route(path,route=>{
      if(phase==='older') return older.resolve(route);
      if(phase==='newer' && staleStatus===200) return route.fulfill({status:503,json:{error:currentError}});
      return route.fulfill({json:thread(phase==='initial'?'Ausgangsverlauf':currentTitle)});
    });
    await page.route(path+'/notes',route=>route.fulfill({status:201,json:{status:'sent'}}));
    await openTarget(page);
    const history=page.getByRole('region',{name:'Ticketverlauf',exact:true});
    const refresh=page.getByRole('button',{name:'Verlauf aktualisieren',exact:true});
    const note=page.getByRole('textbox',{name:'Interne Notiz',exact:true});
    await expect(history.getByText('Ausgangsverlauf',{exact:true})).toBeVisible();
    phase='older';
    await refresh.click();
    const oldRequest=await older.request;
    try {
      phase='newer';
      await note.fill('Neue interne Notiz');
      await page.getByRole('button',{name:'Notiz hinzufügen',exact:true}).click();
      const current=staleStatus===200
        ? history.getByRole('alert').filter({hasText:currentError})
        : history.getByText(currentTitle,{exact:true});
      await expect(current).toBeVisible();
      await expect(note).toBeEmpty();
      await note.fill('Entwurf nach dem aktuellen Abruf');
      await settleResponse(page,oldRequest,staleStatus===200 ? thread(oldTitle) : {error:oldError},staleStatus);
      await expect(current).toBeVisible();
      await expect(history.getByText(oldTitle,{exact:true})).toHaveCount(0);
      await expect(history.getByText(oldError,{exact:true})).toHaveCount(0);
      await expect(note).toHaveValue('Entwurf nach dem aktuellen Abruf');

      phase='recovered';
      await refresh.click();
      await expect(history.getByText(currentTitle,{exact:true})).toBeVisible();
      await expect(history.getByRole('alert')).toHaveCount(0);
    } finally {
      await oldRequest.abort().catch(()=>{});
    }
  });
}

test('Ticketabruf aus verlassener Kommunikation verändert die erneut geöffnete Ansicht nicht',async({page})=>{
  const older=holdRoute();
  let initialView=true;
  const heldRequests:Route[]=[];
  await page.route(path,route=>{
    if(initialView) {
      heldRequests.push(route);
      return older.resolve(route);
    }
    return route.fulfill({json:thread('Verlauf nach Wiederöffnen')});
  });
  await openTarget(page);
  await older.request;
  const history=page.getByRole('region',{name:'Ticketverlauf',exact:true});
  try {
    await expect(history).toHaveAttribute('aria-busy','true');
    await page.getByRole('link',{name:'Überblick',exact:true}).click();
    await expect(history).toHaveCount(0);
    initialView=false;
    await page.getByRole('link',{name:'Kommunikation',exact:true}).click();
    const current=history.getByText('Verlauf nach Wiederöffnen',{exact:true});
    await expect(current).toBeVisible();
    const note=page.getByRole('textbox',{name:'Interne Notiz',exact:true});
    await note.fill('Entwurf nach Wiederöffnen');
    for(const request of heldRequests) {
      await settleResponse(page,request,thread('Verlauf aus verlassener Ansicht'));
    }
    await expect(current).toBeVisible();
    await expect(history.getByText('Verlauf aus verlassener Ansicht',{exact:true})).toHaveCount(0);
    await expect(note).toHaveValue('Entwurf nach Wiederöffnen');
  } finally {
    await Promise.all(heldRequests.map(request=>request.abort().catch(()=>{})));
  }
});

test('Nur ein aktueller Versandnachweis darf die unbestätigte interne Notiz zurücksetzen',async({page})=>{
  const older=holdRoute();
  const noteText='Interne Notiz mit unklarem Ergebnis';
  let attemptId='';
  let phase:'initial'|'older'|'newer'|'confirmed'='initial';
  await page.route(path+'/notes',route=>{
    attemptId=route.request().postDataJSON().id;
    return route.fulfill({status:201,json:{id:attemptId,status:'unknown'}});
  });
  const attempt=(status:string)=>({...thread('Synthetischer Verlauf'),outgoing:[
    {id:attemptId,subject:noteText,status},
  ]});
  await page.route(path,route=>{
    if(phase==='older') return older.resolve(route);
    return route.fulfill({json:phase==='initial' ? thread('Synthetischer Verlauf') : attempt(phase==='newer'?'unknown':'sent')});
  });
  await openTarget(page);
  const refresh=page.getByRole('button',{name:'Verlauf aktualisieren',exact:true});
  const note=page.getByRole('textbox',{name:'Interne Notiz',exact:true});
  await expect(page.getByText('Synthetischer Verlauf',{exact:true})).toBeVisible();
  phase='older';
  await refresh.click();
  const oldRequest=await older.request;
  try {
    phase='newer';
    await note.fill(noteText);
    await page.getByRole('button',{name:'Notiz hinzufügen',exact:true}).click();
    const unclear=page.getByRole('row',{name:/Ausgang unklar/});
    await expect(unclear).toBeVisible();
    await expect(note).toBeDisabled();

    await settleResponse(page,oldRequest,attempt('sent'));
    await expect(unclear).toBeVisible();
    await expect(note).toHaveValue(noteText);
    await expect(note).toBeDisabled();

    phase='confirmed';
    await refresh.click();
    await expect(page.getByRole('row',{name:/An Zammad übergeben/})).toBeVisible();
    await expect(note).toBeEnabled();
    await expect(note).toBeEmpty();
  } finally {
    await oldRequest.abort().catch(()=>{});
  }
});
