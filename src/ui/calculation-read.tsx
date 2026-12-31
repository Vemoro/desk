import { useCallback,useState } from 'react';
import { type Row } from './client';
import { loadCalculationLines } from './named-list-data';
import { useScopedRead,type ScopedRead } from './scoped-read';
import type { Run } from './widgets';

export type CalculationSession = { session:number; endSession:(expected:number)=>void };

export function useCalculationLines(projectId:string|undefined,access?:CalculationSession,revision=0,enabled=true) {
  const load=useCallback((signal:AbortSignal)=>projectId ? loadCalculationLines(projectId,signal) : Promise.resolve([]),[projectId]);
  return useScopedRead(load,access?.session,projectId,revision,session=>access?.endSession(session),enabled);
}

export function useProjectCalculation(projectId:string|undefined,access:CalculationSession|undefined,enabled:boolean,run:Run) {
  const [revision,setRevision]=useState(0);
  const lineLoad=useCalculationLines(projectId,access,revision,enabled);
  const runCalculation:Run=(operation,feedback,options)=>run(operation,feedback,{
    ...options,
    onSaved:saved=>{
      setRevision(saved);
      options?.onSaved?.(saved);
    },
  });
  return {lineLoad,runCalculation};
}

export function CalculationLoadNotice({status,value,reload}:ScopedRead<Row[]>) {
  if(status==='ready') return null;
  if(status==='loading') return <p className="subtle" role="status">Kalkulationspositionen werden geladen …{
    value && ' Die angezeigten Planwerte können veraltet sein.'}</p>;
  return <div className="notice actions">
    <p role="alert">Kalkulationspositionen konnten nicht vollständig geladen werden.{
      value && ' Die angezeigten Planwerte können veraltet sein.'}</p>
    <button type="button" onClick={reload}>Kalkulationspositionen erneut laden</button>
  </div>;
}
