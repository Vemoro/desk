import type { CostLoad } from './cost-load';

export function CostLoadNotice({status,reload}:{status:CostLoad<unknown>['status'];reload:()=>void}) {
  if(status==='ready') return null;
  if(status==='loading') return <p className="notice" role="status">Ist-Kosten werden geladen …</p>;
  return <div className="notice actions">
    <p role="alert">Ist-Kosten konnten nicht vollständig geladen werden.</p>
    <button type="button" onClick={reload}>Ist-Kosten erneut laden</button>
  </div>;
}
