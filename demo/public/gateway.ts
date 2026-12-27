import { demoOrigin, guestEmail, upstreamDesk } from './settings';

type Mode = 'preview' | 'pilot';
const maxBodyBytes = 64 * 1024;
const requestHeaders = ['accept', 'content-type', 'origin', 'cookie', 'idempotency-key', 'desk-expected-account'] as const;
const publicFiles = /^\/(?:desk-app-(?:180|192|512|maskable-512)\.png|desk-bildmarke\.svg|desk\.webmanifest|(?:desk-notice|third-party-notices)\.txt|assets\/[a-z\d_.-]+\.(?:js|css|woff2|svg|png))$/i;
const detail = '[a-f\\d-]{36}';
const readApi = new RegExp(
  '^/api/v1/(?:ready|me|integrations|contacts|projects|tasks/kanban|users|lines|reservations|locations|items|movements|costs|stock|' +
  'planning/reservations|projects/' + detail + '/(?:activity|timeline|history|controlling|offer-positions)|' +
  'reservations/' + detail + '/period)$', 'i',
);
const createApi = new RegExp(
  '^/api/v1/(?:contacts|projects|tasks|lines|items|locations|movements|reservations|projects/' + detail +
  '/(?:costs|reservations/(?:preview|confirm)))$', 'i',
);
const updateApi = new RegExp(
  '^/api/v1/(?:contacts/' + detail + '|projects/' + detail + '(?:/stage|/kanban/' + detail + ')?|tasks/' + detail +
  '|lines/' + detail + '|reservations/' + detail + '(?:/period)?)$', 'i',
);

export function permittedDemoRoute(method: string, path: string, mode: Mode) {
  if (method === 'GET') return path === '/' || publicFiles.test(path) || readApi.test(path);
  if (method === 'POST' && ['/api/v1/login', '/api/v1/logout'].includes(path)) return true;
  return mode === 'pilot' && (
    method === 'POST' && createApi.test(path) || method === 'PATCH' && updateApi.test(path)
  );
}

function demoError(status: number, error: string) {
  return Response.json({ error }, { status, headers: { 'Cache-Control': 'no-store' } });
}

async function loginBody(request: Request, guestPassword: string) {
  const logged = await request.json().catch(() => null);
  if (!logged || typeof logged.email !== 'string' || typeof logged.password !== 'string' ||
    logged.email.trim().toLowerCase() !== guestEmail || logged.password !== guestPassword) return null;
  return JSON.stringify({ email: guestEmail, password: logged.password });
}

function relayResponse(upstream: Response, loginOrLogout: boolean) {
  const resultHeaders = new Headers(upstream.headers);
  for (const key of ['content-length', 'content-encoding', 'connection', 'transfer-encoding', 'set-cookie']) {
    resultHeaders.delete(key);
  }
  if (loginOrLogout) {
    for (const cookie of upstream.headers.getSetCookie()) resultHeaders.append('Set-Cookie', cookie);
  }
  resultHeaders.set('Cache-Control', 'no-store');
  resultHeaders.set('Referrer-Policy', 'no-referrer');
  resultHeaders.set('X-Content-Type-Options', 'nosniff');
  resultHeaders.set('Content-Security-Policy', "frame-ancestors 'none'; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  return new Response(upstream.body, { status: upstream.status, headers: resultHeaders });
}

export function demoGateway(origin: string, mode: Mode, guestPassword: string, send: (url: URL, init: RequestInit) => Promise<Response> = fetch) {
  let windowStart = 0;
  let total = 0;
  let writes = 0;

  return async (request: Request) => {
    const { method } = request;
    const url = new URL(request.url);
    const path = url.pathname;
    if (!permittedDemoRoute(method, path, mode)) return demoError(403, 'Diese Funktion ist in der Demo gesperrt.');
    if (method !== 'GET' && request.headers.get('origin') !== origin) {
      return demoError(403, 'Die Herkunft der Anfrage stimmt nicht.');
    }

    const now = Date.now();
    if (now - windowStart >= 1000) {
      windowStart = now;
      total = 0;
      writes = 0;
    }
    const limitedWrite = method !== 'GET' && ++writes > 12;
    if (++total > 80 || limitedWrite) return demoError(429, 'Die Demo ist ausgelastet. Bitte kurz warten.');

    const login = path === '/api/v1/login';
    const headers = new Headers();
    for (const key of requestHeaders) {
      const value = request.headers.get(key);
      if (value) headers.set(key, value);
    }
    try {
      const body = login ? await loginBody(request, guestPassword) : method === 'GET' ? undefined : await request.text();
      if (login && body === null) return demoError(403, 'Verwende das Demo-Gastkonto für die Anmeldung.');
      if (login) headers.set('Content-Type', 'application/json');
      const target = new URL(upstreamDesk);
      target.pathname = path;
      target.search = url.search;
      const upstream = await send(target, { method, headers, body, redirect: 'error', signal: AbortSignal.timeout(10_000) });
      return relayResponse(upstream, login || path === '/api/v1/logout');
    } catch {
      return demoError(503, 'Die Demo ist vorübergehend nicht verfügbar.');
    }
  };
}

if (import.meta.main) {
  const mode = process.env.DESK_DEMO_MODE ?? 'preview';
  if (mode !== 'preview' && mode !== 'pilot') throw new Error('Unbekannter Demo-Modus.');
  const guestPassword = process.env.DESK_DEMO_GUEST_PASSWORD;
  if (!guestPassword || guestPassword.length < 12 || guestPassword.length > 200) throw new Error('Gastpasswort im Gateway fehlt oder ist ungültig.');
  Bun.serve({
    development: false,
    hostname: '0.0.0.0',
    port: 8080,
    maxRequestBodySize: maxBodyBytes,
    idleTimeout: 15,
    fetch: demoGateway(demoOrigin(process.env.DESK_DEMO_ORIGIN), mode, guestPassword),
  });
}
