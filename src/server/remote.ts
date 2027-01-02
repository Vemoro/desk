import { DeskError } from './errors';

export class RemoteError extends DeskError {
  constructor(message: string, public upstream?: number) { super(502, message); }
}

export function integrationOrigin(base:string,service:'HABEN'|'ZAMMAD') {
  const url = URL.parse(base);
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw new DeskError(503, `${service}_URL muss eine HTTPS-Basisadresse sein.`);
  }
  return url.origin;
}

export type RejectionHandler = (response:Response)=>Promise<void>;

export function integration(service: 'HABEN' | 'ZAMMAD') {
  const base = process.env[`${service}_URL`];
  const token = process.env[`${service}_TOKEN`];
  if (!base || !token) throw new DeskError(503, `${service} ist nicht eingerichtet.`);
  return remoteClient(service, base, token);
}

export function habenCostIntegration() {
  const { HABEN_URL: base, HABEN_COSTS_TOKEN: token } = process.env;
  if (!base?.trim() || !token?.trim()) throw new DeskError(503, 'Haben-Ist-Kosten sind nicht eingerichtet. Prüfe HABEN_URL und HABEN_COSTS_TOKEN.');
  return remoteClient('HABEN', base, token);
}

function remoteClient(service: 'HABEN' | 'ZAMMAD', base: string, token: string) {
  const origin=integrationOrigin(base,service);
  const authorization = service === 'HABEN' ? `Bearer ${token}` : `Token token=${token}`;
  async function requestResponse(path:string,method:string,accept:string,body?:unknown,signal=AbortSignal.timeout(12_000),inspectRejection?:RejectionHandler) {
    let result:Response;
    try {
      result=await fetch(new URL(`/api/v1${path}`,origin),{
        method,redirect:'error',signal,
        headers:{Authorization:authorization,'Content-Type':'application/json',Accept:accept},
        body:body===undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new RemoteError(`${service} ist nicht erreichbar oder die Antwort ist unklar.`);
    }
    if(!result.ok) {
      try { await inspectRejection?.(result); }
      finally { if(!result.bodyUsed) await result.body?.cancel(); }
      throw new RemoteError(`${service} antwortet mit HTTP ${result.status}.`,result.status);
    }
    return result;
  }
  async function requestJson(path:string,method='GET',body?:unknown,inspectRejection?:RejectionHandler,signal?:AbortSignal) {
    const result=await requestResponse(path,method,'application/json',body,signal,inspectRejection);
    try {
      return { data:await result.json() as unknown, status:result.status, location:result.headers.get('Location') };
    } catch {
      throw new RemoteError(`${service} hat keine gültige JSON-Antwort geliefert.`);
    }
  }
  return {
    origin,
    async download(path:string,signal:AbortSignal) {
      const headers=new AbortController();
      const timeout=setTimeout(()=>headers.abort(),12_000);
      try {
        return await requestResponse(path,'GET','*/*',undefined,AbortSignal.any([signal,headers.signal]));
      } finally {
        // Only the headers share the JSON deadline. The client can still cancel the transfer.
        clearTimeout(timeout);
      }
    },
    requestJson,
    async request(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<unknown> {
      return (await requestJson(path,method,body,undefined,signal)).data;
    },
  };
}

export function integrationStatus() {
  return {
    haben: Boolean(process.env.HABEN_URL && process.env.HABEN_TOKEN),
    habenCosts: Boolean(process.env.HABEN_URL?.trim() && process.env.HABEN_COSTS_TOKEN?.trim()
      && ['kost1', 'kost2'].includes(process.env.HABEN_COSTS_DIMENSION ?? '')),
    zammad: Boolean(process.env.ZAMMAD_URL && process.env.ZAMMAD_TOKEN),
  };
}
