// The VIEWPORT window's camera. The game never leaves the floor: every rule runs in 2D board coordinates, and
// this only decides where a board point (x, y) at height h lands on screen. `tilt` 0 is the flat top view
// every other window uses (identity), 1 is the full quarter view. A later three.js layer (Meshy boss, pillars)
// can take the same eye / target / fov to line up with what is drawn here.

const DEG = Math.PI / 180;

export class BoardCamera {
  /** @param rect the screen rectangle the board must fit in (the arena) */
  constructor(rect, { pitchDeg = 52, fovDeg = 40 } = {}) {
    this.rect = rect;
    this.pitchDeg = pitchDeg;
    this.fovDeg = fovDeg;
    this.tilt = 0;
    this.yaw = 0;
    this._fit();
  }

  setTilt(t, yaw = 0) {
    const tt = Math.max(0, Math.min(1, t));
    if (tt === this.tilt && yaw === this.yaw) return;
    this.tilt = tt;
    this.yaw = yaw;
    this._fit();
  }

  /** Camera-space projection before fitting to the screen. */
  _raw(x, y, h) {
    const r = this.rect;
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    // board → world: X right, Z toward the viewer (screen down), Y up
    let X = x - cx, Z = y - cy;
    if (this.yaw) {
      const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
      [X, Z] = [X * c - Z * s, X * s + Z * c];
    }
    const Y = h;
    // pitch: 90° = straight down (flat), pitchDeg = quarter view
    const a = (90 - (90 - this.pitchDeg) * this.tilt) * DEG;
    const dist = (r.h / 2) / Math.tan(this.fovDeg * DEG / 2) * 1.0;
    const sa = Math.sin(a), ca = Math.cos(a);
    // Camera at C = (0, dist·sin a, dist·cos a) looking at the origin.
    // forward = (0, −sin a, −cos a), up = (0, cos a, −sin a); r = P − C.
    const d = dist - sa * Y - ca * Z; // r · forward
    const up = ca * Y - sa * Z; // r · up
    const f = dist; // focal length chosen so the flat view is 1:1
    return { x: f * X / d, y: -f * up / d, d };
  }

  _fit() {
    const r = this.rect;
    // Fit the projected board corners back into the rectangle with one uniform scale.
    const corners = [[r.x, r.y], [r.x + r.w, r.y], [r.x, r.y + r.h], [r.x + r.w, r.y + r.h]].map(([x, y]) => this._raw(x, y, 0));
    const minX = Math.min(...corners.map(c => c.x)), maxX = Math.max(...corners.map(c => c.x));
    const minY = Math.min(...corners.map(c => c.y)), maxY = Math.max(...corners.map(c => c.y));
    const s = Math.min(r.w / (maxX - minX), r.h / (maxY - minY));
    this.scale = s;
    this.ox = r.x + r.w / 2 - (minX + maxX) / 2 * s;
    this.oy = r.y + r.h / 2 - (minY + maxY) / 2 * s;
    const ref = this._raw(r.x + r.w / 2, r.y + r.h / 2, 0);
    this.refD = ref.d;
  }

  /** Board point → screen. `s` is the size factor there (1 in the flat view, smaller far away). */
  project(x, y, h = 0) {
    if (this.tilt === 0 && !this.yaw) return { x, y, s: 1 };
    const p = this._raw(x, y, h);
    return { x: this.ox + p.x * this.scale, y: this.oy + p.y * this.scale, s: this.scale * this.refD / p.d };
  }
}
