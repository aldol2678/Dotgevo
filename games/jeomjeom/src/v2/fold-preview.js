// Predict a straight return to the blue ring with current targets held still.
// Run the real closure rules on private samples. No simulation events or RNG.
import { Trail, captures } from './lasso.js';
import { pattern } from './folds.js';
import { KINDS } from './windows.js';

export function previewShape(g) {
  const { trail, player: p } = g;
  if (g.mode !== 'play' || g.windowName !== 'paint' || g.fold || g.foldTimer > 0) return null;
  const start = trail.closableStart(p.x, p.y);
  if (!start) return null;
  const path = new Trail(trail.o);
  path.points = trail.points.map(pt => ({ ...pt }));
  path.length = trail.length;
  const dx = start.x - p.x, dy = start.y - p.y;
  const distance = Math.hypot(dx, dy);
  const step = g.T.PLAYER_SPEED / 60;
  for (let d = step; d < distance + step; d += step) {
    const t = Math.min(1, d / distance);
    const closed = path.update(1 / 60, p.x + dx * t, p.y + dy * t);
    if (!closed) continue;
    let enemy = false;
    for (const e of g.entities) {
      const k = KINDS[e.kind];
      if (e.dead || !k.capture || (!k.exit && (!k.harm || k.bullet || k.boss))) continue;
      if (!captures(closed.loop, e.x, e.y, e.r, k.capture)) continue;
      if (k.exit) return null;
      enemy = true;
    }
    return enemy ? pattern(closed.loop, closed.closedBy) : null;
  }
  return null;
}

// Reject momentary corner changes. Never carry a prediction across strokes.
export class FoldPreview {
  update(g) {
    if (g.windowName !== 'paint' || g.mode !== 'play' || g.fold || g.foldTimer > 0) {
      this.stroke = null;
      return null;
    }
    if (this.stroke !== g.trail.points) {
      this.stroke = g.trail.points;
      this.candidate = this.shape = null;
      this.next = 0;
    }
    if (g.time >= this.next) {
      this.next = g.time + 0.05;
      const shape = previewShape(g);
      if (!shape || shape === this.candidate) this.shape = shape;
      this.candidate = shape;
    }
    return this.shape;
  }
}
