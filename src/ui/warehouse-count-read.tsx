import { useEffect, useState } from 'react';
import { api } from './client';

type CountRead<T>={path:string;revision:number;data?:T;failed?:true};

export function useCountRead<T>(path:string,revision:number) {
  const [loaded,setLoaded]=useState<CountRead<T>>();
  useEffect(()=>{
    if(!path) return;
    let active=true;
    void api<T>(path).then(data=>{
      if(active) setLoaded({path,revision,data});
    },()=>{
      if(active) setLoaded({path,revision,failed:true});
    });
    return ()=>{active=false;};
  },[path,revision]);
  return loaded?.path===path && loaded.revision===revision ? loaded : undefined;
}
