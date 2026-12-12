// Fold Studio moments that outlive one frame: a fold coming out of the face that was cut, the crease it
// leaves when it unfolds, the torn and splash masks, and the best PAINT companion standing up in VIEWPORT.
// Drawing only. Rules never read this file; main.js clears it on a restart and a new window clears it too.
import { paint, texture, foldSprite } from './fold-art.js';
import { foldImage, tinted } from './fold-assets.js';

const tau = Math.PI * 2;
const unit = (n) => Math.min(1, Math.max(0, n));
const smooth = (n) => n * n * (3 - 2 * n);
const SIDES = { triangle: 3, square: 4, poly: 6 };
const RISE = { triangle: 'plane', square: 'wall', poly: 'crane' };
const LIFE = { emerge: 0.55, trace: 3.2, splash: 0.3, torn: 0.45, chip: 0.24, glint: 0.3, hanji: 0.7, echo: 0.7 };
const UNDER = new Set(['emerge', 'trace']);
const turn = (x, y) => ((x * 12.9898 + y * 78.233) % tau + tau) % tau; // a steady angle from a position

function flat(c, cam, at, r, n, phase = 0, squeeze = 1, lift = 0) {
  c.beginPath();
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i * tau) / n + phase;
    // `squeeze` folds the sheet about its own axis; `lift` raises the folding edge off the board.
    const q = cam.project(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r * squeeze, lift * (0.5 + 0.5 * Math.sin(a)));
    pts.push(q);
    c.lineTo(q.x, q.y);
  }
  c.closePath();
  return pts;
}

function mask(c, name, color, at, width, angle, alpha) {
  const img = tinted(name, color);
  if (!img || alpha <= 0) return;
  const h = (width * img.height) / img.width;
  c.save();
  c.globalAlpha *= alpha;
  c.translate(at.x, at.y);
  c.rotate(angle);
  c.drawImage(img, -width / 2, -h / 2, width, h);
  c.restore();
}

export class FoldFx {
  constructor(still = false) {
    this.still = still;
    this.seen = {}; // QA: how many of each moment have played since boot
    this.clear();
  }

  clear() {
    this.items = [];
    this.rise = null;
  }

  add(type, props) {
    this.items.push({ type, t: 0, life: LIFE[type], ...props });
    this.seen[type] = (this.seen[type] || 0) + 1;
    if (this.items.length > 48) this.items.shift();
  }

  consume(e, g) {
    switch (e.type) {
      case 'window':
        this.clear();
        break;
      case 'fold':
        // A fold carried into VIEWPORT stands up from the board. Any other comes out of the cut face.
        if (e.carried) {
          // The stairs stand beside the player, never on top of them.
          this.rise = { key: e.ally ?? RISE[e.shape], x: e.x - 58, y: e.y - 34, t: 0, dur: 1.35 };
          this.seen.rise = (this.seen.rise || 0) + 1;
        } else this.add('emerge', { x: e.x, y: e.y, shape: e.shape, finish: e.finish });
        break;
      case 'unfolded':
        for (const m of e.marks.length ? e.marks : [e]) this.add('trace', { x: m.x, y: m.y, shape: e.shape, finish: e.finish });
        if (e.shape === 'square' && e.marks.length) this.add('trace', { x: e.x, y: e.y, shape: e.shape, finish: e.finish });
        break;
      case 'foldKill':
        this.add('splash', { x: e.x, y: e.y, r: e.r || 16 });
        break;
      case 'foldBlock':
        this.add(e.reflect ? 'glint' : 'chip', { x: e.x, y: e.y });
        break;
      case 'guardBreak':
        this.add('torn', { x: e.x, y: e.y, color: '#fff9e8' });
        break;
      case 'hit':
        if (e.blocked && e.shield === 0) this.add('torn', { x: g.player.x, y: g.player.y, color: '#6aa9ff' });
        break;
      case 'recover':
        if ((e.by === 'hanji' || e.by === 'butterfly') && e.shield > 0) this.add('hanji', {});
        break;
      case 'pulse':
        if (e.echo) this.add('echo', { x: e.x, y: e.y, r: g.T.FOLD.RADIUS });
        break;
      default:
        break;
    }
  }

  advance(dt) {
    for (const it of this.items) it.t += dt;
    this.items = this.items.filter((it) => it.t < it.life);
    if (this.rise) this.rise.t += dt;
  }

