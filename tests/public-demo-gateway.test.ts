import { expect, test } from 'bun:test';
import { demoGateway, permittedDemoRoute } from '../demo/public/gateway';
import { demoOrigin, guestEmail, upstreamDesk } from '../demo/public/settings';

const origin = 'http://localhost:4321';
const project = '11111111-1111-4111-8111-111111111111';

test('Demo akzeptiert nur eine feste lokale HTTP- oder eigene HTTPS-Origin', () => {
  expect(demoOrigin(origin)).toBe(origin);
  expect(demoOrigin('https://probe.example.test')).toBe('https://probe.example.test');
  for (const invalid of [undefined, 'http://public.example.test', origin + '/', origin + '?q=1', 'https://x:pass@example.test']) {
    expect(() => demoOrigin(invalid)).toThrow();
  }
});

test('Vorschau bietet lesende Kernpfade und Pilot zusätzlich ausgewählte Aktionen', () => {
  for (const path of ['/', '/assets/index-A0F2.js', '/api/v1/tasks/kanban', '/api/v1/projects/' + project + '/activity']) {
    expect(permittedDemoRoute('GET', path, 'preview')).toBe(true);
  }
  expect(permittedDemoRoute('POST', '/api/v1/login', 'preview')).toBe(true);
  for (const [method, path] of [['POST', '/api/v1/contacts'], ['PATCH', '/api/v1/projects/' + project + '/stage']]) {
    expect(permittedDemoRoute(method, path, 'preview')).toBe(false);
    expect(permittedDemoRoute(method, path, 'pilot')).toBe(true);
  }
});

test('Verwaltung, Anhänge und externe Integrationen bleiben in beiden Modi gesperrt', () => {
  for (const mode of ['preview', 'pilot'] as const) {
    for (const [method, path] of [
      ['POST', '/api/v1/users'], ['PATCH', '/api/v1/me/password'],
      ['POST', '/api/v1/tokens'], ['POST', '/api/auth/passkey/generate-register-options'],
      ['POST', '/api/v1/projects/' + project + '/zammad/messages'],
      ['GET', '/api/v1/projects/' + project + '/zammad/attachment'],
      ['POST', '/api/v1/projects/' + project + '/haben-offer-draft'],
      ['GET', '//other.example.test/'], ['GET', '/assets/a%2fb.js'],
    ]) expect(permittedDemoRoute(method, path, mode)).toBe(false);
  }
});

test('Demo vermittelt nur Gastanmeldung und übermittelt keine fremden Proxy-Header', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  const gateway = demoGateway(origin, 'preview', 'synthetisch-demo', async (url, init) => {
    calls.push({url: url.href, init});
    return new Response('{"ok":true}', {headers: {'Set-Cookie':'demo=test; HttpOnly'}});
  });
  const createLogin = (email: string, from = origin, password = 'synthetisch-demo') => new Request(origin + '/api/v1/login', {
    method: 'POST',
    headers: {
      Origin: from, 'Content-Type': 'application/json', Authorization: 'Bearer foreign', 'X-Forwarded-Host': 'foreign.example.test',
    },
    body: JSON.stringify({email, password}),
  });

  expect((await gateway(createLogin('verwaltung@example.test'))).status).toBe(403);
  expect((await gateway(createLogin(guestEmail, 'https://foreign.example.test'))).status).toBe(403);
  expect((await gateway(createLogin(guestEmail, origin, 'falsches-passwort'))).status).toBe(403);
  expect(calls).toHaveLength(0);

  const response = await gateway(createLogin(guestEmail));
  expect(response.status).toBe(200);
  expect(response.headers.getSetCookie()).toEqual(['demo=test; HttpOnly']);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(calls[0]?.url).toBe(upstreamDesk + '/api/v1/login');
  const forwarded = new Headers(calls[0]?.init.headers);
  expect(forwarded.get('Origin')).toBe(origin);
  expect(forwarded.has('Authorization')).toBe(false);
  expect(forwarded.has('X-Forwarded-Host')).toBe(false);
  expect(calls[0]?.init.redirect).toBe('error');
});

test('Ein Link im Suchparameter wirkt nicht auf das Ziel des Gateways', async () => {
  const gateway = demoGateway(origin, 'preview', 'synthetisch-demo', async (url, init) => {
    expect(url.origin).toBe(upstreamDesk);
    expect(url.pathname).toBe('/api/v1/projects');
    expect(url.searchParams.get('q')).toBe('https://foreign.example.test');
    expect(new Headers(init.headers).get('Cookie')).toBe('demo=synthetisch');
    return Response.json([], {headers: {'Set-Cookie':'ignore=unexpected'}});
  });
  const response = await gateway(new Request(origin + '/api/v1/projects?q=https://foreign.example.test', {
    headers: {Cookie:'demo=synthetisch'},
  }));
  expect(response.ok).toBe(true);
  expect(response.headers.getSetCookie()).toEqual([]);
});
