// A deterministic steering probe, not a human timing estimate.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') :
  new URL('../games/jeomjeom/', import.meta.url);
const { CoreGame } = await import(new URL('src/v2/core.js', root));
const { LassoBot } = await import(new URL('src/v2/bot.js', root));
const tuning = JSON.parse(readFileSync(new URL('balance.json', root))).v2;
class TextBot extends LassoBot {
  _pick(g) {
    return super._pick({player:g.player, entities:g.entities.filter(e => e.kind !== 'scrollthumb')});
  }
}
function trial(interval, scroll) {
  const times = [];
  let hits = 0, cuts = 0, capped = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = new CoreGame(tuning, {seed});
    const bot = scroll ? new LassoBot() : new TextBot();
    g.start();
    let input, ticks = 0;
    for (let i = 0; i < 100 * 60 && ['play','augment'].includes(g.mode); i++) {
      if (g.mode === 'augment') { g.pick(1); continue; }
      if (ticks++ % interval === 0) input = bot.input(g, interval/60);
      g.step(1/60, input);
      input.dash = false;
      g.events.length = 0;
    }
    if (g.mode === 'rip') times.push(g.windowTime);
    hits += g.stats.hits;
    cuts += g.stats.trailCuts;
    if (g.tearSources.assist) capped++;
  }
  times.sort((a,b) => a-b);
  const percentile = p => times[Math.ceil(times.length*p)-1]?.toFixed(1);
  return {interval, scroll, clears: times.length, median:percentile(0.5), p90:percentile(0.9),
    hits:hits/40, cuts:cuts/40, capped};
}
console.table([1,10,15].flatMap(interval=>[trial(interval,true),trial(interval,false)]));
