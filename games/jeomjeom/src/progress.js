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
