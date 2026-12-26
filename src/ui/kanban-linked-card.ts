import { useEffect, useRef, type RefObject } from 'react';
import type { KanbanCardLink } from './project-views';

export function useLinkedKanbanCard({board,link,hidden,editing,reveal}:{
  board:RefObject<HTMLDivElement|null>;link?:KanbanCardLink;hidden:boolean;editing:boolean;reveal:()=>void;
}) {
  const handled=useRef<KanbanCardLink>(undefined);

  useEffect(()=>{
    if(!link || handled.current===link || editing) return;
    if(hidden){
      reveal();
      return;
    }

    // The project heading receives focus on mount, before the card takes over.
    const frame=requestAnimationFrame(()=>{
      if(!board.current) return;
      const card=board.current.querySelector<HTMLButtonElement>(`[data-task-id="${CSS.escape(link.id)}"]`);
      const target=card ?? board.current;
      handled.current=link;
      const visibleArea=card?.closest('article') ?? target;
      visibleArea.scrollIntoView({block:'nearest',inline:'nearest'});
      target.focus({preventScroll:true});
    });
    return ()=>cancelAnimationFrame(frame);
  },[board,link,hidden,editing,reveal]);
}
