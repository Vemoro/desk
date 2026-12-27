import { useEffect,useId,useRef,useState } from 'react';
import { calculationCopyInput,type Snapshot } from '../server/calculation-copy-contract';
import { api,ApiError,type Row } from './client';
import { calculationLineCents,formatCalculationTotal } from './calculation-money';
import { Field } from './field';
import { loadCalculationLines } from './named-list-data';
import { ObjectChoice,projectChoices } from './object-choice';
import { Form,FormDialog,type Run } from './widgets';

type Props={projectId:string;accountId:string;projects:Row[];contacts:Row[];lines:Row[];run:Run};
const sourceChanged='calculation_copy_source_changed';
const actionLabel='Positionen aus Projekt übernehmen';

export function sourceLines(lines:Row[],source:string):Snapshot[] {
  return lines.filter(line=>line.project_id===source).map(({id,kind,name,quantity,unit_cents})=>
    ({id,kind,name,quantity,unit_cents}));
}

function readSelection(value:string|undefined) {
  try {
    return calculationCopyInput.safeParse(JSON.parse(value ?? 'null')).data;
  } catch {
    return undefined;
  }
}

export function LineDescription({line}:{line:Snapshot}) {
  const {kind,name,quantity,unit_cents}=line;
  return <>{name}<small>
    {kind==='buy'?'Einkauf':'Verkauf'} · Menge {quantity} · Netto-Einzelpreis {formatCalculationTotal(BigInt(unit_cents))}
    {' · Gesamt '}{formatCalculationTotal(calculationLineCents(quantity,unit_cents))}
  </small></>;
}

export function LineOptions({lines,selected,disabled,toggle}:{
  lines:Snapshot[];selected:string[];disabled:boolean;toggle:(id:string,checked:boolean)=>void;
}) {
  return <fieldset className="checklist-options" disabled={disabled}>
    <legend>Kalkulationspositionen</legend>
    {lines.map(line=><Field key={line.id} className="checkbox-label checklist-option" label={<LineDescription line={line}/>}>
      {props=><input {...props} type="checkbox" checked={selected.includes(line.id)}
        onChange={event=>toggle(line.id,event.currentTarget.checked)}/>}
    </Field>)}
  </fieldset>;
}

function CalculationCopyForm({projectId,accountId,projects,contacts,lines,run,save}:Props & {
  save:(action:()=>Promise<boolean>)=>Promise<boolean>;
}) {
  const [source,setSource]=useState('');
  const [available,setAvailable]=useState<Snapshot[]>([]);
  const [selected,setSelected]=useState<string[]>([]);
  const [stale,setStale]=useState(false);
  const [refreshing,setRefreshing]=useState(false);
  const [refreshError,setRefreshError]=useState('');
  const [revision,setRevision]=useState(0);
  const [refreshedLines,setRefreshedLines]=useState<Row[]>();
  const sourceControl=useRef<HTMLDivElement>(null);
  const hintId=useId();
  const sources=projectChoices(projects.filter(project=>project.id!==projectId),contacts);
  const selection={source_project_id:source,lines:available.filter(line=>selected.includes(line.id))};

  useEffect(()=>{
    if(revision>0) sourceControl.current?.querySelector<HTMLElement>('[role="combobox"]')?.focus();
  },[revision]);

  function choose(project:string,rows:Row[]) {
    setSource(project);
    setAvailable(sourceLines(rows,project));
    setSelected([]);
    setStale(false);
    setRefreshError('');
  }

  async function refresh() {
    setRefreshing(true);
    setRefreshError('');
    try {
      const current=await loadCalculationLines();
      setRefreshedLines(current);
      choose(source,current);
      setRevision(value=>value+1);
    } catch {
      setRefreshError('Die Vorschau konnte nicht aktualisiert werden.');
    } finally {setRefreshing(false);}
  }

  async function submit({calculation}:Record<string,string>,key?:string) {
    const input=readSelection(calculation);
    if(!input) throw new Error('Die gespeicherte Auswahl ist nicht lesbar.');
    return save(()=>run(async()=>{
      try {
        await api(`projects/${projectId}/calculation/copy`,'POST',input,key,accountId);
      } catch(error) {
        if(error instanceof ApiError && error.code===sourceChanged) {
          setSource(input.source_project_id);
          setStale(true);
        }
        if(error instanceof TypeError) throw new Error('Desk konnte die Antwort nicht abrufen.');
        throw error;
      }
    },input.lines.length===1 ? 'Position übernommen.' : `${input.lines.length} Positionen übernommen.`,
    {reportInlineError:true}));
  }

  return <Form key={revision} fields={[]} caption="Ausgewählte Positionen übernehmen" submit={submit} revealError
    retryScope={`calculation-copy:${accountId}:${projectId}`} rejectionStatuses={[400,403,404,409,413]}
    definitiveRetryCodes={[sourceChanged]} prepare={()=>({calculation:JSON.stringify(selection)})}
    retryNote="Ein neuer Vorgang kann weitere Positionen anlegen."
    submitBlockedBy={stale || selection.lines.length===0 ? hintId : undefined}>
    {({locked,pendingValues})=>{
      const pending=pendingValues && readSelection(pendingValues.calculation);
      return <>
        <div ref={sourceControl}>
          <ObjectChoice label="Quellprojekt" choices={sources} value={pending?.source_project_id ?? source} required
            disabled={locked || refreshing || !sources.length} onChoose={project=>choose(project,refreshedLines ?? lines)}/>
        </div>
        {pending ? <ul className="checklist-preview" aria-label="Positionen im offenen Sendeversuch">
          {pending.lines.map(line=><li key={line.id} className="checklist-option"><LineDescription line={line}/></li>)}
        </ul> : <>
          <p id={hintId} className="subtle">
            {stale ? 'Aktualisiere die Vorschau und wähle die Positionen erneut aus.' :
              !sources.length ? 'Es gibt kein weiteres Projekt.' : !source ? 'Wähle ein Quellprojekt aus.' :
              !available.length ? 'Dieses Projekt hat keine Kalkulationspositionen.' :
              'Wähle die Positionen aus und prüfe Mengen und Preise vor der Übernahme.'}
          </p>
          {available.length>0 && <LineOptions lines={available} selected={selected} disabled={locked || stale || refreshing}
            toggle={(id,checked)=>setSelected(current=>checked ? [...current,id] : current.filter(value=>value!==id))}/>}
          {(stale || (source && available.length===0)) && <div>
            <button type="button" disabled={refreshing} onClick={()=>void refresh()}>{refreshing?'Wird geladen …':'Vorschau aktualisieren'}</button>
            {refreshError && <p role="alert" className="inline-error">{refreshError}</p>}
          </div>}
        </>}
      </>;
    }}
  </Form>;
}

export function CalculationCopy(props:Props) {
  const [trigger,setTrigger]=useState<HTMLButtonElement>();
  return <>
    <button type="button" aria-haspopup="dialog" onClick={event=>setTrigger(event.currentTarget)}>{actionLabel}</button>
    {trigger && <FormDialog title={actionLabel} closeLabel="Abbrechen" trigger={trigger} dismiss={()=>setTrigger(undefined)}>
      {save=><CalculationCopyForm {...props} save={save}/>}
    </FormDialog>}
  </>;
}
