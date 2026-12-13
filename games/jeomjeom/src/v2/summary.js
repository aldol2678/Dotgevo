// v2.0: what the result screen says about a run (GDD v2.0 §9). DOM-free: storage is passed in.

import { WINDOW_ORDER } from './windows.js';

export const BEST_KEY = 'dotgevo_v2_best';

/** Best score so far, or 0. A browser that blocks storage simply has no best. */
export function loadBest(storage) {
  try {
    const v = Number(storage?.getItem(BEST_KEY));
    return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  } catch {
    return 0;
  }
}

/**
 * Record a finished run. Returns `{ best, isNew }`: the best to show and whether this run set it.
 * A run played with QA help (god mode, the bot, a start window other than the first) is never recorded.
 */
export function recordBest(storage, score, { assisted = false } = {}) {
  const before = loadBest(storage);
  if (assisted || !(score > before)) return { best: before, isNew: false };
  try {
    storage?.setItem(BEST_KEY, String(Math.floor(score)));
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
    if (i === game.windowIndex && !game.won) return { name, state: 'ended', time: +game.windowTime.toFixed(2) };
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
