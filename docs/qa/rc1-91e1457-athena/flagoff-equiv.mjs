// Flag off, the candidate must be the same game as main: same state and same events on every tick.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const [A, B] = [process.argv[2], process.argv[3]];
async function load(root) {
  const { CoreGame } = await import(root + '/games/jeomjeom/src/v2/core.js');
  const { LassoBot } = await import(root + '/games/jeomjeom/src/v2/bot.js');
  const T = JSON.parse(readFileSync(root + '/games/jeomjeom/balance.json', 'utf8')).v2;
  return { CoreGame, LassoBot, T };
}
const a = await load(A), b = await load(B);
// tuning: identical apart from the added FOLD_CUT block
const { FOLD_CUT, ...restB } = b.T;
console.log('balance.v2 identical apart from FOLD_CUT:', JSON.stringify(a.T) === JSON.stringify(restB), '| main has FOLD_CUT:', 'FOLD_CUT' in a.T);
const snap = g => JSON.stringify([g.debugState(), g.events, g.player.x, g.player.y, g.entities.map(e => [e.id, e.kind, e.x, e.y, e.dead]), g.hazards.length, g.pillars.length]);
let ticks = 0, runs = 0, firstDiff = null; const digest = createHash('sha256');
for (const opts of [{}, { god: true }, { startWindow: 1 }, { startWindow: 2 }, { startWindow: 2, god: true }]) {
  for (let seed = 1; seed <= 60 && !firstDiff; seed++) {
    const ga = new a.CoreGame(a.T, { seed, ...opts }), gb = new b.CoreGame(b.T, { seed, ...opts, foldcut: false });
    const ba = new a.LassoBot(), bb = new b.LassoBot();
    ga.start(); gb.start(); runs++;
    for (let i = 0; i < 240 * 60 && ga.mode !== 'result'; i++) {
      const ia = ba.input(ga, 1 / 60), ib = bb.input(gb, 1 / 60);
      ga.step(1 / 60, ia); gb.step(1 / 60, ib);
      const sa = snap(ga), sb = snap(gb); ticks++;
      if (sa !== sb) { firstDiff = { opts, seed, tick: i, a: sa.slice(0, 300), b: sb.slice(0, 300) }; break; }
      if (i % 600 === 0) digest.update(sa);
      ga.events.length = 0; gb.events.length = 0;
    }
    if (!firstDiff && gb.edit !== null) firstDiff = { opts, seed, note: 'edit object exists with the flag off' };
  }
}
console.log(JSON.stringify({ runs, ticks, firstDiff, sampleDigest: digest.digest('hex').slice(0, 16), node: process.version }));
