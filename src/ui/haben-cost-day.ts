import { useState } from 'react';
import type { HabenCostDayInput, HabenCostDayResponse, StartExpectation } from '../server/haben-cost-day-contract';
import { ApiError, api, calendarDate } from './client';
import { noWrite, type Run } from './widgets';

function dayRequest(accountId:string,input:HabenCostDayInput) {
  return api<HabenCostDayResponse>('integrations/haben/costs/day','POST',input,undefined,accountId);
}

function canRetry(problem:unknown) {
  return !(problem instanceof ApiError) || problem.status===429 || problem.status>=500;
}

export function useHabenCostDay(run:Run,accountId:string) {
  const [day,setDay]=useState<HabenCostDayResponse>();
  const [offset,setOffset]=useState(0);
  const [pending,setPending]=useState<'prepare'|'verify'|'page'>();
  const [verifying,setVerifying]=useState(false);
  const [blockedOperationId,setBlockedOperationId]=useState<string>();
  const [error,setError]=useState('');

  function reset() {
    setDay(undefined);
    setOffset(0);
    setVerifying(false);
    setBlockedOperationId(undefined);
    setError('');
  }

  async function advance(result:HabenCostDayResponse,phase:'prepare'|'verify',isCurrent:()=>boolean) {
    while(isCurrent()) {
      setDay(result);
      if(result.phase!==phase) return result;
      result=await dayRequest(accountId,{action:'advance',id:result.id});
    }
  }

  async function inspect(date:string,expected:StartExpectation,recoverLatest:()=>void) {
    if(day?.phase!=='prepare') reset();
    setPending('prepare');
    setError('');
    try {
      await run(async isCurrent=>{
        const result=day?.phase==='prepare' ? day : await dayRequest(accountId,{action:'start',day:date,expected});
        await advance(result,'prepare',isCurrent);
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(problem) {
      if(!canRetry(problem)) reset();
      setError(problem instanceof Error ? problem.message : 'Die Tagesvorschau konnte nicht geladen werden.');
      if(problem instanceof ApiError && problem.code==='haben_day_state_changed') recoverLatest();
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
        const result=await dayRequest(accountId,{action:'preview',id:day.id,offset:nextOffset});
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

  async function confirm(operation:Pick<HabenCostDayResponse,'id'|'day'>|undefined=day,recoverLatest?:()=>void) {
    if(!operation) return false;
    setPending('verify');
    setVerifying(true);
    setError('');
    try {
      return await run(async isCurrent=>{
        const result=await advance(await dayRequest(accountId,{action:'confirm',id:operation.id}),'verify',isCurrent);
        if(!isCurrent()) return noWrite;
        if(result?.phase!=='done') throw new Error('Desk konnte die Übernahme des Buchungstags nicht bestätigen.');
      },`Haben-Ist-Kosten für den ${calendarDate(operation.day)} übernommen.`,{reportInlineError:true});
    } catch(problem) {
      const message=problem instanceof Error ? problem.message : 'Die Übernahme konnte nicht bestätigt werden.';
      if(canRetry(problem)) {
        setError(message+' Setze die Übernahme fort, um den Buchungstag abzuschließen oder den Abschluss zu prüfen.');
      } else {
        reset();
        if(problem instanceof ApiError && problem.code==='haben_day_stale' && recoverLatest) {
          recoverLatest();
          setError(message);
        } else {
          setBlockedOperationId(operation.id);
          if(problem instanceof ApiError && problem.code==='haben_cost_preview_conflict') recoverLatest?.();
          setError(message+' Lade die Tagesvorschau erneut.');
        }
      }
      return false;
    } finally {
      setPending(undefined);
    }
  }

  return {day,offset,pending,verifying,blockedOperationId,error,reset,inspect,showPage,confirm};
}
