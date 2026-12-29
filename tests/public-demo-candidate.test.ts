import { expect,test } from 'bun:test';
import { mkdir,mkdtemp,readFile,rm,writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const docker = `#!/bin/bash
set -eu
printf '%s\n' "$*" >> "$DOCKER_PROBE_LOG"
last="${'$'}{@: -1}"
case "$1 $2" in
  'ps -aq')
    if [[ "$DOCKER_PROBE_CASE" == existing-container || -f "$DOCKER_PROBE_STATE" ]]; then echo demo-probe-container; fi
    ;;
  'network ls')
    if [[ "$DOCKER_PROBE_CASE" == existing-network ]]; then echo demo-probe-network; fi
    ;;
  'volume ls')
    if [[ "$DOCKER_PROBE_CASE" == existing-volume ]]; then echo demo-probe-volume; fi
    ;;
  'image inspect') echo sha256:checked-runtime ;;
  'network inspect') echo true ;;
  'inspect --format')
    case "$3" in
      *Config.Labels*)
        if [[ "$DOCKER_PROBE_CASE" == foreign-after-start ]]; then
          echo /other/compose.yaml
        else
          echo "$PWD/demo/public/compose.yaml"
        fi
        ;;
      *NetworkSettings.Ports*)
        if [[ "$DOCKER_PROBE_CASE" == port-error && "$last" == db ]]; then exit 42; fi
        if [[ "$last" == gateway ]]; then echo '8080/tcp 127.0.0.1 4321'; fi
        ;;
      *NetworkSettings.Networks*)
        if [[ "$last" == gateway ]]; then echo "${'$'}{DESK_DEMO_PROBE_PROJECT}_ingress"; fi
        echo "${'$'}{DESK_DEMO_PROBE_PROJECT}_private"
        echo
        ;;
      *Mounts*)
        echo "bind $PWD/demo/public/$last.ts /demo/$last.ts false"
        echo "bind $PWD/demo/public/settings.ts /demo/settings.ts false"
        echo
        ;;
      *)
        if [[ "$DOCKER_PROBE_CASE" == image-mismatch ]]; then echo sha256:wrong-runtime
        else echo sha256:checked-runtime
        fi
        ;;
    esac
    ;;

  *)
    [[ "$1" == compose ]] || exit 99
    case " $* " in
      *' up '*)
        touch "$DOCKER_PROBE_STATE"
        if [[ "$DOCKER_PROBE_CASE" == partial-start || "$DOCKER_PROBE_CASE" == foreign-after-start ]]; then exit 17; fi
        ;;
      *' ps '*) echo "$last" ;;
      *' down '*) rm -- "$DOCKER_PROBE_STATE" ;;
      *) exit 99 ;;
    esac
    ;;
esac
`;
async function probe(scenario:string) {
  const directory=await mkdtemp(join(tmpdir(),'desk-demo-candidate-test-'));
  const bin=join(directory,'bin');
  const log=join(directory,'docker.log');
  const state=join(directory,'docker.state');
  try {
    await mkdir(bin);
    await writeFile(join(bin,'docker'),docker,{mode:0o700});
    await writeFile(join(bin,'bun'),'#!/bin/sh\nexit 0\n',{mode:0o700});
    const result=Bun.spawnSync(['bash','scripts/check-public-demo.sh','desk:checked','sha256:checked-runtime'],{
      env:{...process.env,PATH:bin+':'+process.env.PATH,TMPDIR:directory,DESK_DEMO_RUNNER:'github-hosted',
        DOCKER_PROBE_CASE:scenario,DOCKER_PROBE_LOG:log,DOCKER_PROBE_STATE:state},
    });
    return { exit:result.exitCode, log:await readFile(log,'utf8'), stillRunning:await Bun.file(state).exists() };
  } finally {
    await rm(directory,{force:true,recursive:true});
  }
}

test.skipIf(process.platform!=='linux')('Die Demo-Probe startet bei vorhandenen Projektressourcen keinen Compose-Befehl',async()=>{
  for (const scenario of ['existing-container','existing-network','existing-volume']) {
    const result=await probe(scenario);
    expect(result.exit).toBe(1);
    expect(result.log).toMatch(/label=com\.docker\.compose\.project=desk-public-demo-check-[a-f0-9]{32}/);
    expect(result.log).not.toContain('compose --env-file');
  }
});

test.skipIf(process.platform!=='linux')('Die Demo-Probe räumt nach einem Teilstart nur Container der eigenen Compose-Datei auf',async()=>{
  const own=await probe('partial-start');
  expect(own.exit).toBe(17);
  expect(own.log).toContain(' down');
  expect(own.stillRunning).toBe(false);

  const other=await probe('foreign-after-start');
  expect(other.exit).toBe(1);
  expect(other.log).not.toContain(' down');
  expect(other.stillRunning).toBe(true);
});


test.skipIf(process.platform!=='linux')('Die Demo-Probe prüft und räumt nach erfolgreichem Compose-Start auf',async()=>{
  for (const [scenario,exit] of [['success',0],['image-mismatch',1],['port-error',42]] as const) {
    const result=await probe(scenario);
    expect(result.exit).toBe(exit);
    expect(result.log).toContain(' up ');
    expect(result.log).toContain(' down');
    expect(result.stillRunning).toBe(false);
  }
});