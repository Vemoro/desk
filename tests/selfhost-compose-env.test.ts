import { expect,test } from 'bun:test';

function checkComposeEnvironment(exported:Record<string,string>,command='bash scripts/check-selfhost-env.sh') {
  return Bun.spawnSync(['bash','-c',command],{env:{PATH:process.env.PATH,...exported}});
}

test('Der Compose-Vorabcheck nennt alle interpolierten Exporte ohne ihre Werte',async()=>{
  const manifests=await Promise.all([
    'compose.selfhost.yaml',
    'compose.selfhost.image.yaml',
    'compose.selfhost.proxy.yaml',
  ].map(path=>Bun.file(path).text()));
  const names=[...new Set(manifests.flatMap(text=>[...text.matchAll(/\$\{([A-Z_][A-Z_0-9]*)/g)].map(match=>match[1])))];
  expect(names).toContain('ZAMMAD_URL');
  const exported=Object.fromEntries(names.map(name=>[name,`musterwert-fuer-${name}`]));
  exported.ZAMMAD_URL='';
  const result=checkComposeEnvironment(exported);
  expect(result.exitCode).toBe(1);
  expect(result.stdout.toString()).toBe('');
  const message=result.stderr.toString().trim();
  expect(Array.from(message.matchAll(/\b[A-Z_][A-Z_0-9]*\b/g),([name])=>name).sort()).toEqual(names.sort());
  expect(message).not.toContain('musterwert');
});

test('Der Compose-Vorabcheck lässt eine saubere Shell und unabhängige Variablen durch',()=>{
  const result=checkComposeEnvironment({
    COMPOSE_PROJECT_NAME:'muster',
    DOCKER_CONTEXT:'muster',
    DESK_ADMIN_PASSWORD:'muster-admin',
    ZAMMAD_UNBENUTZT:'muster',
  },'ZAMMAD_URL=https://nicht-exportiert.example.test; bash scripts/check-selfhost-env.sh');
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe('');
  expect(result.stderr.toString()).toBe('');
});
