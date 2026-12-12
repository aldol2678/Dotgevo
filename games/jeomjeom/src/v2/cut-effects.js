// Stage-specific cut marks. Time is the renderer clock, so a hit stop lets the
// material come apart while a pause freezes it. No dependency on gameplay RNG.
import { PALETTE, mulberry32 } from '../rng.js';

const TAU = Math.PI * 2;
const saturate = (n) => Math.min(1, Math.max(0, n));
const ease = (t) => 1 - (1 - saturate(t)) ** 3;
const colors = ['#e94529', '#2655d9', '#f8b42d', '#192338'];

function letters(e, rand) {
  const chars = Array.from(e.text);
  return chars
    .map((char, i) => {
      const offset = i - (chars.length - 1) / 2;
      return {
        char,
        offset,
        delay: i * 0.009,
        spin: (rand() - 0.5) * 6,
        vx: offset * 25 + (rand() - 0.5) * 80,
        vy: -155 - rand() * 210,
        color: e.kind === 'glyph' ? PALETTE.vermilion : i % 4 === 0 ? '#214ee6' : '#141a28',
      };
    })
    .filter((p) => p.char.trim());
}

function drawLetters(c, fx, age, still) {
  c.font = '600 15px ui-monospace, monospace';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const cell = c.measureText('M').width;
  for (const p of fx.parts) {
    const t = still ? 0 : Math.max(0, age - p.delay);
    c.save();
    c.translate(fx.x + p.offset * cell + p.vx * t, fx.y + 1 + t * (p.vy + 475 * t));
    c.rotate(p.spin * t);
    const scale = 1 + 0.38 * Math.sin(Math.min(1, t / 0.48) * Math.PI);
    c.scale(scale, scale);
    c.globalAlpha = still ? 1 - age / fx.life : saturate((0.78 - t) / 0.36);
    c.fillStyle = '#f8faff';
    c.fillRect(-cell * 0.59, -9, cell * 1.18, 18);
    c.fillStyle = p.color;
    c.fillText(p.char, 0, 0);
    c.restore();
  }
}

// Separate the thick radial body of an ink blast from the satellite droplets.
// Each lobe is stable across frames, including its bend and pigment.
function paint(e, rand) {
  const big = e.type === 'blast',
    r = big ? e.r : e.kind === 'brush' ? 70 : e.kind === 'pixel' ? 43 : 25;
  const count = big ? 32 : 7;
  const phase = rand() * TAU;
  return Array.from({ length: count }, (_, i) => ({
    angle: phase + (TAU * (i + rand() * 0.6)) / count,
    length: r * (0.4 + rand() * 0.58),
    width: (big ? 7 : 2) * (1 + rand() * 1.55),
    bend: (rand() - 0.5) * r * 0.3,
    color: big ? colors[Math.floor(i / 3) % colors.length] : PALETTE[e.color] || PALETTE.vermilion,
    speed: 2.6 + rand() * 1.9,
  }));
}

function drawPaint(c, fx, age, still) {
  const big = fx.type === 'blast';
  c.translate(fx.x, fx.y);
  const k = age / fx.life;
  const alpha = still ? 0.45 * (1 - k) : 0.92 * (1 - k) ** 1.6;
  for (const p of fx.parts) {
    const f = still ? 0.75 : ease(age * p.speed);
    const x = p.length * f,
      y = p.bend * f,
      w = p.width * (1 - 0.5 * k);
    c.save();
    c.rotate(p.angle);
    c.fillStyle = p.color;
    c.globalAlpha = alpha * 0.82;
    c.beginPath();
    c.moveTo(0, -w);
    c.bezierCurveTo(x * 0.46, -w * 1.7, x * 0.5, y + w * 0.4, x * 0.75, y - w * 0.28);
    c.quadraticCurveTo(x * 0.9, y - w * 0.55, x * 0.79, y + w * 0.28);
    c.bezierCurveTo(x * 0.59, y + w * 0.7, x * 0.4, w * 1.6, 0, w);
    c.fill();
    c.globalAlpha = alpha;
    c.beginPath();
    c.ellipse(x, y, w * 0.8, w * 0.56, 0, 0, TAU);
    c.fill();
    if (big) {
      c.beginPath();
      c.arc(x * 0.89, y + w, w * 0.23, 0, TAU);
      c.fill();
      c.fillStyle = '#fff8da';
      c.beginPath();
      c.ellipse(x - w * 0.24, y - w * 0.22, w * 0.23, w * 0.1, -0.3, 0, TAU);
      c.fill();
    }
    c.restore();
  }
}

// Split into eight blocks. The initial octants follow the original cube's
// elevation. Ballistic motion ends in a single damped bounce on the board.
function blocks(e, rand) {
  const size = e.r * 0.76;
  return Array.from({ length: 8 }, (_, i) => {
    const sx = i & 1 ? 1 : -1,
      sy = i & 2 ? 1 : -1,
      upper = i & 4;
    const z = (e.z || 0) + (upper ? size : 0);
    const vz = (upper ? 290 : 150) + rand() * 110;
    const land = (vz + Math.sqrt(vz * vz + 2 * 980 * z)) / 980;
    return {
      size,
      z,
      vz,
      land,
      sx,
      sy,
      vx: sx * (65 + rand() * 102),
      vy: sy * (45 + rand() * 107),
      spin: (rand() - 0.5) * 14,
      pitch: (rand() - 0.5) * 11,
    };
  });
}

