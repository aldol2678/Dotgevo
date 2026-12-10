// Reproduce docs/qa/v2.1-rc1-balance.json with the candidate's own runArm at the checked-out commit.
import { readFileSync } from 'node:fs';
const root = process.argv[2];
const { compare } = await import(root + '/games/jeomjeom/tests/v21-balance.mjs');
const T = JSON.parse(readFileSync(root + '/games/jeomjeom/balance.json', 'utf8')).v2;
const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
const full = compare(T, seeds), viewport = compare(T, seeds, { startWindow: 2 });
const again = compare(T, seeds.slice(0, 10));
const committed = JSON.parse(readFileSync(root + '/docs/qa/v2.1-rc1-balance.json', 'utf8'));
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const wins = (rows, arm) => rows.filter(r => r[arm].won).length;
const diff = (mine, theirs, arm) => mine.filter((r, i) => !eq(r[arm], theirs[i][arm])).map(r => r.seed);
console.log(JSON.stringify({
  deterministic_repeat_first10: eq(again, full.slice(0, 10)),
  full: { base: wins(full, 'base'), edit: wins(full, 'edit'), committed_base: wins(committed.full, 'base'), committed_edit: wins(committed.full, 'edit'),
    base_rows_differ: diff(full, committed.full, 'base'), edit_rows_differ: diff(full, committed.full, 'edit') },
  viewport: { base: wins(viewport, 'base'), edit: wins(viewport, 'edit'), committed_base: wins(committed.viewport, 'base'), committed_edit: wins(committed.viewport, 'edit'),
    base_rows_differ: diff(viewport, committed.viewport, 'base'), edit_rows_differ: diff(viewport, committed.viewport, 'edit') },
  combo_runs: { full: full.filter(r => r.edit.comboHit > 0).length, viewport: viewport.filter(r => r.edit.comboHit > 0).length },
}));
