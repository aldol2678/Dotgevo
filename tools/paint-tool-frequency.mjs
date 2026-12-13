// PAINT on Normal with the tool combo on: how rarely would tools have to arrive for the bot to tear through
// as often as it does with the combo off? Seed-matched PAINT starts, no cards, full vitals, the bot steering
// every 6 frames. The first row of each block is the reference: combo off, tools as often as before.
//   chase   the stock bot: a tight loop round the tool first, whatever is near it
//   bundle  walks a wide loop round the tool so the pixels following it end up inside
// `--seeds=N` plays seeds 1..N (default 40, the set every other probe uses). `--steps=a,b,c` picks the intervals.
// Part 2 checks the candidates on whole runs from TXT, where the player reaches PAINT already worn down.
import { CoreGame, LassoBot, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const TOOLS = ['tool_eraser', 'layer_eye', 'layer_lock'];
const N = Number(process.argv.find(a => a.startsWith('--seeds='))?.slice(8)) || 40;
const SEEDS = Array.from({ length: N }, (_, i) => i + 1);
const INTERVAL = 6;
const BEFORE = 13;           // PAINT.TOOL_EVERY_S up to 4f0f068
const STEPS = (process.argv.find(a => a.startsWith("--steps="))?.slice(8).split(",").map(Number)) ?? [13, 14, 15, 16, 17, 18, 20, 26, 34, 45];

class Policy extends LassoBot {
  constructor(mode) { super(); this.mode = mode; }
  radius(e) { return this.mode === 'bundle' && TOOLS.includes(e.kind) ? 125 : super.radius(e); }
}

function trial(mode, combo, every) {
  const t = tuning();
  t.PAINT.TOOL_EVERY_S = every;
  let clears = 0, seconds = 0, tearSeconds = 0, tear = 0, hits = 0, shown = 0, early = 0, looped = 0, combos = 0, learnt = 0;
  const done = [];
  for (const seed of SEEDS) {
    let openAt = null, mine = 0;
    const g = play(new CoreGame(t, { seed, startWindow: 1, difficulty: 'normal', toolCombo: combo }), new Policy(mode), {
      interval: INTERVAL,
      watch(e, game) {
        if (e.type === 'exitSpawn') openAt = game.windowTime;
        if (e.type === 'toolSpawn') { shown++; if (game.windowTime <= 30) early++; }
        if (e.type === 'weapon') looped++;
        if (e.type === 'toolCombo') { combos++; mine++; }
      },
    });
    if (g.mode === 'rip') { clears++; done.push(g.windowTime); }
    if (mine) learnt++;
    seconds += g.windowTime; hits += g.stats.hits;
    tear += Math.min(g.rip, t.PAINT.RIP_GOAL);
    tearSeconds += openAt ?? g.windowTime;
  }
  return {
    bot: mode, combo: combo ? 'on' : 'off', 'tool every (s)': every, clears: `${clears}/${N}`,
    'clear (s)': round(mean(done), 1), 'TEAR/min': perMin(tear, tearSeconds), 'hits/min': perMin(hits, seconds),
    'tools shown/run': round(shown / N, 1), 'shown by 30 s': round(early / N, 1), 'tools looped/run': round(looped / N, 1),
    'combos/run': round(combos / N, 2), 'runs with a combo': `${learnt}/${N}`,
  };
}

const rows = [];
for (const mode of ['chase', 'bundle']) {
  rows.push(trial(mode, false, BEFORE));
  for (const every of STEPS) rows.push(trial(mode, true, every));
}
report(`PAINT on Normal: tool frequency with the combo on (bot steering every ${INTERVAL} frames, seeds 1–${N})`, rows);

// ---------------------------------------------------------------- 2. whole runs
const WHOLE = Array.from({ length: 80 }, (_, i) => i + 1);
function whole(label, combo, every, noAugments) {
  const t = tuning();
  t.PAINT.TOOL_EVERY_S = every;
  let clear = 0;
  const died = { txt: 0, paint: 0, viewport: 0 };
  for (const seed of WHOLE) {
    const g = play(new CoreGame(t, { seed, noAugments, difficulty: 'normal', toolCombo: combo }), new LassoBot(),
      { interval: INTERVAL, seconds: 360, until: game => game.mode === 'result' });
    if (g.won) clear++; else if (g.mode === 'result') died[g.windowName]++;
  }
  return { setting: label, cards: noAugments ? 'none' : 'middle', clear: `${clear}/${WHOLE.length}`,
    'died in TXT': died.txt, 'in PAINT': died.paint, 'in VIEWPORT': died.viewport };
}
const settings = [[`combo off, every ${BEFORE} s (4f0f068)`, false, BEFORE], ...[13, 15, 16].map(s => [`combo on, every ${s} s`, true, s])];
report(`Whole runs from TXT on Normal (bot steering every ${INTERVAL} frames, seeds 1–${WHOLE.length})`,
  settings.flatMap(([label, combo, every]) => [true, false].map(none => whole(label, combo, every, none))));
