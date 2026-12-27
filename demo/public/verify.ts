import { demoOrigin, guestEmail } from './settings';

const origin = demoOrigin(process.env.DESK_DEMO_ORIGIN);
const password = process.env.DESK_DEMO_GUEST_PASSWORD;
if (!password) throw new Error('Gastpasswort für die Prüfung setzen.');

function expect(condition: boolean, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

let cookie = '';
async function get(path: string) {
  return request(path, 'GET');
}

async function request(path: string, method: 'GET' | 'POST' | 'PATCH', value?: object) {
  return fetch(origin + path, {
    method,
    headers: {'Content-Type':'application/json', Origin:origin, Cookie:cookie},
    body: value && JSON.stringify(value),
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
  });
}

expect((await get('/')).ok, 'Die Demo-Einstiegsseite ist nicht erreichbar.');
expect((await get('/api/v1/ready')).ok, 'Desk ist nicht bereit.');
expect((await get('/api/v1/projects')).status === 401, 'Projekte dürfen ohne Anmeldung nicht abrufbar sein.');
const login = await request('/api/v1/login', 'POST', {email:guestEmail, password});
expect(login.ok, 'Gastanmeldung fehlgeschlagen.');
cookie = login.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
expect(Boolean(cookie), 'Gastanmeldung lieferte kein Sitzungscookie.');

try {
  const account = await (await get('/api/v1/me')).json() as { email?: string; role?: string };
  expect(account.role === 'member' && account.email === guestEmail, 'Unerwartetes Konto oder unerwartete Rolle.');
  const integrations = await (await get('/api/v1/integrations')).json() as { haben?: boolean; zammad?: boolean };
  expect(integrations.haben === false && integrations.zammad === false, 'Fremdintegration in der Demo aktiv.');
  const projects = await (await get('/api/v1/projects')).json() as { id:string; stage:string; invoice_ref:string }[];
  const closed = projects.find(project => project.stage === 'complete' && project.invoice_ref === 'DEMO-RE-101');
  expect(closed !== undefined && projects.some(project => project.stage === 'inquiry'), 'Abgeschlossener Beispielauftrag oder offene Anfrage fehlt.');
  const cost = await (await get('/api/v1/projects/' + closed.id + '/controlling')).json() as { planned_buy?:number; actual?:number };
  expect(cost.planned_buy === 8000 && cost.actual === 6290, 'Plan- oder Ist-Kosten des Beispielauftrags stimmen nicht.');
  const movements = await (await get('/api/v1/movements')).json() as { action:string }[];
  expect(['receive','issue','return','consume'].every(action=>movements.some(movement=>movement.action===action)), 'Lagerablauf unvollständig.');

  for (const [path,method] of [
    ['/api/v1/me/password','PATCH'],
    ['/api/v1/tokens','POST'],
    ['/api/v1/users','POST'],
    ['/api/auth/passkey/generate-register-options','POST'],
    ['/api/v1/projects/' + closed.id + '/zammad/messages','POST'],
    ['/api/v1/projects/' + closed.id + '/zammad/attachment','GET'],
    ['/api/v1/projects/' + closed.id + '/haben-offer-draft','POST'],
  ] as const) {
    expect((await request(path, method, method === 'GET' ? undefined : {})).status === 403, 'In der Demo gesperrte Funktion erreichbar: ' + path);
  }

  const write = await request('/api/v1/contacts', 'POST', { name:'Synthetische Reset-Probe', email:'reset@example.test' });
  const pilot = process.argv.includes('--pilot');
  expect(write.status === (pilot ? 201 : 403), 'Schreibzugriff stimmt nicht mit dem erwarteten Demo-Modus überein.');
  console.log('Demo-Einstieg, Gastrolle, Beispielauftrag, Lager, Controlling und Zugangssperren geprüft.');
} finally {
  await request('/api/v1/logout', 'POST');
}
