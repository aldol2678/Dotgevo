// Static Pages deployment: stamp every local module, including transitive imports.
// Run from any directory after editing v2 sources or balance.json.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { posix } from 'node:path';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const entry = 'src/v2/main.js';
const files = new Map();
function visit(file) {
  if (files.has(file)) return;
  const source = read(file);
  files.set(file, source);
  for (const [, specifier] of source.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.\.?\/[^'"]+\.js)['"]/g)) {
    visit(posix.join(posix.dirname(file), specifier));
  }
}
visit(entry);
const hash = createHash('sha256').update(read('balance.json').replaceAll('\r\n', '\n'));
const modules = [...files.keys()].sort();
for (const file of modules) hash.update(file).update(files.get(file).replaceAll('\r\n', '\n'));
const version = hash.digest('hex').slice(0, 16);
const versioned = file => './' + file + '?v=' + version;
const html = read('index.html');
const tag = /<script type="importmap">([\s\S]*?)<\/script>/;
const map = JSON.parse(html.match(tag)[1]);
for (const key of Object.keys(map.imports)) if (key.startsWith('./src/')) delete map.imports[key];
for (const file of modules) map.imports['./' + file] = versioned(file);
const json = JSON.stringify(map, null, 2).replaceAll('\n', '\n    ');
const updated = html.replace(tag, '<script type="importmap">\n    ' + json + '\n  </script>')
  .replace(/src="\.\/src\/v2\/main\.js[^"]*"/, 'src="' + versioned(entry) + '"');
if (process.argv.includes('--check')) {
  if (html !== updated) throw new Error('Refresh the module map with node games/jeomjeom/tools/version-modules.mjs');
} else {
  writeFileSync(new URL('../index.html', import.meta.url), updated);
}
