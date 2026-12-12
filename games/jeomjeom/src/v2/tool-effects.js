// Visuals use simulation time. Never consume the seeded gameplay RNG.
import { PALETTE, clamp } from '../rng.js';

const unit = (x) => clamp(x, 0, 1);
const pigment = (e) => PALETTE[e.color] || PALETTE.vermilion;

function oval(c, x, y, rx, ry, angle, color) {
  c.beginPath();
  c.ellipse(x, y, rx, ry, angle, 0, Math.PI * 2);
  c.fillStyle = color;
  c.fill();
}

export function brushPose(e, g, still) {
  const target = Math.atan2(g.player.x - e.x, e.y - g.player.y);
  const charge = g.buffs.eye > 0 || g.buffs.freeze > 0 ? 0 : unit(1 - e.fireIn / 0.65);
  const swing = still ? 0 : Math.sin(g.windowTime * 2 + e.id) * 0.37;
  // Steady the tip before release, then let it swing back without a one-frame flip.
  const recovery = unit((g.WT.BRUSH_FIRE_S - e.fireIn) / 0.32);
  const angle = target + swing * (1 - charge) * recovery;
  return { angle, charge };
}

// Called in the brush's local frame, bristles pointing up.
export function brushCue(c, e, g, pose) {
  if (!pose.charge) return;
  c.save();
  const k = pose.charge;
  c.strokeStyle = pigment(e);
  c.lineWidth = 2;
  c.globalAlpha = 0.35 + 0.65 * k;
  for (let j = 0; j < g.WT.PAINT_FAN; j++) {
    c.save();
    c.rotate((j - (g.WT.PAINT_FAN - 1) / 2) * 0.22);
    c.beginPath();
    c.moveTo(0, -36);
    c.lineTo(0, -40 - 16 * k);
    c.stroke();
    c.restore();
  }
  c.restore();
}

export function wetDrop(c, e) {
  c.rotate(Math.atan2(e.vy, e.vx));
  c.fillStyle = pigment(e);
  c.beginPath();
  c.moveTo(-15, 0);
  c.lineTo(-2, -5);
  c.lineTo(-2, 5);
  c.fill();
  oval(c, 0, 0, e.r + 1, e.r + 1, 0, pigment(e));
  c.strokeStyle = '#251c26';
  c.lineWidth = 1.3;
  c.stroke();
  oval(c, 1, -2, 2, 1.2, -0.3, '#fff');
}

function splash(c, event, age, still) {
  const fade = unit(1 - age / 2.2);
  const progress = still ? 1 : 1 - (1 - unit(age / 0.32)) ** 3;
  c.save();
  c.translate(event.x, event.y);
  c.rotate(event.angle);
  c.globalAlpha = 0.48 * fade;
  const color = pigment(event);
  for (let j = 0; j < 16; j++) {
    const a = Math.sin(j * 7.37) * 1.24;
    const d = (22 + ((j * 37) % 63)) * progress;
    const size = 2 + ((j * 13) % 5);
    oval(c, Math.cos(a) * d, Math.sin(a) * d, size * (1.3 + 0.8 * (1 - progress)), size * 0.67, a, color);
  }
  c.globalAlpha = 0.29 * fade;
  for (let j = 0; j < 5; j++)
    oval(c, 9 + j * 4, Math.sin(j * 7) * 9, (14 + j * 4) * progress, 9, j * 0.32 - 0.64, color);
  c.restore();
}

export class ToolEffects {
  constructor() {
    this.clear();
  }
  clear() {
    this.strokes = new Map();
    this.splats = [];
    this.rub = null;
  }
  consume(e) {
    if (e.type === 'window') this.clear();
    if (e.type === 'paintFan') this.splats.push(e);
    if (e.type === 'rub') this.rub = e;
  }
  paint(c, g, still) {
    const now = g.time;
    for (const e of g.entities) {
      if (e.kind !== 'brush' || e.dead || g.buffs.freeze > 0) continue;
      const { angle } = brushPose(e, g, still);
      const x = e.x + Math.sin(angle) * 26,
        y = e.y - Math.cos(angle) * 26;
      let stroke = this.strokes.get(e.id);
      if (!stroke) {
        stroke = { color: pigment(e), points: [] };
        this.strokes.set(e.id, stroke);
      }
      const last = stroke.points.at(-1);
      if (!last || now - last.t >= 1 / 40) stroke.points.push({ x, y, t: now });
    }
    c.save();
    c.lineCap = 'round';
    for (const [id, stroke] of this.strokes) {
      const pts = stroke.points;
      while (pts.length && now - pts[0].t > 1.65) pts.shift();
      if (!pts.length) {
        this.strokes.delete(id);
        continue;
      }
      c.strokeStyle = stroke.color;
      for (let j = 1; j < pts.length; j++) {
        const a = pts[j - 1],
          b = pts[j];
        if (b.t - a.t > 0.15 || Math.hypot(a.x - b.x, a.y - b.y) > 40) continue;
        const fade = 1 - (now - b.t) / 1.65;
        c.globalAlpha = 0.16 * fade;
        c.lineWidth = 8 + 6 * fade;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
        c.globalAlpha = 0.36 * fade;
        c.lineWidth = 1.6;
        c.beginPath();
        for (const offset of [-5, 1, 4]) {
          c.moveTo(a.x + offset, a.y);
          c.lineTo(b.x + offset, b.y);
        }
        c.stroke();
      }
    }
    this.splats = this.splats.filter((e) => now - e.t < 2.2);
    for (const e of this.splats) splash(c, e, now - e.t, still);
    c.restore();
  }
}

