import { useCallback, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import './list-pages.css';

const pageSize=50;

export function listPageAt(index:number) {
  return Math.floor(index/pageSize);
}

export function useListPages<T>(matches:T[]) {
  const [selectedPage,setPage]=useState(0);
  const lastPage=Math.max(0,listPageAt(matches.length-1));
  const page=Math.min(selectedPage,lastPage);
  if(page!==selectedPage) setPage(page);
  return {page,lastPage,setPage,total:matches.length,rows:matches.slice(page*pageSize,(page+1)*pageSize)};
}

export function ListPages({page,lastPage,setPage,total,fallback,label,countLabel,savingLabel,loading=false}:{
  page:number; lastPage:number; setPage:(page:number)=>void; total:number;
  fallback:RefObject<HTMLElement|null>; label:string; countLabel:string; savingLabel?:string; loading?:boolean;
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
    if(loading || savingLabel || next<0 || next>lastPage) return;
    setPage(next);
    const anchor=beforePager.current;
    if(anchor && anchor.getBoundingClientRect().top<0) anchor.scrollIntoView({block:'start'});
  }

  if(!lastPage) return null;
  const first=page*pageSize+1;
  const end=Math.min((page+1)*pageSize,total);
  return <>
    <div ref={beforePager}/>
    <nav ref={bindPager} aria-label={label} className="list-pages">
      <span className="subtle" role="status">{countLabel} {first}–{end} von {total}{savingLabel && ' · '+savingLabel}</span>
      <div className="actions">
        <button type="button" aria-disabled={loading || Boolean(savingLabel) || page===0} onClick={()=>changePage(page-1)}>Zurück</button>
        <button type="button" aria-disabled={loading || Boolean(savingLabel) || page===lastPage} onClick={()=>changePage(page+1)}>Weiter</button>
      </div>
    </nav>
  </>;
}
