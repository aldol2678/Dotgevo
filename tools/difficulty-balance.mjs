// Easy, Normal and Hard side by side, seed-matched. Three probes:
//   1. whole runs from TXT (20 seeds; no cards, and the middle card of each offer)
//   2. PAINT alone with the stock bot's tight loops and with wide loops (the "big circle" route), 40 seeds
//   3. how often a line fades before it closes when the bot walks wide loops in TXT
import { CoreGame, LassoBot, SEEDS, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const LEVELS = ['easy', 'normal', 'hard'];
const UI = new Set(['findbox', 'new3d', 'tool_eraser', 'layer_eye', 'layer_lock', 'scrollthumb']);
class Wide extends LassoBot {
  constructor(r) { super(); this.r = r; }
  radius(e) { return UI.has(e.kind) || !this.r ? super.radius(e) : this.r; }
}

function wholeRuns(difficulty, interval, noAugments) {
  const row = { level: difficulty, 'steer every': `${interval}f`, cards: noAugments ? 'none' : 'middle', clear: 0, txt: 0, paint: 0, viewport: 0, timeout: 0 };
  const times = [];
  for (const seed of SEEDS.slice(0, 20)) {
    const g = play(new CoreGame(tuning(), { seed, noAugments, difficulty }), new LassoBot(),
      { interval, seconds: 360, until: game => game.mode === 'result' });
    const end = g.mode !== 'result' ? 'timeout' : g.won ? 'clear' : g.windowName;
    row[end]++;
    if (g.won) times.push(g.time);
  }
  row['clear (s)'] = round(mean(times), 1);
  return row;
}

function paintOnly(difficulty, loops, interval) {
  const t = tuning();
  let clears = 0, seconds = 0, tearSeconds = 0, tear = 0, hits = 0, caught = 0, enemyLoops = 0, biggest = 0, bonus = 0, score = 0;
  const done = [];
  for (const seed of SEEDS) {
    let openAt = null;
    const g = play(new CoreGame(t, { seed, startWindow: 1, difficulty }), new Wide(loops === 'wide' ? 125 : 0), {
      interval,
      watch(e, game) { if (e.type === 'exitSpawn') openAt = game.windowTime; },
    });
    if (g.mode === 'rip') { clears++; done.push(g.windowTime); }
    seconds += g.windowTime; hits += g.stats.hits; score += g.score;
    tear += Math.min(g.rip, t.PAINT.RIP_GOAL); tearSeconds += openAt ?? g.windowTime;
    caught += g.stats.captures; enemyLoops += g.enemyLoops; biggest += g.stats.biggest; bonus += g.tearSources.bonus;
  }
  const n = SEEDS.length;
  return {
    level: difficulty, loops, 'steer every': `${interval}f`, clears: `${clears}/${n}`, 'clear (s)': round(mean(done), 1),
    'TEAR/min': perMin(tear, tearSeconds), 'hits/min': perMin(hits, seconds), 'cut/enemy loop': round(caught / enemyLoops, 1),
    'biggest loop': round(biggest / n, 1), 'bonus TEAR/run': round(bonus / n, 1), 'score/run': Math.round(score / n),
  };
}

function txtFades(difficulty, radius) {
  let fades = 0, loops = 0, seconds = 0;
  for (const seed of SEEDS) {
    const g = play(new CoreGame(tuning(), { seed, noAugments: true, difficulty }), new Wide(radius), { interval: 10, seconds: 60 });
    fades += g.stats.trailFades; loops += g.stats.loops - g.stats.emptyLoops; seconds += g.windowTime;
  }
  return { level: difficulty, 'loop radius': radius, 'line life (s)': tuning().DIFFICULTY[difficulty]?.TRAIL?.life ?? tuning().TRAIL.life,
    'fades/min': perMin(fades, seconds), 'cuts/min': perMin(loops, seconds) };
}

report('1. Whole runs from TXT (bot, 20 seeds)',
  [1, 6, 10].flatMap(i => [true, false].flatMap(none => LEVELS.map(level => wholeRuns(level, i, none)))));
report('2. PAINT alone: tight loops against wide loops (bot, 40 seeds)',
  [1, 10].flatMap(i => ['tight', 'wide'].flatMap(loops => LEVELS.map(level => paintOnly(level, loops, i)))));
report('3. TXT: lines that fade before closing (bot steering every 10 frames, 40 seeds, first 60 s)',
  [125, 160, 185].flatMap(r => ['easy', 'normal'].map(level => txtFades(level, r))));
