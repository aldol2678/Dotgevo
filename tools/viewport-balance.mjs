// Seed-matched VIEWPORT starts, full vitals, no cards, allies, god mode or state edits.
// A policy can choose its target but uses the same steering, threat avoidance and dash.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') :
  new URL('../games/jeomjeom/', import.meta.url);
const { CoreGame } = await import(new URL('src/v2/core.js', root));
const { LassoBot } = await import(new URL('src/v2/bot.js', root));
const T = JSON.parse(readFileSync(new URL('balance.json', root))).v2;
class Strategy extends LassoBot {
  _pick(g) {
    const target = kind => g.entities.find(e => !e.dead && e.kind === kind);
    const ex = target('extrude'), lock = target('gizmo');
    if (this.useLock && lock && g.boss?.hp <= 3 && !g.boss.exposed && !g.boss.locked) return lock;
    if (ex) return ex;
    // Hunt cubes during the cooldown. Either policy may incidentally loop a tool.
    return super._pick({entities:g.entities.filter(e => e.kind !== 'gizmo'), player:g.player});
  }
}

function trial(useLock, interval) {
  let wins = 0, seconds = 0, total = 0, hits = 0, misses = 0, locks = 0, timeouts = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = new CoreGame(T, {seed, startWindow:2});
    const bot = new Strategy();
    bot.useLock = useLock;
    g.start();
    let input;
    for (let i = 0; i < 60 * 120 && g.mode === 'play'; i++) {
      if (i % interval === 0) input = bot.input(g, interval / 60);
      g.step(1 / 60, input);
      input.dash = false;
      for (const e of g.events) {
        if (e.type === 'evade') misses++;
        if (e.type === 'weapon' && e.name === 'XYZ LOCK') locks++;
      }
      g.events.length = 0;
    }
    if (g.won) { wins++; seconds += g.windowTime; }
    if (g.mode === 'play') timeouts++;
    total += g.windowTime;
    hits += g.stats.hits;
  }
  return { useLock, interval, wins, timeouts, clearSeconds: wins ? +(seconds/wins).toFixed(1) : null,
    hitsPerMin: +(60*hits/total).toFixed(2), misses, locks };
}
console.table([1,10].flatMap(i => [trial(false,i),trial(true,i)]));
