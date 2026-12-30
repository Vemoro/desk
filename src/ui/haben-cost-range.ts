import { useState } from 'react';
import type { HabenCostPreview, HabenCostPreviewInput } from '../server/haben-cost-preview-contract';
import { api } from './client';
import { noWrite, type Run } from './widgets';

const endpoint='integrations/haben/costs';

export function useHabenCostRange(run:Run) {
  const [preview,setPreview]=useState<HabenCostPreview>();
  const [error,setError]=useState('');
  const [pending,setPending]=useState<'preview'|'confirm'>();

  function reset() {
    setPreview(undefined);
    setError('');
  }

  async function inspect(range:HabenCostPreviewInput) {
    reset();
    if(range.from>range.to) {
      setError('Das Enddatum muss am oder nach dem Startdatum liegen.');
      return false;
    }
    setPending('preview');
    try {
      await run(async isCurrent=>{
        const result=await api<HabenCostPreview>(endpoint+'/preview','POST',range);
        if(isCurrent()) setPreview(result);
        return noWrite;
      },undefined,{kind:'read',reportInlineError:true});
    } catch(problem) {
      setError(problem instanceof Error ? problem.message : 'Die Vorschau konnte nicht geladen werden.');
    } finally {
      setPending(undefined);
    }
    return false;
  }

  async function confirm(range:HabenCostPreviewInput,revision:string) {
    setPending('confirm');
    try {
      return await run(()=>api(endpoint+'/confirm','POST',{...range,revision}),'Haben-Ist-Kosten übernommen.',
        {reportInlineError:true});
    } catch(problem) {
      setPreview(undefined);
      const message=problem instanceof Error ? problem.message : 'Die Übernahme konnte nicht bestätigt werden.';
      setError(message+' Lade die Vorschau erneut, um den aktuellen Stand zu prüfen.');
      return false;
    } finally {
      setPending(undefined);
    }
  }

  return {preview,error,pending,reset,inspect,confirm};
}