export function blockPosition(fx, p, t) {
  const after = Math.max(0, t - p.land);
  const lift =
    after > 0 ? Math.max(0, after * (0.24 * (980 * p.land - p.vz) - 490 * after)) : p.z + t * (p.vz - 490 * t);
  const travel = Math.min(t, p.land) + 0.045 * ease(after / 0.15);
  const half = p.size / 2;
  return {
    x: fx.x + p.sx * half + p.vx * travel,
    y: fx.y + p.sy * half + p.vy * travel,
    z: half + Math.max(0, lift),
    angle: p.spin * travel,
    tilt: p.pitch * t * (1 - ease(after / 0.14)),
  };
}

// Consistent outward winding lets the projected triangle sign cull back faces.
const faces = [
  [0, 2, 3, 1],
  [4, 5, 7, 6],
  [0, 1, 5, 4],
  [2, 6, 7, 3],
  [0, 4, 6, 2],
  [1, 3, 7, 5],
];
function drawBlock(c, cam, q, half) {
  const ca = Math.cos(q.angle),
    sa = Math.sin(q.angle),
    ct = Math.cos(q.tilt),
    st = Math.sin(q.tilt);
  const pts = [];
  for (let i = 0; i < 8; i++) {
    const x = i & 1 ? half : -half,
      y = i & 2 ? half : -half,
      z = i & 4 ? half : -half;
    const ys = y * ct - z * st;
    pts.push(cam.project(q.x + x * ca - ys * sa, q.y + x * sa + ys * ca, q.z + y * st + z * ct));
  }
  c.lineWidth = 0.8;
  c.strokeStyle = '#ebbb65';
  for (const [i, j, k, l] of faces) {
    const a = pts[i],
      b = pts[j],
      d = pts[k],
      f = pts[l];
    if ((b.x - a.x) * (d.y - a.y) - (b.y - a.y) * (d.x - a.x) <= 0) continue;
    c.fillStyle = i === 4 ? '#fff7d1' : i === 1 || j === 4 ? '#efa340' : i === 0 && j === 2 ? '#925728' : '#b8b5a9';
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.lineTo(d.x, d.y);
    c.lineTo(f.x, f.y);
    c.closePath();
    c.fill();
    c.stroke();
  }
}

function drawBlocks(c, cam, fx, age, still) {
  const poses = fx.parts.map((p) => blockPosition(fx, p, still ? 0.04 : age));
  const half = fx.parts[0].size / 2;
  const opacity = still ? 1 - age / fx.life : saturate((fx.life - age) / 0.32);
  c.globalAlpha = opacity * 0.55;
  c.fillStyle = '#0e0c0b';
  for (const q of poses) {
    const ground = cam.project(q.x, q.y);
    c.beginPath();
    c.ellipse(ground.x, ground.y, half * ground.s * 1.3, half * ground.s * 0.7, 0, 0, TAU);
    c.fill();
  }
  c.globalAlpha = opacity;
  poses.sort((a, b) => a.y - b.y || a.z - b.z);
  for (const q of poses) drawBlock(c, cam, q, half);
}

export class CutEffects {
  constructor(still = false) {
    this.still = still;
    this.clear();
  }
  clear() {
    this.items = [];
  }
  add(e, stage, clock) {
    const big = e.type === 'blast';
    let make, life;
    if (stage === 'txt' && e.text) {
      make = letters;
      life = 1;
    } else if (stage === 'paint' && (big || ['pixel', 'brush', 'paint'].includes(e.kind))) {
      make = paint;
      life = big ? 1.55 : 0.88;
    } else if (stage === 'viewport' && e.kind === 'cube') {
      make = blocks;
      life = 1.22;
    } else return false;
    // Cap simultaneous cut marks during scroll clears and chain reactions.
    if (this.items.length >= 24) this.items.shift();
    const rand = mulberry32(e.id ?? Math.round(e.x * 31 + e.y * 17));
    this.items.push({
      x: e.x,
      y: e.y,
      type: e.type,
      make,
      parts: make(e, rand),
      start: clock,
      life: this.still ? 0.32 : life,
    });
    return true;
  }
  draw(c, cam, clock) {
    if (!this.items.length) return;
    this.items = this.items.filter((fx) => clock - fx.start < fx.life);
    for (const fx of this.items) {
      c.save();
      const age = clock - fx.start;
      if (fx.make === letters) drawLetters(c, fx, age, this.still);
      else if (fx.make === blocks) drawBlocks(c, cam, fx, age, this.still);
      else drawPaint(c, fx, age, this.still);
      c.restore();
    }
  }
}