  /** While the carried companion is getting up: what it is, how far up (0 flat … 1 standing). */
  riseState(g) {
    const r = this.rise,
      f = g.fold;
    if (!r || !f) return (this.rise = null);
    const k = this.still ? 1 : unit(r.t / r.dur);
    if (k >= 1) return (this.rise = null);
    return { key: r.key, k, up: smooth(unit((k - 0.18) / 0.6)), target: f.ally ?? f.birds[0] ?? g.player };
  }

  state() {
    return { live: this.items.map((it) => it.type), rise: this.rise?.key ?? null, seen: { ...this.seen } };
  }

  // Under the allies, the enemies and the player's line.
  drawUnder(c, cam, g) {
    const dark = g.windowName === 'viewport';
    for (const it of this.items) {
      if (!UNDER.has(it.type)) continue;
      const k = it.t / it.life,
        colors = paint[it.finish],
        n = SIDES[it.shape];
      c.save();
      if (it.type === 'emerge') {
        // The hole left in the page, then the cut face flipping up out of it.
        const open = this.still ? 0.5 : k;
        c.globalAlpha = 0.4 * (1 - k);
        c.setLineDash([4, 5]);
        c.strokeStyle = dark ? '#f3efe4' : '#22242e';
        c.lineWidth = 1.5;
        flat(c, cam, it, 30, n, Math.PI / 4);
        c.stroke();
        c.setLineDash([]);
        c.globalAlpha = 1 - k * k;
        const pts = flat(c, cam, it, 30 * (1 - 0.35 * open), n, Math.PI / 4, Math.cos(open * Math.PI * 0.9), 34 * Math.sin(open * Math.PI));
        c.fillStyle = colors[open < 0.5 ? 1 : 2];
        c.fill();
        c.strokeStyle = colors[3];
        c.stroke();
        texture(c, pts[0].x - 60, pts[0].y - 60, 120, 120, it.finish, 3);
      } else {
        // Unfolded: the sheet opens flat and torn at the edge, then only its creases stay on the board.
        const open = this.still ? 1 : smooth(unit(it.t / 0.45));
        const at = cam.project(it.x, it.y);
        const line = dark ? colors[1] : colors[2];
        c.globalAlpha = 0.5 * (1 - unit(it.t / 0.9));
        flat(c, cam, it, 14 + 16 * open, n, Math.PI / 4);
        c.fillStyle = colors[0];
        c.fill();
        mask(c, 'torn', line, at, 58 * at.s, turn(it.x, it.y), 0.7 * (1 - unit(it.t / 1.3)));
        c.globalAlpha = 0.5 * (1 - k) ** 1.3;
        c.strokeStyle = line;
        c.lineWidth = 1.3;
        const pts = flat(c, cam, it, 30, n, Math.PI / 4);
        c.stroke();
        c.setLineDash([3, 4]);
        c.beginPath();
        for (const q of pts) {
          c.moveTo(at.x, at.y);
          c.lineTo(q.x, q.y);
        }
        c.stroke();
      }
      c.restore();
    }
  }

