// v2.0 lasso: the one action of the game. Pure geometry, no DOM and no game state, so `node --test` covers it.
//
// The rules are lifted from the v1 2D stage (stage2d.js `_updateTrailAndClose`), where a rolling trail closed
// a face either by crossing itself ('cross') or by its tip coming back within a snap radius of an older
// point ('snap'). v2 keeps those two closes and adds what Qix needs: a trail can be cut by anything that
// touches it, and something that passes close to the player without touching counts as a graze.

export function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const rX = bx - ax, rY = by - ay;
  const sX = dx - cx, sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return { x: ax + t * rX, y: ay + t * rY };
  return null;
}

export function polygonArea(pts) {
  let a2 = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    a2 += p.x * q.y - q.x * p.y;
  }
  return Math.abs(a2) * 0.5;
}

export function polygonCentroid(pts) {
  let a2 = 0, cx = 0, cy = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    const c = p.x * q.y - q.x * p.y;
    a2 += c;
    cx += (p.x + q.x) * c;
    cy += (p.y + q.y) * c;
  }
  if (Math.abs(a2) < 1e-6) {
    let sx = 0, sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return { x: sx / pts.length, y: sy / pts.length };
  }
  return { x: cx / (3 * a2), y: cy / (3 * a2) };
}

export function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y, xj = pts[j].x, yj = pts[j].y;
    if (((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-12) + xi)) inside = !inside;
  }
  return inside;
}

export function distToSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const len2 = dx * dx + dy * dy;
  let t = len2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / len2 : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

/** Shortest distance from a point to a closed polygon's outline. */
export function distToOutline(px, py, pts) {
  let best = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    best = Math.min(best, distToSegment(px, py, pts[j].x, pts[j].y, pts[i].x, pts[i].y));
  }
  return best;
}

/**
 * Is a circle caught by a closed loop? `centre` (default) catches anything whose centre is inside — the
 * v1 rule, generous and readable. `whole` needs the circle entirely inside: used for big things like a boss
 * shadow, where catching half of it should not count.
 */
export function captures(loop, x, y, r = 0, mode = 'centre') {
  if (!pointInPolygon(x, y, loop)) return false;
  return mode === 'whole' ? distToOutline(x, y, loop) >= r : true;
}

export const LASSO_DEFAULTS = {
  life: 3.5, // seconds a trail point lives
  maxLen: 1800, // px of trail kept
  minStep: 12, // a point is dropped every 12px or more (as in v1)
  snap: 40, // tip within this of an older point closes the loop
  snapBack: 5, // ...only points at least this many back
  minArea: 4000, // px²: smaller loops are ignored, the trail keeps going
};

/**
 * The player's ink trail. Call `update(dt, x, y)` every tick with the player position; when a loop closes it
 * returns `{ loop, closedBy, area, centroid }` and the trail restarts at the player.
 */
export class Trail {
  constructor(opts = {}) {
    this.o = { ...LASSO_DEFAULTS, ...opts };
    this.points = [];
    this.length = 0;
    this.nick = null;
  }

  reset(x, y) {
    this.points = [{ x, y, age: 0 }];
    this.faded = false;
    this.guardUntil = 0;
    this.length = 0;
    this.nick = null;
  }

  get tip() { return this.points[this.points.length - 1] || null; }

  // Keep the damage marker only while both samples of its original segment are visible.
  get visibleNick() {
    const n = this.nick;
    return n && this.points.includes(n.a) && this.points.includes(n.b) ? n : null;
  }

  _dropOldest() {
    const p0 = this.points.shift();
    const p1 = this.points[0];
    if (p0 && p1) this.length = Math.max(0, this.length - Math.hypot(p1.x - p0.x, p1.y - p0.y));
  }

