// The flag-off arm of v21-balance.mjs (same EditPolicy, same loop), run against any checkout: argv[2] = repo root.
import { readFileSync } from 'node:fs';
const root = process.argv[2], foldcut = process.argv[3] === 'edit';
const { CoreGame } = await import(root + '/games/jeomjeom/src/v2/core.js');
const { LassoBot } = await import(root + '/games/jeomjeom/src/v2/bot.js');
const T = JSON.parse(readFileSync(root + '/games/jeomjeom/balance.json', 'utf8')).v2;
class EditPolicy extends LassoBot {
  _pick(g) {
    const active = g.entities.filter(e => !e.dead);
    const exit = active.find(e => e.kind === 'findbox' || e.kind === 'new3d'); if (exit) return exit;
    const ext = active.find(e => e.kind === 'extrude');
    if (ext && g.edit?.comboWall(ext.x, ext.y)) return ext;
    const tool = active.find(e => e.kind === 'fold') || active.find(e => e.kind === 'paste');
    return tool || super._pick(g);
  }
}
function runArm(seed, { startWindow = 0, maxSeconds = 240 } = {}) {
  const g = new CoreGame(T, { seed, foldcut, god: false, startWindow }), bot = new EditPolicy();
  const counts = { clipboard: 0, paste: 0, foldDone: 0, wallBlock: 0, wallErase: 0, foldExtrude: 0, comboHit: 0 };
  g.start(); let steps = 0;
  for (; steps < maxSeconds * 60 && g.mode !== 'result'; steps++) {
    g.step(1 / 60, bot.input(g, 1 / 60));
    for (const e of g.events) if (Object.hasOwn(counts, e.type)) counts[e.type]++;
    g.events.length = 0;
  }
  return { seed, won: g.won, timedOut: g.mode !== 'result', seconds: +g.time.toFixed(2), ticks: steps, window: g.windowName, hits: g.stats.hits, bossHits: g.stats.bossHits, score: g.score, ...counts };
}
const seeds = Array.from({ length: 60 }, (_, i) => i + 1);
console.log(JSON.stringify({ full: seeds.map(s => runArm(s)), viewport: seeds.map(s => runArm(s, { startWindow: 2 })) }));
