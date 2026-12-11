// Bot runs reduced to one hash each, to compare JavaScript engines: `node games/jeomjeom/tests/v2-run-digest.mjs`
// prints the same JSON that `digests()` returns in a browser (tests/v2_smoke.py compares the two).
// Every tick feeds the player, the score and every entity's position into the hash, bit for bit, so two
// engines that print the same hash played the same run.
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
import { fingerprint } from '../src/v2/dmath.js';

const DT = 1 / 60;
export const RUNS = [1, 2, 3, 4, 5, 6].flatMap(seed => [{ seed }, { seed, god: true }, { seed, startWindow: 2 }, { seed, foldcut: true }, { seed, foldcut: true, startWindow: 2 }]);

export function runDigest(tuning, opts, maxSeconds = opts.god ? 120 : 240) {
  const g = new CoreGame(tuning, opts), bot = new LassoBot();
  const f = new Float64Array(1), b = new Uint8Array(f.buffer);
  let h = 0x811c9dc5, ticks = 0;
  const eat = v => { f[0] = v; for (let i = 0; i < 8; i++) h = Math.imul(h ^ b[i], 0x01000193); };
  g.start();
  for (; ticks < maxSeconds * 60 && g.mode !== 'result'; ticks++) {
    g.step(DT, bot.input(g, DT));
    eat(g.player.x); eat(g.player.y); eat(g.score); eat(g.entities.length); eat(g.events.length);
    for (const e of g.entities) { eat(e.x); eat(e.y); }
    g.events.length = 0;
  }
  return { ...opts, ticks, won: g.won, window: g.windowName, score: g.score, hash: (h >>> 0).toString(16).padStart(8, '0') };
}

export function digests(tuning) {
  return { dmath: fingerprint(), runs: RUNS.map(opts => runDigest(tuning, opts)) };
}

if (typeof process !== 'undefined' && process.argv?.[1]?.endsWith('v2-run-digest.mjs')) {
  const { readFileSync } = await import('node:fs');
  const tuning = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
  console.log(JSON.stringify(digests(tuning)));
}
