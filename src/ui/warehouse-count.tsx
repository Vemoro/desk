import { useState } from 'react';
import { type Row } from './client';
import { articleChoices } from './object-choice';
import type { Data } from './projects';
import { CountForm } from './warehouse-count-form';
import { CountHistory } from './warehouse-count-history';
import { FormDialog, type Run } from './widgets';

type CountView='form'|'history';

export function WarehouseCount({data,run,accountId}:{data:Data;run:Run;accountId:string}) {
  const [dialog,setDialog]=useState<{view:CountView;trigger:HTMLButtonElement}>();
  const articles=countArticles(data.items);
  if(!dialog && (!articles.length || !data.locations.length)) return null;
  const title=dialog?.view==='form'?'Bestand abgleichen':'Zählverlauf';

  return <>
    <button type="button" onClick={event=>setDialog({view:'history',trigger:event.currentTarget})}>Zählverlauf</button>
    <button type="button" onClick={event=>setDialog({view:'form',trigger:event.currentTarget})}>Bestand abgleichen</button>
    {dialog && <FormDialog title={title} trigger={dialog.trigger} dismiss={()=>setDialog(undefined)}>
      {save=>dialog.view==='form'
        ? <CountForm articles={articles} locations={data.locations} run={run} accountId={accountId} save={save}/>
        : <CountHistory articles={articles} data={data}/>}
    </FormDialog>}
  </>;
}

function countArticles(items:Row[]) {
  return articleChoices(items.filter(item=>item.inventory_number==null));
}
