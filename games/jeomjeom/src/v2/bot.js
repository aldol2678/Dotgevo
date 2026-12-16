// A simple lasso bot for tests and QA: it orbits the most useful target until the loop closes.
// Used by node tests (tests/v2-core.test.mjs) and in the browser via `window.__dotgevoV2.bot(true)`.
import { KINDS } from './windows.js';

const STUCK_S = 8;
const PRIORITY = ['findbox', 'new3d', 'extrude', 'gizmo', 'tool_eraser', 'layer_eye', 'layer_lock', 'scrollthumb'];

export class LassoBot {
  /** `path`: which file to open at each fork of route mode, in order (default: the first). */
  constructor({ dodge = true, path = [] } = {}) { this.target = null; this.spin = 1; this.lockFor = 0; this.dodge = dodge; this.sameFor = 0; this.path = [...path].map(Number); this.forks = 0; }

  _pick(g) {
    const alive = g.entities.filter(e => !e.dead);
    for (const k of PRIORITY) {
      const e = alive.find(o => o.kind === k);
      if (e) return e;
    }
    // densest hostile: most neighbours within 90px, nearer is better
    let best = null, bestScore = -Infinity;
    for (const e of alive) {
      const K = KINDS[e.kind];
      if (!K.capture || K.boss || K.ui) continue;
      let n = 0;
      for (const o of alive) if (o !== e && Math.hypot(o.x - e.x, o.y - e.y) < 90) n++;
      const d = Math.hypot(e.x - g.player.x, e.y - g.player.y);
      const s = n * 120 - d * 0.4;
      if (s > bestScore) { bestScore = s; best = e; }
    }
    return best;
  }

  /** How wide the bot walks round its target. A balance probe overrides this to try wider loops. */
  radius(e) { return Math.max(70, e.r + 46); }

  input(g, dt = 1 / 60) {
    if (g.mode === 'augment') return { pick: 1 };
    if (g.mode === 'map') return { node: this.path[this.forks++] || 0 };
    if (g.mode === 'reward') return { pick: 0 };
    this.lockFor -= dt;
    this.sameFor += dt;
    if (!this.target || this.target.dead || this.lockFor <= 0) {
      const next = this._pick(g);
      if (next !== this.target) this.sameFor = 0;
      this.target = next;
      this.lockFor = 2.5;
      // A UI object that will not close after STUCK_S, because a swarm on the bot's heels keeps pushing it
      // off the circle: do what a player does and walk the loop shut anyway, dodging only bullets.
      this.commit = !!next && KINDS[next.kind].ui && this.sameFor > STUCK_S;
    }
    const p = g.player;
    const e = this.target;
    if (!e) return { x: 0, y: 0, dash: false };
    const R = this.radius(e, g);
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    let tx, ty;
    if (d > R * 1.6) { tx = e.x + dx / d * R; ty = e.y + dy / d * R; } else {
      const ang = Math.atan2(dy, dx) + this.spin * 0.7;
      tx = e.x + Math.cos(ang) * R; ty = e.y + Math.sin(ang) * R;
    }
    const a = g.arena;
    tx = Math.max(a.x + 10, Math.min(a.x + a.w - 10, tx));
    ty = Math.max(a.y + 10, Math.min(a.y + a.h - 10, ty));
    let mx = tx - p.x, my = ty - p.y;
    let ml = Math.hypot(mx, my) || 1;
    mx /= ml; my /= ml;
    // Dodge: push away from anything that hurts and is close. Dash through when a bullet is about to land.
    let dash = false;
    if (this.dodge) {
      for (const o of g.entities) {
        const K = KINDS[o.kind];
        if (o.dead || !K.harm || (this.commit && !K.bullet && !K.boss)) continue;
        const ox = p.x - o.x, oy = p.y - o.y;
        const od = Math.hypot(ox, oy) - o.r - p.r;
        if (od > 70) continue;
        const w = (70 - od) / 70 * (K.boss ? 3 : 2);
        mx += ox / (od + o.r + p.r || 1) * w;
        my += oy / (od + o.r + p.r || 1) * w;
        if (K.bullet && od < 14 && p.dashCd <= 0) dash = true;
      }
      ml = Math.hypot(mx, my) || 1;
      mx /= ml; my /= ml;
    }
    return { x: mx, y: my, dash };
  }
}
