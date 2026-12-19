import { useEffect,type RefObject } from 'react';
import { api,type Row } from './client';
import { contactChoices } from './object-choice';
import { Expand,Form,hasPendingWrite,type Run } from './widgets';

export function ProjectCreation({accountId,contacts,details,run,select}:{
  accountId:string; contacts:Row[]; details:RefObject<HTMLDetailsElement|null>; run:Run; select:(id:string)=>void;
}) {
  const retryScope=`projects:${accountId}:create`;
  useEffect(()=>{
    if(details.current && hasPendingWrite(retryScope)) details.current.open=true;
  },[details,retryScope]);

  return <Expand title="Projekt anlegen" detailsRef={details}>
    <Form caption="Projekt speichern" retryScope={retryScope} retryNote="Ein neuer Vorgang kann ein weiteres Projekt anlegen."
      rejectionStatuses={[400,403,409]} revealError fields={[
      {name:'name',label:'Projektname',required:true},
      {name:'contact_id',label:'Interessent',searchChoices:contactChoices(contacts),required:true},
      {name:'due',label:'Termin',type:'date'},
      {name:'notes',label:'Notiz',type:'textarea'},
    ]} submit={(fields,key)=>run(async(isCurrent)=>{
      const project=await api<Row>('projects','POST',{...fields,due:fields.due||null},key,accountId).catch(error=>{
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      });
      if(isCurrent()) select(project.id);
    },'Projekt angelegt.',{reportInlineError:true})}/>
  </Expand>;
}
