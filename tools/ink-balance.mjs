// Reproducible input-cadence probe. The bot samples perfect world state, holds
// a direction between decisions and only taps dash on a decision frame.
import { readFileSync } from 'node:fs';
import { CoreGame } from '../games/jeomjeom/src/v2/core.js';
import { LassoBot } from '../games/jeomjeom/src/v2/bot.js';
const tuning = JSON.parse(readFileSync(new URL('../games/jeomjeom/balance.json', import.meta.url))).v2;

function simulate(seed, interval, noAugments) {
  const game = new CoreGame(tuning, { seed, noAugments });
  const bot = new LassoBot();
  game.start();
  let input, ticks = 0;
  for (let i = 0; i < 60 * 360 && game.mode !== 'result'; i++) {
    if (game.mode === 'augment') game.step(1 / 60, { pick: 1 });
    else {
      if (ticks++ % interval === 0) input = bot.input(game, interval / 60);
      game.step(1 / 60, input);
      input.dash = false;
    }
    game.events.length = 0;
  }
  return game.mode !== 'result' ? 'timeout' : game.won ? 'clear' : game.windowName;
}

const results = [];
for (const interval of [1, 6, 10, 15]) {
  for (const noAugments of [true, false]) {
    const row = { interval, picks: noAugments ? 'none' : 'middle', txt: 0, paint: 0, viewport: 0, timeout: 0, clear: 0 };
    for (let seed = 1; seed <= 20; seed++) row[simulate(seed, interval, noAugments)]++;
    results.push(row);
  }
}
console.table(results);
