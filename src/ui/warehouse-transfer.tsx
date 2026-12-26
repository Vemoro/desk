import { useEffect, useRef } from 'react';
import { api } from './client';
import { articleChoices } from './object-choice';
import type { Data } from './projects';
import { Expand, Form, hasPendingWrite, options, type Run } from './widgets';

export function WarehouseTransfer({data,run,accountId}:{data:Data;run:Run;accountId:string}) {
  const panel=useRef<HTMLDetailsElement>(null);
  const retryScope='stock-transfers:'+accountId;
  useEffect(()=>{
    if (panel.current && hasPendingWrite(retryScope)) panel.current.open=true;
  },[retryScope]);
  const locations=options(data.locations);

  return <Expand title="Bestand umlagern" detailsRef={panel}>
    <Form caption="Umlagerung buchen" retryScope={retryScope} revealError rejectionStatuses={[400,404,409]}
      fields={[
        {name:'item_id',label:'Artikel für Umlagerung',searchChoices:articleChoices(data.items),required:true},
        {name:'source_location_id',label:'Quelllager',choices:locations,required:true},
        {name:'destination_location_id',label:'Ziellager',choices:locations,required:true},
        {name:'quantity',label:'Umlagerungsmenge',type:'number',min:1,max:1_000_000,value:1,required:true},
      ]}
      submit={(input,key)=>run(()=>api('stock/transfers','POST',{
        item_id:input.item_id,source_location_id:input.source_location_id,
        destination_location_id:input.destination_location_id,quantity:Number(input.quantity),
      },key,accountId),'Umlagerung gebucht.',{reportInlineError:true})}/>
  </Expand>;
}
