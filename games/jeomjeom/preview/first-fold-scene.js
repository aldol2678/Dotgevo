import { PALETTE, getElementHex, drawDropShape } from '../src/rng.js';
import { OPENING_SECONDS, LIFT_SECONDS, drawOpening, drawFirstLine, drawFirstTriangle, makeFlap, drawFlap,
  fitImprint } from '../src/paper-motion.js';

const segments = ['ready', 'opening', 'dot', 'line', 'plane', 'result'];
export const phaseLabels = ['Solid', 'Solid', 'Dot', 'Line', 'Plane', 'Plane'];

function distance(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }

function trace(ctx, points, close = false) {
  if (!points.length) return;
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (const p of points.slice(1)) ctx.lineTo(p.x, p.y);
  if (close) ctx.closePath();
}

function contains(points, target) {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if ((a.y > target.y) !== (b.y > target.y) && target.x < (b.x - a.x) * (target.y - a.y) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

function polygonArea(points) {
  return Math.abs(points.reduce((sum, a, i) => {
    const b = points[(i + 1) % points.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0)) / 2;
}
const texels = Array.from({ length: 850 }, (_, i) => ({
  u: ((i * 173 + 17) % 853) / 853,
  v: ((i * 281 + 29) % 857) / 857,
  length: i % 5 + 1,
  tilt: i % 3 - 1,
}));

export class FirstFoldScene {
  constructor(width, height, reduced = false) {
    this.w = width;
    this.h = height;
    this.reduced = reduced;
    this.sound = () => {};
    this.imprint = null;
    this.reset();
  }
  point(u, v) { return { x: u * this.w, y: v * this.h }; }
  get phaseIndex() { return segments.indexOf(this.phase); }
  reset() {
    this.phase = 'ready';
    this.age = 0;
    this.elapsed = 0;
    this.eye = this.point(0.5, 0.52);
    this.keys = { x: 0, y: 0 };
    this.direction = { x: 0, y: 0 };
    this.target = null;
    this.walk = [];
    this.stroke = [];
    this.drawing = false;
    this.picked = [];
    this.faces = [];
    this.marks = [];
    this.node = 0;
    this.circuitPath = [];
    this.lineFrom = [];
    this.flap = null;
    this.liftAt = 0;
    this.message = '';
    this.messageTime = 0;
    this.color = 'vermilion';
    this.ink = [
        [0.66, 0.56, 'vermilion'],
        [0.72, 0.36, 'cobalt'],
        [0.45, 0.32, 'ochre'],
        [0.34, 0.55, 'vermilion']
      ]
      .map(([u, v, color]) => ({ ...this.point(u, v), color }));
    this.nodes = [this.point(0.32, 0.58), this.point(0.69, 0.39)];
    this.demo = false;
    this.demoLoop = null;
  }
  start(direction = { x: 0, y: 0 }, demo = false) {
    this.reset();
    this.direction = direction;
    this.demo = demo;
    this.phase = this.reduced ? 'dot' : 'opening';
    this.sound('unfold');
  }
  setPhase(phase) {
    this.phase = phase;
    this.age = 0;
    this.target = null;
    this.walk = [];
    if (phase === 'plane') {
      this.eye = this.point(0.43, 0.64);
      this.marks = [{ ...this.point(0.48, 0.47), color: this.color }];
    }
  }
  aim(p) {
    if (this.phase === 'ready') {
      this.start({ x: Math.sign(p.x - this.w / 2), y: Math.sign(p.y - this.h / 2) });
    }
    if (['opening', 'dot', 'line'].includes(this.phase)) this.target = p;
  }
  beginStroke(p) {
    if (this.phase !== 'plane') return;
    this.eye = { ...p };
    this.stroke = [{ ...p }];
    this.drawing = true;
    this.message = '';
    this.messageTime = 0;
  }
  strokeTo(p) {
    if (!this.drawing) return;
    this.eye = { ...p };
    if (distance(this.stroke[this.stroke.length - 1], p) > 2) this.stroke.push({ ...p });
    if (this.stroke.length > 8 && distance(this.stroke[0], p) < 9 && polygonArea(this.stroke) > 900) this
      .endStroke();
  }
  endStroke() {
    if (!this.drawing) return;
    this.drawing = false;
    const p = this.stroke;
    this.stroke = [];
    if (p.length < 3 || distance(p[0], p[p.length - 1]) > 23 || polygonArea(p) < 900) {
      this.message = 'Bring the line back to where you started';
      this.messageTime = 1.8;
      return;
    }
    const caught = this.marks.filter(m => contains(p, m));
    if (!caught.length) {
      this.message = 'Try enclosing an ink dot this time';
      this.messageTime = 1.8;
      return;
    }
    const color = caught[0].color;
    this.faces.push({ points: p, color, at: this.elapsed, count: caught.length });
    this.flap = makeFlap(p, color);
    this.liftAt = this.elapsed;
    this.sound('close');
    if (this.faces.length === 1) {
      this.imprint = fitImprint(p, color);
      this.marks = [
          [0.24, 0.53, 'ochre'],
          [0.66, 0.39, 'cobalt'],
          [0.76, 0.55, 'cobalt']
        ]
        .map(([u, v, c]) => ({ ...this.point(u, v), color: c }));
    } else {
      this.marks = this.marks.filter(m => !caught.includes(m));
      this.setPhase('result');
    }
  }
  instruction() {
    if (this.messageTime > 0) return this.message;
    if (this.phase === 'ready') return 'Tap the paper or press an arrow key to unfold it';
    if (this.phase === 'opening') return 'The dot moves in the direction you press';
    if (this.phase === 'dot') return `Follow the drops · ${this.picked.length}/4`;
    if (this.phase === 'line') return this.node ? 'Now draw the line to the − terminal' : 'Touch the + terminal first';
    if (this.phase === 'result') {
      const count = this.faces[1].count;
      return `Your second loop caught ${count} ${count === 1 ? 'dot' : 'dots'}`;
    }
    return this.faces.length ? 'One dot nearby, two farther away. How many can you enclose?' : 'Draw around a dot and close the loop where you started';
  }
  advanceDemo(dt) {
    if (this.phase === 'opening') this.target = this.ink[0];
    if (this.phase === 'dot' && this.age > 0.3) this.target = this.ink.find(d => !d.gone);
    if (this.phase === 'line' && this.age > 0.5 && this.node < 2) this.target = this.nodes[this.node];
    if (this.phase !== 'plane' || this.age < 0.9) return;
    if (!this.demoLoop && (this.faces.length === 0 || this.elapsed - this.liftAt > 1.3)) {
      const second = this.faces.length > 0;
      this.demoLoop = {
        p: 0,
        center: this.point(second ? 0.71 : 0.48, 0.47),
        rx: this.w * (second ? 0.129 : 0.104),
        ry: this.h * (second ? 0.174 : 0.15)
      };
      const d = this.demoLoop;
      this.beginStroke({ x: d.center.x + d.rx, y: d.center.y });
    }
    if (!this.demoLoop) return;
    const d = this.demoLoop;
    d.p = Math.min(1, d.p + dt / (this.faces.length ? 2.45 : 2.15));
    const angle = d.p * Math.PI * 2;
    const wobble = 1 + 0.09 * Math.sin(3 * angle);
    this.strokeTo({ x: d.center.x + Math.cos(angle) * d.rx * wobble, y: d.center.y + Math.sin(angle) * d.ry *
        wobble });
    if (d.p === 1 || !this.drawing) { this.endStroke();
      this.demoLoop = null; }
  }
  update(dt) {
    if (this.phase === 'ready') return;
    this.age += dt;
    this.elapsed += dt;
    this.messageTime = Math.max(0, this.messageTime - dt);
    if (this.demo) this.advanceDemo(dt);
    if (this.phase === 'result') return;
    let { x: dx, y: dy } = this.keys;
    let step = Math.min(this.w, this.h) * (this.demo ? 0.315 : 0.48) * dt;
    if ((dx || dy) && !this.demo) this.target = null;
    if (this.target) {
      dx = this.target.x - this.eye.x;
      dy = this.target.y - this.eye.y;
      const remaining = Math.hypot(dx, dy);
      step = Math.min(remaining, step);
      if (remaining < 1) this.target = null;
    }
    const len = Math.hypot(dx, dy);
    if (len > 0.001) {
      this.eye = {
        x: Math.max(8, Math.min(this.w - 8, this.eye.x + dx / len * step)),
        y: Math.max(8, Math.min(this.h - 8, this.eye.y + dy / len * step))
      };
      if (this.drawing) this.strokeTo(this.eye);
      if (!this.walk.length || distance(this.walk[this.walk.length - 1], this.eye) > 4) this.walk.push({ ...this
        .eye });
      if (this.walk.length > 20) this.walk.shift();
    }
    if (this.phase === 'opening') {
      if (this.age >= OPENING_SECONDS) this.setPhase('dot');
      else return;
    }
    if (this.phase === 'dot') {
      for (const d of this.ink) {
        if (!d.gone && distance(d, this.eye) < 20) {
          d.gone = true;
          this.picked.push(d);
          this.color = d.color;
          this.sound('drop', this.picked.length);
        }
      }
      if (this.picked.length === this.ink.length) { this.lineFrom = this.picked.slice();
        this.setPhase('line');
        this.sound('line'); }
    } else if (this.phase === 'line') {
      if (this.node === 1 && distance(this.circuitPath[this.circuitPath.length - 1], this.eye) > 5) this
        .circuitPath.push({ ...this.eye });
      if (this.node < 2 && distance(this.nodes[this.node], this.eye) < 20) {
        this.node++;
        this.sound('contact', this.node);
        if (this.node === 1) this.circuitPath = [{ ...this.eye }];
        if (this.node === 2) { this.contactAt = this.elapsed;
          this.target = null; }
      }
      if (this.node === 2 && this.elapsed - this.contactAt >= 0.55) this.setPhase('plane');
    }
  }
  render(ctx) {
    const w = this.w,
      h = this.h;
    ctx.save();
    ctx.fillStyle = '#f5efe3';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = 'rgba(119,99,70,.13)';
    ctx.lineWidth = 0.7;
    ctx.beginPath();
    for (const t of texels) { const x = t.u * w,
        y = t.v * h;
      ctx.moveTo(x, y);
      ctx.lineTo(x + t.length, y + t.tilt); }
    ctx.stroke();
    const plane = this.phase === 'plane' || this.phase === 'result';
    const lined = plane || this.phase === 'line';
    if (lined) {
      ctx.strokeStyle = 'rgba(75,103,105,.16)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (let y = 20; y < h; y += 26) { ctx.moveTo(0, y);
        ctx.lineTo(w, y); }
      if (plane)
        for (let x = 20; x < w; x += 26) { ctx.moveTo(x, 0);
          ctx.lineTo(x, h); }
      ctx.stroke();
    }
    // A printer's registration mark at each corner frames the sheet.
    ctx.strokeStyle = '#a19a85';
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    for (const x of [18, w - 18])
      for (const y of [18, h - 18]) {
        ctx.moveTo(x - 5, y);
        ctx.lineTo(x + 5, y);
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
      }
    ctx.stroke();
    if (this.phase === 'ready' || this.phase === 'opening') {
      const center = { ...this.point(0.5, 0.49), scale: Math.min(1.6, w / 415, h / 295) };
      drawOpening(ctx, center, this.eye, this.phase === 'ready' ? 0 : Math.min(1, this.age / OPENING_SECONDS),
        this.direction, this.imprint);
    }
    if (this.phase === 'dot' || this.phase === 'opening') {
      ctx.save();
      ctx.globalAlpha = this.phase === 'opening' ? Math.max(0, Math.min(1, (this.age - .4) / .9)) : 1;
      for (const d of this.ink)
        if (!d.gone) {
          ctx.beginPath();
          ctx.arc(d.x, d.y, 13, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(73,62,48,.22)';
          ctx.stroke();
          drawDropShape(ctx, d.x, d.y, 6.4, d.color);
        }
      if (this.phase === 'dot') this.drawEye(ctx);
      ctx.restore();
    }
    if (this.phase === 'line') {
      if (this.circuitPath.length > 1) {
        trace(ctx, this.circuitPath);
        ctx.lineWidth = 2;
        ctx.strokeStyle = getElementHex(this.color);
        ctx.stroke();
      }
      for (const [i, p] of this.nodes.entries()) {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.strokeStyle = i <= this.node ? PALETTE.ink : '#9c9687';
        ctx.fillStyle = i < this.node ? getElementHex(this.color) : '#faf5e9';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-12, -12, 24, 24);
        ctx.strokeRect(-12, -12, 24, 24);
        ctx.strokeStyle = i < this.node ? '#fff6e3' : PALETTE.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(-5, 0);
        ctx.lineTo(5, 0);
        if (i === 0) { ctx.moveTo(0, -5);
          ctx.lineTo(0, 5); } ctx.stroke();
        ctx.restore();
      }
      const angle = -0.17,
        len = Math.min(49, w * .08);
      ctx.save();
      ctx.translate(this.eye.x, this.eye.y);
      ctx.rotate(angle);
      ctx.beginPath();
      ctx.moveTo(-len, 0);
      ctx.lineTo(len, 0);
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      ctx.strokeStyle = PALETTE.ink;
      ctx.stroke();
      drawDropShape(ctx, len, 0, 3.6, this.color);
      ctx.restore();
      if (!this.reduced) drawFirstLine(ctx, this.lineFrom, { ...this.eye, angle, halfLen: len }, this.age / 0.45);
    }
    if (plane) {
      for (const f of this.faces) {
        trace(ctx, f.points, true);
        ctx.fillStyle = getElementHex(f.color);
        ctx.save();
        ctx.globalAlpha = 0.17 + 0.37 * Math.max(0, 1 - (this.elapsed - f.at) / 1.4);
        ctx.fill();
        ctx.restore();
        ctx.strokeStyle = getElementHex(f.color);
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
      if (!this.reduced) drawFlap(ctx, this.flap, (this.elapsed - this.liftAt) / LIFT_SECONDS);
      for (const m of this.marks) {
        ctx.beginPath();
        ctx.arc(m.x, m.y, 15, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(56,51,42,.29)';
        ctx.lineWidth = 1;
        ctx.stroke();
        drawDropShape(ctx, m.x, m.y, 7, m.color);
      }
      if (this.stroke.length) {
        trace(ctx, this.stroke);
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.stroke();
        const anchor = this.stroke[0];
        ctx.beginPath();
        ctx.arc(anchor.x, anchor.y, 9, 0, Math.PI * 2);
        ctx.setLineDash([2, 3]);
        ctx.strokeStyle = '#c55a3b';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      if (this.phase === 'plane') {
        const verts = Array.from({ length: 3 }, (_, i) => ({ x: this.eye.x + Math.cos(-Math.PI / 2 + i * Math.PI *
            2 / 3) * 10, y: this.eye.y + Math.sin(-Math.PI / 2 + i * Math.PI * 2 / 3) * 10 }));
        trace(ctx, verts, true);
        ctx.fillStyle = '#f6ecd5';
        ctx.fill();
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 2;
        ctx.stroke();
        if (!this.reduced) drawFirstTriangle(ctx, { ...this.eye, angle: -Math.PI / 2 }, 10, this.color, this.age /
          .48);
      }
    }
    ctx.restore();
  }
  drawEye(ctx) {
    if (this.walk.length > 1) { trace(ctx, this.walk);
      ctx.lineWidth = 1.8;
      ctx.strokeStyle = 'rgba(79,69,51,.34)';
      ctx.stroke(); }
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(this.eye.x, this.eye.y, 8.5, 0, Math.PI * 2);
    ctx.fill();
    drawDropShape(ctx, this.eye.x + 1, this.eye.y - 1, 2.1, 'vermilion');
  }
}
