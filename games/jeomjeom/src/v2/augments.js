// The v1 identities reworked for v2, plus a PAINT stencil. Draw from a private stream so that
// looking at the offer never changes the next spawn or boss attack.
import { mulberry32 } from '../rng.js';

export const POOLS = [
  ['margin', 'velocity', 'long_memory', 'precision'],
  ['double_stroke', 'magnetism', 'purification', 'reverberation', 'stencil'],
  ['paper_wings', 'fortress', 'architect', 'restore'],
];

export function offerCards(seed, stage) {
  const ids = POOLS[stage].slice();
  const random = mulberry32(seed ^ Math.imul(stage + 1, 0x9e3779b9));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, 3);
}

export function applyCard(game, id) {
  const t = game.T,
    a = t.AUGMENT;
  switch (id) {
    case 'margin':
      game._recover(0, a.MARGIN);
      break;
    case 'velocity':
      t.PLAYER_SPEED *= a.MOVE;
      break;
    case 'long_memory':
      // The same 1.5 s on every level: Normal 3.5 → 5, Easy 4.5 → 6.
      game.trail.o.life += a.LIFE - game.base.TRAIL.life;
      break;
    case 'precision':
      game.trail.o.snap = a.SNAP;
      break;
    case 'double_stroke':
      t.BUCKET_MIN = a.THRESHOLD;
      break;
    case 'magnetism':
      t.BUCKET_R += a.RADIUS;
      break;
    // Both trigger on successful loops in CoreGame._rewardCut.
    case 'purification':
    case 'reverberation':
    case 'stencil': // Empty loops arm it in CoreGame._resolveLoop.
      break;
    case 'paper_wings':
      t.DASH_CD = a.DASH_CD;
      break;
    case 'fortress':
      game.player.shieldCap += a.FORTRESS;
      game._recover(0, a.FORTRESS);
      break;
    case 'architect':
      t.VIEWPORT.EXTRUDE_RESPAWN_S = a.EXTRUDE_CD;
      break;
    case 'restore':
      if (game.player.ink <= a.RESTORE_AT) game._recover(a.RESTORE);
      else game.reserve = a.RESTORE;
      break;
  }
}
