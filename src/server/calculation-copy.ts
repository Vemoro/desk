import type { CalculationCopyInput,CalculationLine,Snapshot } from './calculation-copy-contract';
import { writeCreationOnce } from './create-write';
import { calculationLineState,recordCalculationChanges } from './calculation-line-history';
import { db,rows,type Query } from './db';
import { DeskError } from './errors';

function matchesSnapshot(actual:Snapshot|undefined,expected:Snapshot) {
  return actual?.kind===expected.kind && actual.name===expected.name
    && actual.quantity===expected.quantity && actual.unit_cents===expected.unit_cents;
}

export async function saveCalculationCopy(query:Query,projectId:string,source:string,lines:Snapshot[],actorId:string) {
  const projects=await rows<{id:string}>(query,'SELECT id FROM projects WHERE id IN ($1,$2) ORDER BY id FOR KEY SHARE',
    [projectId,source]);
  if(projects.length!==2) throw new DeskError(404,'Quell- oder Zielprojekt nicht gefunden.');
  const sourceLines=await rows<Snapshot>(query,`
    SELECT id,kind,name,quantity,unit_cents FROM lines WHERE project_id=$1 AND id IN (
      SELECT value::uuid FROM jsonb_array_elements_text($2::text::jsonb)
    ) ORDER BY id FOR SHARE
  `,[source,JSON.stringify(lines.map(line=>line.id))]);
  const snapshot=new Map(sourceLines.map(line=>[line.id,line]));
  if(lines.some(line=>!matchesSnapshot(snapshot.get(line.id),line))) {
    throw new DeskError(409,'Die ausgewählten Quellpositionen haben sich geändert. Prüfe die Vorschau erneut.',
      'calculation_copy_source_changed');
  }
  const copied=await rows<CalculationLine>(query,`
    WITH selected AS (
      SELECT gen_random_uuid() AS id, value->>'kind' AS kind, value->>'name' AS name,
             (value->>'quantity')::integer AS quantity, (value->>'unit_cents')::integer AS unit_cents, ordinality
      FROM jsonb_array_elements($2::text::jsonb) WITH ORDINALITY
    ), created AS (
      INSERT INTO lines(id,project_id,kind,name,quantity,unit_cents)
      SELECT id,$1,kind,name,quantity,unit_cents FROM selected RETURNING *
    )
    SELECT created.* FROM created JOIN selected USING(id) ORDER BY selected.ordinality
  `,[projectId,JSON.stringify(lines)]);
  await recordCalculationChanges(query,projectId,actorId,'copied',copied.map(line=>({
    line_id:line.id,previous_state:null,current_state:calculationLineState(line),
  })));
  return {lines:copied};
}

export function copyCalculationLines(targetProjectId:string,input:CalculationCopyInput,actorId:string,requestKey?:string) {
  const projectId=targetProjectId.toLowerCase();
  const source=input.source_project_id.toLowerCase();
  if(source===projectId) throw new DeskError(400,'Wähle ein anderes Quellprojekt.');
  const lines=normalizeCalculationSnapshots(input.lines);
  const write=(query:Query)=>saveCalculationCopy(query,projectId,source,lines,actorId);
  return requestKey ? writeCreationOnce('calculation_copy_requests',{actorId,key:requestKey},{projectId,source,lines},write) : db.begin(write);
}

export function normalizeCalculationSnapshots(lines:Snapshot[]) {
  const normalized=lines.map(line=>({...line,id:line.id.toLowerCase()}));
  if(new Set(normalized.map(line=>line.id)).size!==normalized.length) throw new DeskError(400,'Eine Quellposition wurde mehrfach ausgewählt.');
  return normalized;
}
