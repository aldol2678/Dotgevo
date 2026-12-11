const ROOT = new URL('../assets/paper/', import.meta.url);
const art = new Map();

function image(name) {
  if (!art.has(name) && typeof Image !== 'undefined') {
    const element = new Image();
    element.src = new URL(name, ROOT).href;
    art.set(name, element);
  }
  const element = art.get(name);
  return element?.complete && element.naturalWidth > 0 ? element : null;
}

export function paperBitmap(ctx, name, x, y, w, h) {
  const sheet = image(name);
  if (!sheet) return false;
  ctx.drawImage(sheet, x, y, w, h);
  return true;
}

const FRAME_COUNT = 12;
const ATLAS_CELL = 96;
const timing = {
  dotToLine: [0, 0.42], crane: [1, 0.72], impact: [2, 0.36],
  eraserWarning: [3, 0], eraserImpact: [4, 0.48],
  inkPickup: [9, 0.48], paperHit: [10, 0.42],
  triangle: [0, 0.6, 4], quad: [1, 0.6, 4],
};

function paintFrame(ctx, name, frame, x, y, size, angle = 0) {
  const [row, , faceStart] = timing[name];
  const face = faceStart !== undefined;
  const sheet = image(face ? 'face-close.png' : 'paper-fx-02.png');
  if (!sheet) return false;
  const cell = face ? 160 : ATLAS_CELL;
  const sx = (face ? frame % 6 : frame) * cell;
  const sy = (face ? row * 2 + Math.floor(frame / 6) : row) * cell;
  ctx.save();
  ctx.translate(x, y);
  if (angle) ctx.rotate(angle);
  ctx.drawImage(sheet, sx, sy, cell, cell, -size / 2, -size / 2, size, size);
  ctx.restore();
  return true;
}

export class PaperEffects {
  constructor() {
    this.active = [];
    image('paper-fx-02.png');
  }

  add(name, x, y, size, angle = 0) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const [, duration, start = 0] = timing[name];
    this.active.push({ name, x, y, size, angle, age: duration * start / FRAME_COUNT, duration });
    if (this.active.length > 24) this.active.shift();
  }

  advance(dt) {
    for (const fx of this.active) fx.age += dt;
    this.active = this.active.filter(fx => fx.age < fx.duration);
  }

  clear() { this.active.length = 0; }

  draw(ctx) {
    for (const fx of this.active) {
      const frame = Math.min(FRAME_COUNT - 1, Math.floor(fx.age / fx.duration * FRAME_COUNT));
      paintFrame(ctx, fx.name, frame, fx.x, fx.y, fx.size, fx.angle);
    }
  }
}

export function paperEraserWarning(ctx, x, y, size, charge) {
  const frame = Math.max(0, Math.min(FRAME_COUNT - 1, Math.floor(charge * FRAME_COUNT)));
  return paintFrame(ctx, 'eraserWarning', frame, x, y, size);
}

function strip(ctx, sheet, sx, sy, from, to, scale) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < 1) return;
  const h = 24 * scale, period = 64 * scale;
  ctx.save();
  ctx.translate(from.x, from.y);
  ctx.rotate(Math.atan2(dy, dx));
  for (let x = 0; x < length; x += period) {
    const w = Math.min(period, length - x);
    ctx.drawImage(sheet, sx, sy, w / scale, 24, x, -h / 2, w, h);
  }
  ctx.restore();
}

export function paperAim(ctx, from, to, charge, scale = 0.62) {
  const sheet = image('spitter-aim.png');
  if (!sheet) return false;
  const frameX = 64 * Math.max(0, Math.min(7, Math.floor(charge * 8)));
  strip(ctx, sheet, frameX, 0, from, to, scale);
  ctx.save();
  ctx.translate(to.x, to.y);
  ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
  ctx.drawImage(sheet, frameX, 48, 24, 24, -17 * scale, -12 * scale, 24 * scale, 24 * scale);
  ctx.restore();
  return true;
}

/** The corners are the actual projected landing surface, in perimeter order. */
export function paperFoldGuide(ctx, corners, raised) {
  const sheet = image('platform-fold.png');
  if (!sheet) return;
  if (!raised) {
    for (let i = 0; i < corners.length; i++) {
      strip(ctx, sheet, 64, 0, corners[i], corners[(i + 1) % corners.length], 0.70);
    }
  }
  strip(ctx, sheet, raised ? 64 : 0, raised ? 24 : 0, corners[0], corners[1], 0.75);
}
