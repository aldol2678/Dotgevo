/**
 * Which stages a player has opened. Kept in localStorage only; a browser that refuses storage
 * still plays, it just forgets.
 *
 *   dotgevo_progress_v1 = { "unlocked": 2, "clears": { "1": 3 } }
 */
export const PROGRESS_KEY = 'dotgevo_progress_v1';
export const LAST_STAGE = 2;

function store() {
  try {
    return globalThis.localStorage || null;
  } catch {
    return null;
  }
}

export function readProgress(storage = store()) {
  const fresh = { unlocked: 1, clears: {} };
  try {
    const saved = JSON.parse(storage?.getItem(PROGRESS_KEY) || 'null');
    if (!saved || typeof saved !== 'object') return fresh;
    const unlocked = Number.isInteger(saved.unlocked) ? Math.min(LAST_STAGE, Math.max(1, saved.unlocked)) : 1;
    const clears = {};
    for (const [stage, count] of Object.entries(saved.clears || {})) {
      if (Number.isInteger(count) && count > 0) clears[stage] = count;
    }
    return { unlocked, clears };
  } catch {
    return fresh;
  }
}

export function isStageUnlocked(stage, storage = store()) {
  return stage <= readProgress(storage).unlocked;
}

/**
 * A stage was cleared: count it and open the next one.
 * Returns `{ progress, unlockedNow }`; `unlockedNow` is the stage number this clear opened, or 0.
 */
export function recordStageClear(stage, storage = store()) {
  const progress = readProgress(storage);
  progress.clears[stage] = (progress.clears[stage] || 0) + 1;
  const next = Math.min(LAST_STAGE, stage + 1);
  const unlockedNow = next > progress.unlocked ? next : 0;
  progress.unlocked = Math.max(progress.unlocked, next);
  try {
    storage?.setItem(PROGRESS_KEY, JSON.stringify(progress));
  } catch {
    // Storage is full or blocked: the banner still shows for this run.
  }
  return { progress, unlockedNow };
}

/**
 * The title codex: every title a clear has earned in this browser, kept apart from the stage
 * record so neither can break the other.
 *
 *   dotgevo_titles_v1 = ["Razor Glider", "Unerased Woven Crane"]
 */
export const TITLES_KEY = 'dotgevo_titles_v1';

export function readTitles(known, storage = store()) {
  try {
    const saved = JSON.parse(storage?.getItem(TITLES_KEY) || '[]');
    if (!Array.isArray(saved)) return [];
    return known.filter(title => saved.includes(title));
  } catch {
    return [];
  }
}

/**
 * A clear earned `title`. Returns `{ titles, fresh }`; `fresh` is true the first time it is earned.
 * Unknown titles are not stored.
 */
export function recordTitle(title, known, storage = store()) {
  const titles = readTitles(known, storage);
  if (!known.includes(title) || titles.includes(title)) return { titles, fresh: false };
  const next = known.filter(t => t === title || titles.includes(t));
  try {
    storage?.setItem(TITLES_KEY, JSON.stringify(next));
  } catch {
    // Storage is full or blocked: the codex shows this run's title and forgets it.
  }
  return { titles: next, fresh: true };
}
