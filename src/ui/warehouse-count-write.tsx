import { useEffect, useRef, useState } from 'react';
import { stockCountConflictResponse, stockCountResult, type StockCountState } from '../server/stock-count-contracts';
import { api, ApiError } from './client';
import { countPath, type CountPair } from './warehouse-count-fields';
import type { Run } from './widgets';

export type CountDraft=CountPair & {record:StockCountState;counted:number;reason:string};
type CountAttempt=CountDraft & {key:string};
type CountWriteState={kind:'saved'}|{kind:'conflict';record:StockCountState}|{kind:'rejected'|'pending';message:string};
export type CountDialogSave=(action:()=>Promise<boolean>)=>Promise<boolean>;

// One account-scoped attempt can be recovered after navigation or a reload.
const sending=new Map<string,Promise<CountWriteState>>();

function readAttempt(scope:string):CountAttempt|undefined {
  try {
    const value=JSON.parse(sessionStorage.getItem(scope)??'null') as CountAttempt|null;
    if(value && [value.key,value.item,value.location,value.record?.revision,value.reason].every(part=>typeof part==='string')
      && Number.isInteger(value.record?.physical) && Number.isInteger(value.counted)) return value;
  } catch {}
}

function storeAttempt(scope:string,attempt:CountAttempt) {
  try {sessionStorage.setItem(scope,JSON.stringify(attempt));} catch {}
}

function clearAttempt(scope:string,key:string) {
  if(readAttempt(scope)?.key!==key) return;
  try {sessionStorage.removeItem(scope);} catch {}
}

function conflictRecord(error:unknown) {
  if(!(error instanceof ApiError) || error.status!==409 || error.code!=='stock_count_conflict') return;
  const parsed=stockCountConflictResponse.safeParse(error.data);
  if(parsed.success) return parsed.data.current;
}

function isRejected(error:ApiError,retrying:boolean) {
  // A capacity error comes after the server has checked for an existing receipt.
  return error.code==='stock_count_capacity' || (!retrying && [400,403,404,409].includes(error.status));
}

async function writeCount(run:Run,attempt:CountAttempt,scope:string,accountId:string,retrying:boolean):Promise<CountWriteState> {
  const input={expected_revision:attempt.record.revision,counted:attempt.counted,reason:attempt.reason};
  const unknown='Die Bestätigung konnte nicht geprüft werden.';
  try {
    const saved=await run(async()=>{
      const result=await api<unknown>(countPath(attempt),'POST',input,attempt.key,accountId);
      if(!stockCountResult.safeParse(result).success) throw new Error(unknown);
    },'Zählung gespeichert.',{reportInlineError:true});
    if(!saved) return {kind:'pending',message:unknown};
    clearAttempt(scope,attempt.key);
    return {kind:'saved'};
  } catch(error) {
    const message=error instanceof ApiError?error.message:unknown;
    const record=conflictRecord(error);
    if(record) {
      clearAttempt(scope,attempt.key);
      return {kind:'conflict',record};
    }
    if(error instanceof ApiError && isRejected(error,retrying)) {
      clearAttempt(scope,attempt.key);
      return {kind:'rejected',message};
    }
    return {kind:'pending',message};
  }
}

export function useCountWrite(accountId:string,run:Run,save:CountDialogSave,onResult:(result:CountWriteState,original:CountDraft)=>void) {
  const scope=`desk-pending-stock-count:${accountId}`;
  const [attempt,setAttempt]=useState(()=>readAttempt(scope));
  const [busy,setBusy]=useState(false);
  const mounted=useRef(false);
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;};
  },[]);

  function send(draft:CountDraft) {
    void save(async()=>{
      setBusy(true);
      const current=attempt??{...draft,key:crypto.randomUUID()};
      storeAttempt(scope,current);
      setAttempt(current);
      const write=sending.get(scope)??writeCount(run,current,scope,accountId,Boolean(attempt));
      sending.set(scope,write);
      const result=await write;
      if(sending.get(scope)===write) sending.delete(scope);
      if(mounted.current) {
        if(result.kind!=='pending') setAttempt(undefined);
        onResult(result,current);
        setBusy(false);
      }
      return result.kind==='saved';
    });
  }

  return {attempt,busy,send};
}
