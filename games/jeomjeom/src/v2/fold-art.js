// The same folded facets sit flat on the painting and take height on the 3D board.
// No GPU dependency. Only a tiny paper swatch is sampled for each face.
import { paperBitmap } from '../paper-assets.js';
import { COPY } from './copy.js';
import { finishOf } from './folds.js';

const tau = Math.PI * 2;
const unit = (n) => Math.min(1, Math.max(0, n));
const paint = {
  gold: ['#fff5c5', '#ffc541', '#b46c12', '#734509'],
  wash: ['#cefcff', '#61c8ff', '#3667dc', '#153471'],
  hanji: ['#fffcdf', '#a2e0be', '#448372', '#204a47'],
  prism: ['#ffe1ff', '#d8a1ff', '#8058dd', '#49327e'],
  paper: ['#fff9e8', '#ffc99f', '#f26b43', '#783823'],
};

function polygon(c, points) {
  c.beginPath();
  for (const p of points) c.lineTo(p.x, p.y);
  c.closePath();
}

function texture(c, x, y, w, h, finish) {
  c.save();
  c.clip();
  c.globalAlpha *= 0.36;
  c.globalCompositeOperation = 'multiply';
  paperBitmap(c, finish === 'hanji' ? 'paper-quiet.webp' : 'paper-creased.webp', x, y, w, h);
  c.restore();
}

export function swatch(c, x, y, w, h, finish) {
  const colors = paint[finish];
  const g = c.createLinearGradient(x, y, x + w, y + h);
  for (const [i, index] of [2, 1, 0, 1, 2].entries()) g.addColorStop(i / 4, colors[index]);
  c.beginPath();
  c.roundRect(x, y, w, h, 3);
  c.fillStyle = g;
  c.fill();
  texture(c, x, y, w, h, finish);
}

export function foldSlot(c, g) {
  const f = g.fold,
    words = COPY.folds;
  const finish = finishOf(g);
  const name = f ? words.names[f.shape] : g.foldTimer ? words.charging : words.ready;
  const value = f ? (f.life - f.age).toFixed(1) : g.foldTimer.toFixed(1);
  c.save();
  c.fillStyle = '#171a23';
  c.fillRect(198, 36, 207, 25);
  swatch(c, 203, 41, 15, 15, finish);
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = paint[finish][1];
  c.font = '750 13px system-ui';
  c.fillText(name, 226, 48, 124);
  c.textAlign = 'right';
  c.fillStyle = '#f6f6fc';
  c.fillText(g.foldTimer ? value + 's' : words.help, 398, 48, 47);
  c.fillStyle = paint[finish][1];
  c.fillRect(198, 60, 207 * (f ? 1 - f.age / f.life : 1 - g.foldTimer / g.T.FOLD.COOLDOWN), 2);
  c.restore();
}

function ring(c, cam, at, r, alpha, color, weight, n = 56, phase = 0) {
  c.save();
  c.globalAlpha *= alpha;
  c.strokeStyle = color;
  c.lineWidth = weight;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const a = (i * tau) / n + phase;
    pts.push(cam.project(at.x + Math.cos(a) * r, at.y + Math.sin(a) * r));
  }
  polygon(c, pts);
  c.stroke();
  c.restore();
}

// Make a local folded mesh in board coordinates, then project each vertex.
function paperBird(c, cam, b, f, still) {
  const plane = f.shape === 'triangle',
    age = f.age;
  const colors = paint[f.finish],
    ca = Math.cos(b.angle),
    sa = Math.sin(b.angle);
  const scale = (plane ? 0.78 : 1.12) * (still ? 1 : unit(age * 5));
  const flap = still ? 0.4 : Math.sin(age * 10);
  const height = plane ? 19 : 28 + flap * 5;
  const pt = (u, v, h = 0) =>
    cam.project(b.x + scale * (u * ca - v * sa), b.y + scale * (u * sa + v * ca), height + h * scale);
  const center = cam.project(b.x, b.y);
  c.save();
  if (!still) {
    for (let j = 1; j < 7; j++) {
      const d = 22 + 6 * j,
        drift = 3 * Math.sin(f.age * 8 - j * 0.55);
      const q = cam.project(b.x - ca * d - sa * drift, b.y - sa * d + ca * drift, height);
      c.fillStyle = colors[2];
      c.save();
      c.globalAlpha *= (7 - j) * 0.12;
      c.translate(q.x, q.y);
      c.rotate(j * 0.7 + f.age * 2);
      c.fillRect(-2, -2, 4, 4);
      c.restore();
    }
  }
  c.fillStyle = '#18192b36';
  c.beginPath();
  c.ellipse(center.x, center.y + 6, 16 * scale, 6 * scale, b.angle, 0, tau);
  c.fill();
  c.lineJoin = 'round';
  c.strokeStyle = colors[3];
  c.lineWidth = 1.1;
  function face(ix, ...vertices) {
    const points = vertices.map((v) => pt(...v));
    polygon(c, points);
    c.fillStyle = colors[ix];
    c.fill();
    c.stroke();
    const p = pt(0, 0);
    texture(c, p.x - 48, p.y - 48, 96, 96, f.finish);
  }
  const tip = [32, 0, 3],
    ridge = [-12, 0, 7];
  if (plane) {
    face(1, tip, [-22, -18], ridge);
    face(2, tip, ridge, [-15, 5, -4]);
    face(0, tip, [-22, 18], [-9, 4, 2]);
    face(1, tip, [-9, 4, 2], ridge);
  } else {
    const tail = [-32, -5, 12],
      head = [20, -6, 20],
      breast = [9, 0, 2];
    face(1, tail, [-10, 6], breast);
    face(0, tail, [-6, -6, 8], breast);
    face(2, [-8, 2], breast, [-1, 7, -6]);
    face(1, [1, 0], head, breast);
    face(0, head, [14, -6, 18], [5, 0]);
    face(2, head, [18, -4, 16], [29, -2, 14]);
    for (const side of [-1, 1]) {
      const wing = [-11, side * (25 + 6 * flap), 9 + 17 * flap];
      face(side === 1 ? 1 : 0, wing, [7, 0, 6], [-4, side * 6, 8]);
      face(side === 1 ? 2 : 1, wing, [-4, side * 6, 8], [-16, side * 4, 0]);
    }
  }
  c.restore();
}

