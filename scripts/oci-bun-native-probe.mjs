import { strict as assert } from 'node:assert';

assert.equal(Bun.revision, 'a7733435cf40429e3b35c36072769df2052b80f1');
assert.equal(process.versions.webkit, 'd6375c72affe0f70222cdcb45012b10f0bf3a9d5');
assert.equal(process.platform, 'linux');
assert.equal(process.arch, 'x64');

let reflectError;
try {
  Reflect.getOwnPropertyDescriptor(null, 'x');
} catch (error) {
  reflectError = { name: error.name, text: error.message };
}
assert.equal(reflectError?.name, 'TypeError');
const marker = '[desk-relink-probe]';
const expectsReplacement = process.argv.includes('--replacement');
const baselineError = 'Reflect.getOwnPropertyDescriptor requires the first argument be an object';
assert.equal(reflectError.text, expectsReplacement ? `${baselineError} ${marker}` : baselineError);
assert.equal(Reflect.getOwnPropertyDescriptor({ x: 7 }, 'x').value, 7);
const formatter = new Intl.DateTimeFormat('de-DE', {
  timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric',
});
const calendar = formatter.format(new Date('2030-01-02T03:04:05Z'));
assert.equal(calendar, '02.01.2030');
assert.equal(formatter.resolvedOptions().locale, 'de-DE');
console.log(JSON.stringify({
  bunRevision: Bun.revision,
  webkitRevision: process.versions.webkit,
  platform: process.platform,
  architecture: process.arch,
  reflectError,
  calendar,
}));
