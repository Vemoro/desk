import type { CostLoad } from './cost-load';

export function CostLoadNotice({status,reload,showingPrevious=false}:{status:CostLoad<unknown>['status'];reload:()=>void;showingPrevious?:boolean}) {
  if(status==='ready') return null;
  const previous=showingPrevious?' Die angezeigten Belege können veraltet sein.':'';
  if(status==='loading') return <p className="notice" role="status">Ist-Kosten werden geladen …{previous}</p>;
  return <div className="notice actions">
    <p role="alert">Ist-Kosten konnten nicht vollständig geladen werden.{previous}</p>
    <button type="button" onClick={reload}>Ist-Kosten erneut laden</button>
  </div>;
}
