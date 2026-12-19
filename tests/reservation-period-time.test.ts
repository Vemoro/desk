import { expect,test } from 'bun:test';

test('Pariser Zeitumstellung 1911 behält Sekunden in historischen Zeitzonenwechseln',()=>{
  const moduleUrl=new URL('../src/ui/reservation-period-time.ts',import.meta.url).href;
  const result=Bun.spawnSync([process.execPath,'-e',`
    import { localMinute,localTimeProblem,parseLocalMinute } from ${JSON.stringify(moduleUrl)};
    const time='1911-03-10T23:52';
    console.log(JSON.stringify({
      first:parseLocalMinute(time).toISOString(),
      second:localMinute(new Date('1911-03-10T23:52:00.000Z')),
      problem:localTimeProblem(time),
      before:localTimeProblem('1911-03-10T23:45') ?? null,
      after:localTimeProblem('1911-03-11T00:02') ?? null,
    }));
  `],{env:{...process.env,TZ:'Europe/Paris'}});

  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.toString())).toEqual({
    first:'1911-03-10T23:42:39.000Z',
    second:'1911-03-10T23:52',
    problem:'Diese Ortszeit kommt am Tag der Zeitumstellung zweimal vor. Wähle eine eindeutige Uhrzeit.',
    before:null,after:null,
  });
});
