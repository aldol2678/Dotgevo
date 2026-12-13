import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

test('v2 entry, transitive module map and balance content have a current release key', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../tools/version-modules.mjs', import.meta.url)), '--check']);
});
