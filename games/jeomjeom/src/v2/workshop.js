import { Trail, captures } from './lasso.js';

export const NEAR = { x: 28, y: 66, w: 372, h: 408 };
export const FAR = { x: 610, y: 66, w: 342, h: 408 };
export const RAILS = [
  { x: 400, y: 115, w: 150, h: 49 },
  { x: 518, y: 164, w: 32, h: 210 },
  { x: 400, y: 374, w: 150, h: 49 },
];
export const BRIDGE = { x: 400, y: 226, w: 210, h: 76 };
export const TARGET = { x: 475, y: 264 };
export const EXIT = { x: 880, y: 264 };
const SOLID = [NEAR, FAR, ...RAILS];
const contains = (r, x, y) => x >= r.x && y >= r.y && x <= r.x + r.w && y <= r.y + r.h;

export class Workshop {
  constructor(ink = 1) {
    this.x = 290;
    this.y = 260;
    this.ink = Number.isFinite(ink) ? Math.min(1, Math.max(0, ink)) : 1;
    this.phase = 'select';
    this.time = 0;
    this.selection = [];
    this.trail = new Trail({ life: 12, maxLen: 2400, snap: 42, minArea: 1800 });
    this.trail.reset(this.x, this.y);
  }

  get tools() {
    if (this.phase === 'select') return { mesh: 'idle', fal: 'idle', audio: 'idle' };
    return { mesh: this.time >= .42 ? 'ready' : 'running', fal: this.time >= 1.25 ? 'ready' : 'running', audio: 'ready' };
  }

  canWalk(x, y) {
    return SOLID.some(r => contains(r, x, y)) ||
      ((this.phase === 'cross' || this.phase === 'done') && contains(BRIDGE, x, y));
  }

  apply() {
    if (this.phase !== 'preview' || this.tools.mesh !== 'ready') return false;
    this.phase = 'fold';
    this.foldAt = this.time;
    return true;
  }

  step(dt, dx, dy) {
    if (this.phase === 'done') return;
    this.time += dt;
    if (this.phase === 'fold') {
      if (this.time - this.foldAt >= .4) this.phase = 'cross';
      else return;
    }
    const scale = 300 * dt / Math.max(1, Math.hypot(dx, dy));
    const x = this.x + dx * scale, y = this.y + dy * scale;
    if (this.canWalk(x, this.y)) this.x = x;
    if (this.canWalk(this.x, y)) this.y = y;
    if (this.phase === 'select') {
      const face = this.trail.update(dt, this.x, this.y);
      if (face && captures(face.loop, TARGET.x, TARGET.y)) {
        this.selection = face.loop;
        this.phase = 'preview';
        this.time = 0;
      }
    }
    if (this.phase === 'cross' && Math.hypot(this.x - EXIT.x, this.y - EXIT.y) < 25) this.phase = 'done';
  }
}
