import { DeskError } from './errors';

export class RemoteError extends DeskError {
  constructor(message: string, public upstream?: number) { super(502, message); }
}

type Service = 'HABEN' | 'ZAMMAD';

export function integrationOrigin(service: Service, base: string) {
  const url = URL.parse(base);
  if (!url || url.username || url.password || url.pathname !== '/' || url.search || url.hash ||
      (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw new DeskError(503, `${service}_URL muss eine HTTPS-Basisadresse sein.`);
  }
  return url.origin;
}

export function integration(service: Service) {
  const base = process.env[`${service}_URL`];
  const token = process.env[`${service}_TOKEN`];
  if (!base || !token) throw new DeskError(503, `${service} ist nicht eingerichtet.`);
  const origin=integrationOrigin(service,base);
  const authorization = service === 'HABEN' ? `Bearer ${token}` : `Token token=${token}`;
  async function requestResponse(path:string,method:string,accept:string,body?:unknown,signal=AbortSignal.timeout(12_000)) {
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
      await result.body?.cancel();
      throw new RemoteError(`${service} antwortet mit HTTP ${result.status}.`,result.status);
    }
    return result;
  }
  async function requestJson(path:string,method='GET',body?:unknown) {
    const result=await requestResponse(path,method,'application/json',body);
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
    async request(path: string, method = 'GET', body?: unknown): Promise<unknown> {
      return (await requestJson(path,method,body)).data;
    },
  };
}

export function integrationStatus() {
  return {
    haben: Boolean(process.env.HABEN_URL && process.env.HABEN_TOKEN),
    zammad: Boolean(process.env.ZAMMAD_URL && process.env.ZAMMAD_TOKEN),
  };
}