  update(dt, x, y) {
    if (!this.points.length) this.reset(x, y);
    for (const p of this.points) p.age += dt;
    // Standing still at the first point must not use up the trail's life (v1 PR #31).
    if (this.points.length === 1) this.points[0].age = 0;
    // One warning per stroke, even though the tail retires sample by sample.
    if (this.points.length > this.o.snapBack && this.points[0].age > this.o.life) this.faded = true;
    while (this.points.length > 2 && this.points[0].age > this.o.life) this._dropOldest();

    const last = this.tip;
    const step = Math.hypot(x - last.x, y - last.y);
    if (step < this.o.minStep) return null;
    const np = { x, y, age: 0 };
    this.length += step;
    while (this.points.length > 2 && this.length > this.o.maxLen) this._dropOldest();

    const pts = this.points;
    const n = pts.length;
    if (n >= 4) {
      // 1) the new segment crosses an older one (skip the two segments next to the tip).
      // With the default numbers (a point every 12px, snap 40px) the snap below always shuts the loop a
      // step before the tip can cross, so this is a safety net: it matters when snap is tuned under about
      // 15px or a step is unusually long. `closedBy` is for logs only; no rule depends on it.
      for (let i = n - 4; i >= 0; i--) {
        const hit = segIntersect(last.x, last.y, x, y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
        if (!hit) continue;
        const loop = [hit, ...pts.slice(i + 1).map(p => ({ x: p.x, y: p.y }))];
        const res = this._close(loop, 'cross', x, y);
        if (res) return res;
      }
      // 2) the tip comes back near an older point
      for (let i = 0; i < n - this.o.snapBack; i++) {
        if (Math.hypot(x - pts[i].x, y - pts[i].y) > this.o.snap) continue;
        const loop = [...pts.slice(i).map(p => ({ x: p.x, y: p.y })), { x, y }];
        const res = this._close(loop, 'snap', x, y);
        if (res) return res;
      }
    }
    pts.push(np);
    return null;
  }

  _close(loop, closedBy, x, y) {
    const area = polygonArea(loop);
    if (area < this.o.minArea) return null;
    this.reset(x, y);
    return { loop, closedBy, area, centroid: polygonCentroid(loop) };
  }

  /**
   * Something of radius `r` at (x, y) touches the trail: the trail is cut there and only the part between
   * the cut and the player survives. Returns the cut point, or null. The segment at the player's tip is
   * left alone so the player's own body never cuts its own line.
   */
  cutBy(x, y, r, { soften = false } = {}) {
    const pts = this.points;
    for (let i = pts.length - 3; i >= 0; i--) {
      const a = pts[i], b = pts[i + 1];
      if (distToSegment(x, y, a.x, a.y, b.x, b.y) <= r) {
        // A cutting projectile can spend one absorb for the entire current stroke.
        // Trimming preserves that spent state; only reset starts a new stroke.
        if (soften && !this.nick) {
          const dx = b.x - a.x, dy = b.y - a.y;
          const u = Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          const contact = { x: a.x + dx * u, y: a.y + dy * u };
          this.nick = { ...contact, a, b };
          return { ...contact, nicked: true };
        }
        const cut = { x: b.x, y: b.y };
        const removed = pts.splice(0, i + 1);
        this.length = 0;
        for (let k = 1; k < pts.length; k++) this.length += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
        return { ...cut, removed: removed.length };
      }
    }
    return null;
  }

  /** Cut at the newest point (tip excluded) for which `pred(point)` holds, e.g. a point inside a rectangle. */
  cutWhere(pred) {
    const pts = this.points;
    for (let i = pts.length - 3; i >= 0; i--) {
      if (!pred(pts[i])) continue;
      const cut = { x: pts[i + 1].x, y: pts[i + 1].y };
      pts.splice(0, i + 1);
      this.length = 0;
      for (let k = 1; k < pts.length; k++) this.length += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y);
      return cut;
    }
    return null;
  }

  /** Would rolling back to the trail's tail close a loop big enough to count? (the start point heartbeat) */
  closableStart(x, y) {
    if (this.points.length < this.o.snapBack + 1) return null;
    const tail = this.points[0];
    if (Math.hypot(x - tail.x, y - tail.y) <= this.o.snap) return null;
    return polygonArea([...this.points, { x, y }]) >= this.o.minArea ? tail : null;
  }
}

/** A graze: something passed within `band` of the player's edge without touching. */
export function grazes(px, py, pr, x, y, r, band) {
  const d = Math.hypot(px - x, py - y) - pr - r;
  return d > 0 && d <= band;
}
