import type { Row } from './client';
import { projectHash, projectViews } from './project-views';

export function OpenEquipmentReturns({projectId,items,reservations}:{projectId:string;items:Row[];reservations:Row[]}) {
  const equipmentIds=new Set(items.filter(item=>item.kind==='equipment').map(item=>item.id));
  const quantity=reservations.reduce((total,row)=>{
    if(row.project_id===projectId && equipmentIds.has(row.item_id) && row.checked_out>0) return total+row.checked_out;
    return total;
  },0);
  if(quantity===0) return null;

  return <p className="subtle">
    <strong>{quantity} {quantity===1?'Gerät':'Geräte'} zurückzugeben</strong><br/>
    <a href={projectHash(projectId,'planning')}>{projectViews.planning} öffnen</a> und nach{' '}
    <strong>Nur offene Geräteausgaben</strong> filtern.
  </p>;
}
