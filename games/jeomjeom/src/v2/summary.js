// v2.0: what the result screen says about a run (GDD v2.0 §9). DOM-free: storage is passed in.

import { WINDOW_ORDER } from './windows.js';
import { DEFAULT_LEVEL, LEVELS, levelOf } from './difficulty.js';

// Records are kept per difficulty. Normal keeps the keys the game had before there were levels, so a best
// saved by an older build is the Normal best without being moved, and an older cached build that is still
// running goes on reading and writing the same value. Easy and Hard add a suffix.
export const BEST_KEY = 'dotgevo_v2_best';
export const STAMPS_KEY = 'dotgevo_v2_stamps';
export const LEVEL_KEY = 'dotgevo_v2_difficulty';
const STAMP_KEYS = ['unerased', 'bigLoop', 'closeShave'];

// Route mode (`mode === 'route'`) keeps a best, stamps and a chosen level of its own under `dotgevo_v2_route_*`.
// It never reads a default-run record as its own and never writes one: every function below takes the mode
// last and, without it, is the default run exactly as before.
export const ROUTE_MODE = 'route';
const modeBase = (base, mode) => (mode === ROUTE_MODE ? base.replace('dotgevo_v2_', 'dotgevo_v2_route_') : base);
const keyFor = (base, level, mode) => (levelOf(level) === DEFAULT_LEVEL ? modeBase(base, mode) : `${modeBase(base, mode)}_${levelOf(level)}`);
export const bestKey = (level, mode) => keyFor(BEST_KEY, level, mode);
export const stampsKey = (level, mode) => keyFor(STAMPS_KEY, level, mode);
export const levelKey = (mode) => modeBase(LEVEL_KEY, mode);

/** Best score so far on this level, or 0. A browser that blocks storage simply has no best. */
export function loadBest(storage, level = DEFAULT_LEVEL, mode) {
  try {
    const v = Number(storage?.getItem(bestKey(level, mode)));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

/**
 * The level chosen last time, or Normal. Route mode starts from the level of the default run until a level
 * has been chosen in route mode itself: it reads that key and never writes it.
 */
export function loadLevel(storage, mode) {
  try { return levelOf(storage?.getItem(levelKey(mode)) ?? storage?.getItem(LEVEL_KEY)); } catch { return DEFAULT_LEVEL; }
}

export function saveLevel(storage, level, mode) {
  try { storage?.setItem(levelKey(mode), levelOf(level)); } catch { /* the choice lasts for this visit only */ }
  return levelOf(level);
}

/** Stamps ever earned on this level, in display order. Anything unreadable counts as none. */
export function loadStamps(storage, level = DEFAULT_LEVEL, mode) {
  try {
    const list = JSON.parse(storage?.getItem(stampsKey(level, mode)) ?? '[]');
    return Array.isArray(list) ? STAMP_KEYS.filter(k => list.includes(k)) : [];
  } catch {
    return [];
  }
}

/**
 * Add the stamps a finished run earned to its level. Returns `{ kept, fresh }`: every stamp held on the
 * level now, and the ones this run added. A run with QA help adds none.
 */
export function recordStamps(storage, game, { assisted = false, mode } = {}) {
  const before = loadStamps(storage, game.difficulty, mode);
  const earned = assisted ? [] : stampsFor(game).filter(s => s.earned).map(s => s.key);
  const fresh = earned.filter(k => !before.includes(k));
  const kept = STAMP_KEYS.filter(k => before.includes(k) || fresh.includes(k));
  if (fresh.length) {
    try { storage?.setItem(stampsKey(game.difficulty, mode), JSON.stringify(kept)); } catch { /* kept for the session */ }
  }
  return { kept, fresh };
}

/** Best score and stamps of every level, for the title. */
export function loadRecords(storage, mode) {
  return Object.fromEntries(LEVELS.map(level => [level, { best: loadBest(storage, level, mode), stamps: loadStamps(storage, level, mode) }]));
}

/**
 * Record a finished run. Returns `{ best, isNew }`: the best to show and whether this run set it.
 * A run played with QA help (god mode, the bot, a start window other than the first) is never recorded.
 */
export function recordBest(storage, score, { assisted = false, level = DEFAULT_LEVEL, mode } = {}) {
  const before = loadBest(storage, level, mode);
  if (assisted || !(score > before)) return { best: before, isNew: false };
  try {
    storage?.setItem(bestKey(level, mode), String(Math.floor(score)));
  } catch {
    // Storage is blocked or full: the screen still shows this run as the best of the session.
  }
  return { best: Math.floor(score), isNew: true };
}

/** The three stamps and whether this run earned each. Only a cleared run earns any. */
export function stampsFor(game) {
  const s = game.stats, S = game.T.STAMPS;
  const won = !!game.won;
  return [
    { key: 'unerased', earned: won && s.hits === 0, need: 0 },
    { key: 'bigLoop', earned: won && s.biggest >= S.BIG_LOOP_N, need: S.BIG_LOOP_N },
    { key: 'closeShave', earned: won && s.closeCalls >= S.CLOSE_SHAVE_N, need: S.CLOSE_SHAVE_N },
  ];
}

/**
 * Time spent in each window, in play order. `state` is `done` (torn through or cleared), `ended` (the run
 * stopped here) or `unseen`.
 */
export function windowTimes(game) {
  const done = game.stats.windowTimes;
  return WINDOW_ORDER.map((name, i) => {
    if (i < done.length) return { name, state: 'done', time: done[i] };
    // A route room restarts the window clock: the rooms already played in this program are banked.
    if (i === game.windowIndex && !game.won) return { name, state: 'ended', time: +(game.windowTime + (game.route?.banked ?? 0)).toFixed(2) };
    return { name, state: 'unseen', time: null };
  });
}

/** Choose one actionable tip for the window where the run ended. */
export function tipWindow(game) {
  if (game.won) return null;
  if (game.exitSpawned) return game.windowName === 'txt' ? 'find' : 'layer';
  const recent = key => game.stats[key] - game.windowStart[key];
  const misses = [['trailCuts', 'cut'], ['trailFades', 'fade'], ['emptyLoops', 'empty']]
    .map(([key, tip]) => ({ count: recent(key), tip }))
    .sort((a, b) => b.count - a.count);
  if (misses[0].count >= 2 && misses[0].count >= recent('hits')) return misses[0].tip;
  if (game.windowName === 'paint' && game.enemyLoops >= 2 && !game.blasts) return 'paint';
  if (recent('hits') >= 3) return 'dodge';
  if (game.windowName === 'paint' && !game.stats.folds && game.windowTime >= 8) return 'fold';
  return game.windowName;
}
