// Easy, Normal and Hard are the same game with a few numbers changed. DOM-free.
// Normal is `balance.json` → `v2` as written; `v2.DIFFICULTY.<level>` lists what the other two replace.
// A build that meets an older cached balance.json (no DIFFICULTY block) plays every level as Normal.

export const LEVELS = ['easy', 'normal', 'hard'];
export const DEFAULT_LEVEL = 'normal';

/** A level name the game knows, or Normal. */
export function levelOf(value) {
  const name = String(value ?? '').toLowerCase();
  return LEVELS.includes(name) ? name : DEFAULT_LEVEL;
}

const plain = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * The tuning one run plays with: a private copy of `base` with the level's overrides laid on top.
 * A block (TRAIL, PAINT, GUIDE, …) is merged key by key; anything inside a block is replaced whole.
 * VIEWPORT is always copied because a tool card rewrites it during a run, and what a level adds is copied
 * too, so nothing a run does can reach the shared numbers.
 */
export function tuningFor(base, level) {
  const over = structuredClone(base.DIFFICULTY?.[levelOf(level)] ?? {});
  const out = { ...base, VIEWPORT: { ...base.VIEWPORT } };
  for (const [key, value] of Object.entries(over)) {
    if (key.startsWith('_')) continue;
    out[key] = plain(value) && plain(base[key]) ? { ...base[key], ...value } : value;
  }
  return out;
}

/**
 * Which tool the pointer beside the player should name, on a level that asks for it (GUIDE.TOOL_POINTER).
 * PAINT: the nearest tool. VIEWPORT: XYZ while the Eraser can still dodge, otherwise EXTRUDE.
 * An open exit always comes first, so this returns null once there is one.
 */
export function toolPointer(game) {
  if (!game.T.GUIDE?.TOOL_POINTER || game.mode !== 'play' || game.exitSpawned) return null;
  const alive = (kinds) => game.entities.filter(e => !e.dead && kinds.includes(e.kind));
  if (game.windowName === 'paint') {
    const p = game.player;
    let best = null, near = Infinity;
    for (const e of alive(['tool_eraser', 'layer_eye', 'layer_lock'])) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (d < near) { near = d; best = e; }
    }
    return best;
  }
  if (game.windowName !== 'viewport') return null;
  const b = game.boss;
  const canDodge = b && b.hp <= game.WT.PHASE_TWO_HP && !b.locked && !b.exposed && !b.stun && !b.recovery;
  return (canDodge && alive(['gizmo'])[0]) || alive(['extrude'])[0] || null;
}
