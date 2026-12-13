// Compare identical PAINT starts without invulnerability or cards. The bot has
// perfect information even when steering only once per ten frames.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2] ? pathToFileURL(resolve(process.argv[2]) + '/') :
  new URL('../games/jeomjeom/', import.meta.url);
const { CoreGame } = await import(new URL('src/v2/core.js', root));
const { LassoBot } = await import(new URL('src/v2/bot.js', root));
const tuning = JSON.parse(readFileSync(new URL('balance.json', root))).v2;

function trial(fan, interval) {
  const t = structuredClone(tuning);
  t.PAINT.PAINT_FAN = fan;
  let clears = 0, clearTime = 0, cuts = 0, hits = 0, loops = 0, seconds = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const bot = new LassoBot();
    const g = new CoreGame(t, { seed, startWindow: 1 });
    g.start();
    let input;
    for (let frame = 0; frame < 60 * 150 && g.mode === 'play'; frame++) {
      if (frame % interval === 0) input = bot.input(g, interval / 60);
      g.step(1 / 60, input);
      input.dash = false;
      g.events.length = 0;
    }
    if (g.mode === 'rip') {
      clears++;
      clearTime += g.windowTime;
    }
    seconds += g.windowTime;
    hits += g.stats.hits;
    cuts += g.stats.trailCuts;
    loops += g.enemyLoops;
  }
  const rate = n => +(60 * n / seconds).toFixed(2);
  return { fan, interval, clears, meanClearSeconds: clears ? +(clearTime / clears).toFixed(2) : null,
    cutsPerMin: rate(cuts), hitsPerMin: rate(hits), enemyLoopsPerMin: rate(loops) };
}
console.table([1, 10].flatMap(interval => [5, 3].map(fan => trial(fan, interval))));