  // Over the board: short marks, then the companion standing up.
  drawOver(c, cam, g, layer = null, clock = 0) {
    const dark = g.windowName === 'viewport';
    for (const it of this.items) {
      if (UNDER.has(it.type)) continue;
      const k = it.t / it.life,
        grow = this.still ? 1 : 0.7 + 0.3 * k;
      c.save();
      if (it.type === 'splash') {
        const at = cam.project(it.x, it.y);
        mask(c, 'splash', dark ? '#f3efe4' : '#1d1f2b', at, Math.max(46, it.r * 3.4) * at.s * grow, turn(it.x, it.y), 0.85 * (1 - k * k));
      } else if (it.type === 'torn' || it.type === 'chip') {
        const at = cam.project(it.x, it.y, 10);
        const chip = it.type === 'chip';
        mask(c, 'torn', it.color || (dark ? '#f3efe4' : '#3a3d4c'), at, (chip ? 30 : 92) * at.s * grow, turn(it.x, it.y), (chip ? 0.8 : 0.9) * (1 - k));
      } else if (it.type === 'glint') {
        // Gold foil flashes only here: a shot that really went back.
        const at = cam.project(it.x, it.y, 12),
          r = (this.still ? 20 : 30 * (1 - k) + 8) * at.s;
        c.globalAlpha = 1 - k;
        c.translate(at.x, at.y);
        c.beginPath();
        for (let i = 0; i < 8; i++) {
          const a = (i * tau) / 8,
            d = i % 2 ? r * 0.22 : r;
          c.lineTo(Math.cos(a) * d, Math.sin(a) * d);
        }
        c.closePath();
        c.fillStyle = '#fffbe3';
        c.fill();
        c.strokeStyle = '#ffc541';
        c.lineWidth = 2;
        c.stroke();
        texture(c, -r, -r, r * 2, r * 2, 'gold', 1);
      } else if (it.type === 'hanji') {
        // The shield that was really gained: a disc of hanji round the player.
        const p = g.player,
          at = cam.project(p.x, p.y, 8),
          r = (30 + (this.still ? 6 : 12 * k)) * at.s;
        const img = foldImage('hanji');
        c.globalAlpha = 0.8 * (1 - k);
        c.beginPath();
        c.arc(at.x, at.y, r, 0, tau);
        c.arc(at.x, at.y, r * 0.62, 0, tau, true);
        if (img) {
          c.save();
          c.clip('evenodd');
          c.drawImage(img, 120, 120, 220, 220, at.x - r, at.y - r, r * 2, r * 2);
          c.restore();
        }
        c.strokeStyle = '#fffcdf';
        c.lineWidth = 2;
        c.beginPath();
        c.arc(at.x, at.y, r, 0, tau);
        c.stroke();
      } else if (it.type === 'echo') {
        // The hologram's second pulse: a band of the prism sheet running out to the real radius.
        const img = foldImage('prism');
        const size = this.still ? 1 : unit(1 - (1 - k) ** 3);
        if (img) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          c.beginPath();
          for (const [r, back] of [[it.r * size, false], [Math.max(0, it.r * size - 16), true]]) {
            for (let i = 0; i <= 48; i++) {
              const a = ((back ? 48 - i : i) * tau) / 48;
              const q = cam.project(it.x + Math.cos(a) * r, it.y + Math.sin(a) * r);
              if (i) c.lineTo(q.x, q.y);
              else c.moveTo(q.x, q.y);
              x0 = Math.min(x0, q.x);
              y0 = Math.min(y0, q.y);
              x1 = Math.max(x1, q.x);
              y1 = Math.max(y1, q.y);
            }
            c.closePath();
          }
          c.clip('evenodd');
          c.globalAlpha = 0.9 * (1 - k);
          c.drawImage(img, x0, y0, x1 - x0, y1 - y0);
        }
      }
      c.restore();
    }
    this._rise(c, cam, g, layer, clock);
  }

  _rise(c, cam, g, layer, clock) {
    const s = this.riseState(g),
      r = this.rise;
    if (!s) return;
    const at = s.target,
      up = s.up;
    // Paper stairs fold out of the board first, carry the companion up, then lie back down.
    const steps = unit(s.k / 0.16) * (1 - unit((s.k - 0.7) / 0.3));
    const step = { x: r.x, y: r.y, press: 1 - smooth(unit(s.k / 0.3)), alpha: steps, yaw: -0.5 };
    if (!(layer?.propReady('stairs') && layer.drawProp(c, 'stairs', step)))
      foldSprite(c, cam, 'stairs', r, { alpha: steps, squash: 0.3 + 0.7 * (1 - step.press), still: true });
    // The flat silhouette of the 2D companion, then the model standing up out of it. Butterfly and dragon
    // look different in 2D and 3D: the tint is shared and the two are cross-faded.
    const stood =
      layer?.propReady(s.key) &&
      layer.drawProp(c, s.key, {
        x: at.x,
        y: at.y,
        z: 26 * steps * (1 - up),
        press: 1 - up,
        yaw: (s.key === 'butterfly' ? 0 : at.angle || 0) + (1 - up) * 2.4,
        alpha: unit(up * 1.7),
        flash: s.k < 0.3,
      });
    foldSprite(c, cam, s.key, at, {
      angle: at.angle || 0,
      t: clock,
      still: true,
      alpha: stood ? 1 - unit(up * 1.4) : s.key === 'plane' || s.key === 'wall' ? 1 - up : 1,
      squash: 0.32 + 0.68 * up,
    });
  }
}
