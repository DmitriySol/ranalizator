import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
const script = readFileSync(new URL('../packaging/Setup.iss', import.meta.url), 'utf8');
const branches = script.split(/\r?\n/).filter(line => line.startsWith('Source:') && line.includes('.ran-build'));
function versionCode(version) {
  const [major, minor = 0, build = 0] = version.split('.').map(Number);
  return major * 1e9 + minor * 1e6 + build;
}
for (const [version, channel] of [['6.2','legacy'],['6.3','legacy'],['10.0.10240','legacy'],
  ['10.0.17763','modern'],['10.0.19045','modern'],['10.0.22631','modern']]) {
  for (const arch of ['ia32', 'x64']) {
    if (version === '10.0.22631' && arch === 'ia32') continue;
    test(version + ' ' + arch + ' selects ' + channel, () => {
      const match = branches.filter(line => {
        const [,condition,limit] = line.match(/(MinVersion|OnlyBelowVersion): ([\d.]+)/);
        const old = versionCode(version) < versionCode(limit);
        return (condition === 'OnlyBelowVersion' ? old : !old) &&
          (line.includes('Check: not IsWin64;') === (arch === 'ia32'));
      });
      assert.equal(match.length, 1);
      assert.ok(match[0].includes(channel + '-' + arch));
    });
  }
}
