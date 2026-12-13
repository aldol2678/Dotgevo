// Shared by the balance probes in tools/. Every probe plays seed-matched runs with generated input:
// the bot sees the whole board and never tires, so these numbers describe the rules, not people.
// Pass a game directory as the first argument to probe another checkout.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const dir = process.argv.slice(2).find(a => !a.startsWith('--'));
export const root = dir ? pathToFileURL(resolve(dir) + '/') : new URL('../../games/jeomjeom/', import.meta.url);
export const { CoreGame } = await import(new URL('src/v2/core.js', root));
export const { LassoBot } = await import(new URL('src/v2/bot.js', root));
export const { KINDS } = await import(new URL('src/v2/windows.js', root));
export const tuning = () => JSON.parse(readFileSync(new URL('balance.json', root))).v2;
export const flag = (name) => process.argv.includes(`--${name}`);
export const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

/**
 * Play one window with a bot that steers once every `interval` frames.
 * `watch(event, game)` sees every event before the buffer is cleared.
 */
export function play(game, bot, { interval = 1, seconds = 150, until = g => g.mode !== 'play', watch } = {}) {
  game.start();
  let input = { x: 0, y: 0, dash: false };
  for (let frame = 0; frame < 60 * seconds && !until(game); frame++) {
    if (game.mode === 'augment') { game.step(1 / 60, { pick: 1 }); game.events.length = 0; continue; }
    if (frame % interval === 0) input = bot.input(game, interval / 60);
    game.step(1 / 60, input);
    input.dash = false;
    if (watch) for (const e of game.events) watch(e, game);
    game.events.length = 0;
  }
  return game;
}

export const round = (n, digits = 2) => (Number.isFinite(n) ? +n.toFixed(digits) : null);
export const perMin = (n, seconds) => round(60 * n / seconds);
export const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

/** Markdown with `--md`, a console table otherwise. */
export function report(title, rows) {
  if (!flag('md')) { console.log(`\n${title}`); console.table(rows); return; }
  const keys = Object.keys(rows[0]);
  console.log(`\n**${title}**\n\n| ${keys.join(' | ')} |\n|${keys.map(() => '---').join('|')}|`);
  for (const r of rows) console.log(`| ${keys.map(k => r[k] ?? '–').join(' | ')} |`);
}
