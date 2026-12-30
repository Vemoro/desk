import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import './cost-pages.css';

const pageSize=50;

export function useCostPages<T>(matches:T[]) {
  const [selectedPage,setPage]=useState(0);
  const lastPage=Math.max(0,Math.ceil(matches.length/pageSize)-1);
  const page=Math.min(selectedPage,lastPage);
  if(page!==selectedPage) setPage(page);
  return {page,lastPage,setPage,total:matches.length,rows:matches.slice(page*pageSize,(page+1)*pageSize)};
}

export function CostPages({page,lastPage,setPage,total,fallback,saving=false,loading=false}:{
  page:number; lastPage:number; setPage:(page:number)=>void; total:number;
  fallback:RefObject<HTMLElement|null>; saving?:boolean; loading?:boolean;
}) {
  const beforePager=useRef<HTMLDivElement>(null);
  const pager=useRef<HTMLElement>(null);
  const pagerLostFocus=useRef(false);
  const bindPager=useCallback((element:HTMLElement|null)=>{
    if(!element && pager.current?.contains(document.activeElement)) pagerLostFocus.current=true;
    pager.current=element;
  },[]);

  useLayoutEffect(()=>{
    if(!pagerLostFocus.current) return;
    pagerLostFocus.current=false;
    if(document.activeElement===document.body) fallback.current?.focus();
  },[lastPage,fallback]);

  function changePage(next:number) {
    if(loading || saving || next<0 || next>lastPage) return;
    setPage(next);
    const anchor=beforePager.current;
    if(anchor && anchor.getBoundingClientRect().top<0) anchor.scrollIntoView({block:'start'});
  }

  if(!lastPage) return null;
  const first=page*pageSize+1;
  const end=Math.min((page+1)*pageSize,total);
  return <>
    <div ref={beforePager}/>
    <nav ref={bindPager} aria-label="Belegseiten" className="cost-pages">
      <span className="subtle" role="status">Belege {first}–{end} von {total}{saving && ' · Zuordnung wird gespeichert'}</span>
      <div className="actions">
        <button type="button" aria-disabled={loading || saving || page===0} onClick={()=>changePage(page-1)}>Zurück</button>
        <button type="button" aria-disabled={loading || saving || page===lastPage} onClick={()=>changePage(page+1)}>Weiter</button>
      </div>
    </nav>
  </>;
}
