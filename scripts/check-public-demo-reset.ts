import { demoOrigin, guestEmail } from '../demo/public/settings';

const config = process.argv[2];
const origin = demoOrigin(process.env.DESK_DEMO_ORIGIN);
const password = process.env.DESK_DEMO_GUEST_PASSWORD;
const project = process.env.DESK_DEMO_PROBE_PROJECT;
if (!config || !password || !project || !/^desk-public-demo-check-[a-f0-9]{32}$/.test(project)
  || process.env.DESK_DEMO_RUNNER !== 'github-hosted' || new URL(origin).hostname !== 'localhost') {
  throw new Error('Die Reset-Prüfung braucht den lokalen Demo-Stack und dessen temporäre Konfiguration.');
}

const compose = [
  'docker', 'compose', '--env-file', config, '--project-name', project, '-f', 'demo/public/compose.yaml',
];

async function run(command:string[]) {
  const operation = Bun.spawn(command, { stdout:'pipe', stderr:'inherit' });
  const result = await new Response(operation.stdout).text();
  if (await operation.exited !== 0) throw new Error('Ein Schritt der Demo-Reset-Probe ist fehlgeschlagen.');
  return result.trim();
}

const read = (path:string, cookie?:string) => fetch(origin + path, {
  headers:cookie ? { Cookie:cookie } : undefined,
  signal:AbortSignal.timeout(2500),
  redirect:'error',
});

async function waitForLostReadiness() {
  const deadline = Date.now()+30_000;
  do {
    const response = await read('/api/v1/ready').catch(()=>undefined);
    if (response?.status===503) {
      const body = await response.json().catch(()=>null);
      if (body && typeof body==='object' && 'ready' in body && body.ready===false) return;
    }
    await Bun.sleep(500);
  } while (Date.now()<deadline);
  throw new Error('Desk meldete nach Datenbankneustart nicht den erwarteten Bereitschaftsverlust.');
}

const login = await fetch(origin + '/api/v1/login', {
  method:'POST',
  headers:{ 'Content-Type':'application/json', Origin:origin },
  body:JSON.stringify({ email:guestEmail, password }),
  signal:AbortSignal.timeout(2500),
  redirect:'error',
});
const cookie = login.headers.getSetCookie().map(value=>value.split(';')[0]).join('; ');
if (!login.ok || !cookie || (await read('/api/v1/me',cookie)).status!==200) {
  throw new Error('Für die Reset-Prüfung fehlt eine gültige Demo-Gastsitzung.');
}

const gateway = await run([...compose,'ps','-q','gateway']);
await run([...compose,'restart','--no-deps','db']);
await waitForLostReadiness();
if (!gateway || gateway!==await run([...compose,'ps','-q','gateway'])) {
  throw new Error('Der Datenbankneustart hat das Gateway ersetzt.');
}
console.log('Das unveränderte Demo-Gateway meldet nach reinem Datenbankneustart fehlende Desk-Bereitschaft.');
await run(['bash','demo/public/reset.sh',config]);

if ((await read('/api/v1/ready')).status!==200 || (await read('/api/v1/me',cookie)).status!==401) {
  throw new Error('Desk ist nach Reset nicht bereit oder akzeptiert noch die frühere Demo-Sitzung.');
}
console.log('Der Demo-Reset stellt die Bereitschaft her und beendet die bisherige Gastsitzung.');