// The hit check is distance to a segment, including the two round caps.
// Project in board space before painting, so the far end narrows with the grid.
export function capsule(line, width, fraction = 1) {
  const { x1, y1, x2, y2 } = line;
  const dx = x2 - x1,
    dy = y2 - y1,
    angle = Math.atan2(dy, dx);
  const points = [];
  for (const end of [1, 0])
    for (let i = 0; i <= 12; i++) {
      const a = angle + Math.PI * (i / 12 + (end ? -0.5 : 0.5));
      points.push({
        x: x1 + dx * fraction * end + (Math.cos(a) * width) / 2,
        y: y1 + dy * fraction * end + (Math.sin(a) * width) / 2,
      });
    }
  return points;
}

function polygon(c, cam, pts) {
  c.beginPath();
  for (const q of pts) {
    const p = cam.project(q.x, q.y);
    c.lineTo(p.x, p.y);
  }
  c.closePath();
}

// Cache the 2 × 2 transparency tile instead of redrawing the whole grid every frame.
const grids = new WeakMap();
function transparencyGrid(c) {
  if (!grids.has(c)) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 24;
    const t = tile.getContext('2d');
    t.fillStyle = '#e9e6df';
    t.fillRect(0, 0, 24, 24);
    t.fillStyle = '#b7b6b9';
    t.fillRect(0, 0, 12, 12);
    t.fillRect(12, 12, 12, 12);
    grids.set(c, c.createPattern(tile, 'repeat'));
  }
  return grids.get(c);
}

export function eraseBand(c, cam, g, line, phase, k, still) {
  const a = g.arena,
    w = g.WT.RUB_W;
  const warning = phase === 'warning',
    active = phase === 'active';
  c.save();
  polygon(c, cam, [a, { x: a.x + a.w, y: a.y }, { x: a.x + a.w, y: a.y + a.h }, { x: a.x, y: a.y + a.h }]);
  c.clip();
  const band = capsule(line, w);
  polygon(c, cam, band);
  if (warning || active) {
    c.fillStyle = warning ? '#ff532f33' : '#ff512fb0';
    c.fill();
    c.strokeStyle = warning ? '#ff9066' : '#ff452f';
    c.lineWidth = active ? 4 : 2.5;
    if (warning) c.setLineDash([9, 5]);
    c.stroke();
    c.setLineDash([]);
  }
  if (warning) {
    polygon(c, cam, capsule(line, w, k));
    c.fillStyle = '#ff532f55';
    c.fill();
    c.restore();
    return;
  }
  const progress = active && !still ? unit(k * 1.6) : 1;
  const opacity = active ? 1 : 0.34 * (1 - k);
  c.save();
  c.globalAlpha = opacity;
  polygon(c, cam, capsule(line, w - 5, progress));
  c.clip();
  c.fillStyle = transparencyGrid(c);
  c.fill();
  c.restore();
  const dx = line.x2 - line.x1,
    dy = line.y2 - line.y1,
    len = Math.hypot(dx, dy) || 1;
  if (active && !still && progress < 1) {
    polygon(c, cam, capsule(line, w - 8, progress));
    c.strokeStyle = '#fff';
    c.lineWidth = 2;
    c.stroke();
  }
  if (!still)
    for (let i = 1; i <= 44; i++) {
      const u = i / 45;
      if (u > progress) break;
      const jump = active ? unit((progress - u) * 3) : 1;
      const normal = (i % 2 ? 1 : -1) * (w * 0.44 + jump * (6 + ((i * 17) % 21)));
      const p = cam.project(
        line.x1 + dx * u - (normal * dy) / len,
        line.y1 + dy * u + (normal * dx) / len,
        Math.sin(Math.PI * jump) * 21,
      );
      c.globalAlpha = opacity;
      oval(c, p.x, p.y, (3 + (i % 5)) * p.s, 2.3 * p.s, i + jump * 4, i % 3 ? '#f5eee4' : '#fc9d9d');
    }
  c.restore();
}
