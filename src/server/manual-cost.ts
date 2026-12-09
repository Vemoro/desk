import { createHash } from 'node:crypto';
import type { CheckedManualCost, CheckedManualCostResult } from './contracts';
import { getProject } from './core';
import { db, first } from './db';
import { DeskError } from './errors';

type ManualCostRow = {id:string;project_id:string|null;name:string;cents:number;row_version:string};
const saved = {status:'saved'} as const;

export async function saveCheckedManualCost(input:CheckedManualCost):Promise<CheckedManualCostResult> {
  return db.begin(async transaction=>{
    const projectId=input.project_id===null ? null : (await getProject(input.project_id,transaction)).id;
    if(!input.revision) {
      const inserted=await first(transaction,`INSERT INTO costs(project_id,source,reference,name,cents)
        VALUES($1,'manual',$2,$3,$4) ON CONFLICT(source,reference) DO NOTHING RETURNING id`,
        [projectId,input.reference,input.name,input.cents]);
      if(inserted) return saved;
    }

    // Lock the current version so assignment, imports and legacy writes cannot change it between comparison and update.
    const row=await first<ManualCostRow>(transaction,`SELECT id,project_id,name,cents,xmin::text AS row_version
      FROM costs WHERE source='manual' AND reference=$1 FOR UPDATE`,[input.reference]);
    if(!row || row.project_id!==projectId) {
      throw new DeskError(409,'Diese manuelle Belegreferenz ist bereits belegt. Prüfe sie oder ändere die Projektzuordnung in der Zeile des vorhandenen Belegs.','manual_cost_assignment_conflict');
    }
    const unchanged=row.name===input.name && row.cents===input.cents;
    if(unchanged && !input.revision) return saved;

    // The browser uses this version only for the open confirmation. Include the current values in the token.
    const revision=createHash('sha256')
      .update(JSON.stringify([row.id,row.project_id,row.name,row.cents,row.row_version,input.name,input.cents]))
      .digest('hex');
    if(revision!==input.revision) return {status:'confirm',current:{name:row.name,cents:row.cents,revision}};

    if(unchanged) return saved;
    await transaction.unsafe('UPDATE costs SET name=$2,cents=$3 WHERE id=$1',[row.id,input.name,input.cents]);
    return saved;
  });
}
