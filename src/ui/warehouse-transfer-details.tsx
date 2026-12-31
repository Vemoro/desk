import { inventoryName,moment,name,type Row } from './client';
import type { Data } from './projects';
import { FormDialog,RowActions } from './widgets';

export type OpenTransferMovement={row:Row;trigger:HTMLButtonElement};

export function TransferMovementAction({row,open}:{row:Row;open:(movement:OpenTransferMovement)=>void}) {
  return <RowActions><button type="button" aria-describedby={`artikel-bewegung-${row.id} bewegung-${row.id}`}
    onClick={event=>open({row,trigger:event.currentTarget})}>Umlagerung ansehen</button></RowActions>;
}

function transferPair(row:Row,movements:Row[]) {
  const pair=movements.filter(movement=>movement.transfer_id===row.transfer_id);
  const outgoing=pair.find(movement=>movement.action==='transfer_out');
  const incoming=pair.find(movement=>movement.action==='transfer_in');
  if(pair.length!==2 || !outgoing || !incoming || !pair.some(movement=>movement.id===row.id)) return;
  return [outgoing,incoming];
}

export function TransferMovementDialog({movement,data,journal,dismiss}:{
  movement:OpenTransferMovement;data:Data;journal:Row[];dismiss:()=>void;
}) {
  const pair=transferPair(movement.row,journal);
  const rows=pair??[movement.row];
  const origin=rows[0];
  return <FormDialog title="Umlagerung zur Lagerbewegung" trigger={movement.trigger} dismiss={dismiss}>
    {()=> <div className="transfer-details booking-details">
      <dl className="transfer-overview">
        <div><dt>Artikel</dt><dd>{inventoryName(data.items,origin.item_id)}</dd></div>
        <div><dt>Menge</dt><dd>{origin.quantity}</dd></div>
        <div><dt>Buchungszeit</dt><dd>{moment(origin.created_at)}</dd></div>
        <div><dt>Erfasst durch</dt><dd>{name(data.users,origin.actor_id)}</dd></div>
      </dl>
      <div className="transfer-legs">
        {rows.map(row=>{
          const direction=row.action==='transfer_out'?'Abgang':'Zugang';
          return <section key={row.id} aria-label={direction}>
            <h3>{direction}</h3>
            <dl>
              <div><dt>Lagerort</dt><dd>{name(data.locations,row.location_id)}</dd></div>
              <div><dt>Buchungs-ID</dt><dd><code>{row.id}</code></dd></div>
            </dl>
          </section>;
        })}
      </div>
      {!pair&&<p role="status">Die Gegenbuchung ist in den geladenen Lagerbewegungen nicht eindeutig verfügbar.</p>}
    </div>}
  </FormDialog>;
}