export function drawFolds(c, cam, g, still) {
  const f = g.fold;
  if (!f) return;
  const t = g.T.FOLD,
    colors = paint[f.finish],
    p = g.player;
  const ink = g.windowIndex === 1 ? colors[2] : colors[1];
  c.save();
  c.globalAlpha = unit((f.life - f.age) * 4);
  if (f.finish === 'wash') {
    c.setLineDash([3, 7]);
    ring(c, cam, p, f.radius, 0.54, ink, 2);
    c.setLineDash([]);
  }
  // The dotted contour is the actual range. The inner angular lines carry
  // the shape's motif and sit below the attack warnings.
  if (f.wave && f.age - f.wave.at < 0.48) {
    ring(c, cam, f.wave, f.radius, 0.58 * (1 - (f.age - f.wave.at) / 0.48), ink, 2);
  }
  if (!f.wave) {
    c.setLineDash([5, 7]);
    ring(c, cam, p, f.radius, 0.4, ink, 1.5);
    c.setLineDash([]);
  } else {
    const k = unit((f.age - f.wave.at) / 0.65);
    const sides = f.shape === 'triangle' ? 3 : f.shape === 'square' ? 4 : 60;
    if (k < 1)
      for (let i = 0; i < 3; i++) {
        const size = still ? 1 : unit(1 - (1 - k) ** 4 - i * 0.09);
        ring(c, cam, f.wave, f.radius * size, (1 - k) * 0.85, ink, 3 - i * 0.75, sides, Math.PI / 4);
      }
  }
  if (f.flash && f.age - f.flash.at < 0.24) {
    const a = f.flash,
      b = cam.project(a.tx, a.ty),
      from = cam.project(a.x, a.y);
    c.strokeStyle = colors[1];
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(from.x, from.y);
    c.lineTo(b.x, b.y);
    c.stroke();
  }
  if (f.shape === 'square' && f.guards) {
    ring(c, cam, p, t.WALL_R, 0.7, ink, 1.7);
    for (let i = 0; i < f.guards; i++) {
      const a = (tau * i) / 3 + (still ? 0 : f.age * 1.25);
      const pt = (off, r, z) => cam.project(p.x + Math.cos(a + off) * r, p.y + Math.sin(a + off) * r, z);
      for (const side of [1, -1]) {
        polygon(c, [pt(0, 75, 0), pt(side * 0.31, 65, 0), pt(side * 0.31, 48, 23), pt(0, 47, 31)]);
        c.fillStyle = colors[side === 1 ? 1 : 0];
        c.fill();
        c.strokeStyle = colors[3];
        c.stroke();
        const center = pt(0, 65, 12);
        texture(c, center.x - 44, center.y - 44, 88, 88, f.finish);
      }
    }
  }
  for (const bird of f.birds) if (f.shape !== 'triangle' || !bird.hits) paperBird(c, cam, bird, f, still);
  for (const e of g.entities)
    if (e.boundUntil > g.time) {
      const at = cam.project(e.x, e.y, 15 + (e.z || 0));
      c.fillStyle = ink;
      for (let i = -1; i <= 1; i++) c.fillRect(at.x + 5 * i - 1, at.y - e.r - 9, 2, i ? 5 : 8);
    }
  c.restore();
}
