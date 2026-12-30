import { useState } from 'react';
import type { HabenCostDayInput, HabenCostDayResponse } from '../server/haben-cost-day-contract';
import { ApiError, api, calendarDate } from './client';
import { noWrite, type Run } from './widgets';

function dayRequest(input:HabenCostDayInput) {
  return api<HabenCostDayResponse>('integrations/haben/costs/day','POST',input);
}

function canRetry(problem:unknown) {
  return !(problem instanceof ApiError) || problem.status===429 || problem.status>=500;
}

export function useHabenCostDay(run:Run) {
  const [day,setDay]=useState<HabenCostDayResponse>();
  const [offset,setOffset]=useState(0);
  const [pending,setPending]=useState<'prepare'|'verify'|'page'>();
  const [verifying,setVerifying]=useState(false);
  const [error,setError]=useState('');

  function reset() {
    setDay(undefined);
    setOffset(0);
    setVerifying(false);
    setError('');
  }

  async function advance(result:HabenCostDayResponse,phase:'prepare'|'verify',isCurrent:()=>boolean) {
    while(isCurrent()) {
      setDay(result);
      if(result.phase!==phase) return result;
      result=await dayRequest({action:'advance',id:result.id});
    }
  }

  async function inspect(date:string) {
    if(day?.phase!=='prepare') reset();
    setPending('prepare');
    setError('');
    try {
      await run(async isCurrent=>{
        const result=day?.phase==='prepare' ? day : await dayRequest({action:'start',day:date});
        await advance(result,'prepare',isCurrent);
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(problem) {
      if(!canRetry(problem)) reset();
      setError(problem instanceof Error ? problem.message : 'Die Tagesvorschau konnte nicht geladen werden.');
    } finally {
      setPending(undefined);
    }
    return false;
  }

  async function showPage(nextOffset:number) {
    if(!day) return false;
    setPending('page');
    setError('');
    try {
      await run(async isCurrent=>{
        const result=await dayRequest({action:'preview',id:day.id,offset:nextOffset});
        if(isCurrent()) {
          setDay(result);
          setOffset(nextOffset);
        }
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(problem) {
      if(problem instanceof ApiError && problem.status===409) reset();
      setError(problem instanceof Error ? problem.message : 'Die Vorschauseite konnte nicht geladen werden.');
    } finally {
      setPending(undefined);
    }
    return false;
  }

  async function confirm() {
    if(!day) return false;
    setPending('verify');
    setVerifying(true);
    setError('');
    try {
      return await run(async isCurrent=>{
        const result=await advance(await dayRequest({action:'confirm',id:day.id}),'verify',isCurrent);
        if(!isCurrent()) return noWrite;
        if(result?.phase!=='done') throw new Error('Desk konnte die Übernahme des Buchungstags nicht bestätigen.');
      },`Haben-Ist-Kosten für den ${calendarDate(day.day)} übernommen.`,{reportInlineError:true});
    } catch(problem) {
      const message=problem instanceof Error ? problem.message : 'Die Übernahme konnte nicht bestätigt werden.';
      if(canRetry(problem)) {
        setError(message+' Setze die Übernahme fort, um den Buchungstag abzuschließen oder den Abschluss zu prüfen.');
      } else {
        reset();
        setError(message+' Lade die Tagesvorschau erneut.');
      }
      return false;
    } finally {
      setPending(undefined);
    }
  }

  return {day,offset,pending,verifying,error,reset,inspect,showPage,confirm};
}
