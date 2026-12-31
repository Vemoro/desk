import { useLayoutEffect,useRef,useState } from 'react';
import { type Row } from './client';
import { listPageAt,useListPages } from './list-pages';
import type { ScopedRead } from './scoped-read';

function movementAnchor(id:string) {
  return document.getElementById(`bewegung-${id}`);
}

export function useMovementPages(visible:Row[],journal:Row[],opened:string,writing:string,status:ScopedRead<Row[]>['status']) {
  const {rows,...pages}=useListPages(visible);
  const {page,setPage}=pages;
  const search=useRef<HTMLInputElement>(null);
  const positions=new Map(visible.map((row,index)=>[row.id,listPageAt(index)]));
  const choice=useRef(0);
  const restore=useRef<{id:string;before:Row[];choice:number}|undefined>(undefined);
  const [linkTarget,setLinkTarget]=useState<string>();

  useLayoutEffect(()=>{
    if(!linkTarget) return;
    const target=movementAnchor(linkTarget);
    target?.focus({preventScroll:true});
    target?.scrollIntoView({block:'center'});
    setLinkTarget(undefined);
  },[linkTarget]);

  useLayoutEffect(()=>{
    const pending=restore.current;
    if(!pending || opened===pending.id || writing || status==='loading') return;
    const anchor=movementAnchor(pending.id);
    const destination=positions.get(pending.id);
    const userFocus=document.activeElement!==document.body && document.activeElement!==anchor;
    const userPage=destination!==undefined && choice.current!==pending.choice;
    if(userFocus || userPage) {
      if(status==='ready') restore.current=undefined;
      return;
    }

    if(destination!==undefined && destination!==page) {
      setPage(destination);
      return;
    }
    if(status==='ready') restore.current=undefined;
    if(!anchor?.getClientRects().length) {
      search.current?.focus();
      return;
    }
    const updated=journal!==pending.before;
    const action=updated ? anchor.closest('tr')?.querySelector<HTMLButtonElement>('[data-correction-action]:not(:disabled)') : null;
    (action??anchor).focus();
  });

  function selectPage(next:number) {
    choice.current++;
    setPage(next);
  }
  function showOriginal(id:string) {
    const destination=positions.get(id);
    if(destination===undefined) return;
    selectPage(destination);
    setLinkTarget(id);
  }

  function prepareRestore(id:string) {
    const pending={id,before:journal,choice:choice.current};
    return ()=>{restore.current=pending;};
  }

  return {rows,search,positions,pages:{...pages,setPage:selectPage},showOriginal,prepareRestore};
}
