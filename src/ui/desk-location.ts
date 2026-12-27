import { useEffect, useState, type RefObject } from 'react';
import type { SearchTarget } from './global-search';
import { sections, type Section } from './navigation-targets';
import { projectHash, projectView, type KanbanCardLink, type ProjectView, type ReservationLink } from './project-views';

import { endedCheckoutsPath } from './warehouse-checkouts';
import type { WarehousePreparationLink } from './warehouse-preparation-link';

export function useDeskLocation(setNotice:(notice:{message:string;error:boolean})=>void,closeSearch:RefObject<(()=>void)|null>) {
  const [section,setSection]=useState<Section>('dashboard');
  const [detailId,setDetailId]=useState('');
  const [view,setView]=useState<ProjectView>('overview');
  const [cardLink,setCardLink]=useState<KanbanCardLink>();
  const [reservationLink,setReservationLink]=useState<ReservationLink>();
  const [warehouseLink,setWarehouseLink]=useState<WarehousePreparationLink>();
  const [warehouseOnlyEnded,setWarehouseOnlyEnded]=useState(false);
  const [planningReturn,setPlanningReturn]=useState<ReservationLink>();
  const [searchFocus,setSearchFocus]=useState<SearchTarget>();

  useEffect(()=>{
    function onHash(event?:HashChangeEvent) {
      const [route,id,requestedView,recordId,...extra]=location.hash.slice(1).split('/');
      if(route==='desk-main') return;
      const [oldRoute,oldId,oldView,oldRecord,...oldExtra]=event ? new URL(event.oldURL).hash.slice(1).split('/') : [route,id];
      if(oldRoute!==route || (route==='settings' && id!==oldId)) setNotice({message:'',error:false});
      const next=Object.hasOwn(sections,route) ? route as Section : 'dashboard';
      setSection(next);
      setDetailId(next==='projects'||next==='contacts'||next==='settings' ? id ?? '' : '');
      setView(projectView(next==='projects' && id ? requestedView : undefined));
      const record=next==='projects' && id && recordId && !extra.length ? {projectId:id,id:recordId} : undefined;
      const task=requestedView==='tasks' ? record : undefined;
      const reservation=requestedView==='planning' ? record : undefined;
      if(task || reservation) closeSearch.current?.();
      setCardLink(task);
      setReservationLink(reservation);
      setWarehouseOnlyEnded(next==='warehouse' && id===endedCheckoutsPath && !requestedView && !recordId && !extra.length);
      setWarehouseLink(next==='warehouse' && (id==='issue' || id==='return' || id==='consume') && requestedView && recordId && !extra.length
        ? {projectId:requestedView,id:recordId,action:id} : undefined);
      setPlanningReturn(next==='planning' && oldRoute==='projects' && oldView==='planning'
        && oldId && oldRecord && !oldExtra.length ? {projectId:oldId,id:oldRecord} : undefined);
    }
    onHash();
    window.addEventListener('hashchange',onHash);
    return ()=>window.removeEventListener('hashchange',onHash);
  },[setNotice,closeSearch]);

  useEffect(()=>{
    if(!searchFocus) return;
    const frame=requestAnimationFrame(()=>{
      document.getElementById('desk-main')?.focus({preventScroll:true});
      const contact=searchFocus.section==='contacts' && searchFocus.id
        ? document.querySelector('#desk-contact-detail header') : null;
      if(contact) contact.scrollIntoView({block:'nearest'});
      else window.scrollTo(0,0);
    });
    return ()=>cancelAnimationFrame(frame);
  },[searchFocus]);

  function navigate(to:Section,id='',targetView:ProjectView='overview') {
    setNotice({message:'',error:false});
    setSection(to);
    setDetailId(id);
    setView(targetView);
    setCardLink(undefined);
    setReservationLink(undefined);
    setWarehouseLink(undefined);
    setWarehouseOnlyEnded(false);
    location.hash=id && to==='projects' ? projectHash(id,targetView) : id && to==='contacts' ? '#contacts/'+id : to;
  }

  function searchNavigate(target:SearchTarget) {
    navigate(target.section,target.id,target.view);
    setSearchFocus({...target});
  }

  return {section,detailId,view,cardLink,reservationLink,warehouseLink,warehouseOnlyEnded,planningReturn,navigate,searchNavigate};
}
