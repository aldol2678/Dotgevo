import { PALETTE, getElementHex } from './rng.js';

const TRACE_SECONDS = 0.36;
const HOLD_SECONDS = 0.04;
const FADE_SECONDS = 0.18;
const STROKE_SECONDS = TRACE_SECONDS + HOLD_SECONDS + FADE_SECONDS;

// The stage and the document mark use the same accepted contour, including its closing edge.
export function measureFaceOutline(points, color) {
  const xs = points.map(p => p.x);
  const ys = points.map(p => p.y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  const lengths = points.map((p, i) => {
    const next = points[(i + 1) % points.length];
    return Math.hypot(next.x - p.x, next.y - p.y);
  });
  return {
    points, color, lengths, perimeter: lengths.reduce((sum, length) => sum + length, 0),
    cx: (left + right) / 2, cy: (top + bottom) / 2,
    width: right - left, height: bottom - top,
  };
}

// Trace by distance so the pen crosses short and long edges at the same speed.
export function drawClosingStroke(ctx, face, age) {
  if (age < 0 || age >= STROKE_SECONDS) return;
  let remaining = face.perimeter * Math.min(1, age / TRACE_SECONDS);
  let tip = face.points[0];
  ctx.save();
  ctx.globalAlpha *= Math.min(1, (STROKE_SECONDS - age) / FADE_SECONDS);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(tip.x, tip.y);
  for (let i = 0; i < face.points.length; i++) {
    const a = face.points[i], b = face.points[(i + 1) % face.points.length];
    const length = face.lengths[i];
    if (remaining < length) {
      const k = remaining / length;
      tip = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
      ctx.lineTo(tip.x, tip.y);
      break;
    }
    ctx.lineTo(b.x, b.y);
    tip = b;
    remaining -= length;
  }
  const ink = face.color === 'none' ? PALETTE.pencil : getElementHex(face.color);
  ctx.strokeStyle = PALETTE.paper;
  ctx.lineWidth = 7;
  ctx.stroke();
  ctx.strokeStyle = ink;
  ctx.lineWidth = 3.5;
  ctx.stroke();
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(tip.x - 4.5, tip.y - 4.5, 9, 9);
  ctx.lineWidth = 2.5;
  ctx.strokeRect(tip.x - 4.5, tip.y - 4.5, 9, 9);
  ctx.restore();
}

function drawSheet(ctx, face, raised) {
  const scale = Math.min(27 / Math.max(1, face.width), 17 / Math.max(1, face.height));
  ctx.save();
  ctx.translate(18, 12);
  if (raised) ctx.transform(0.86, 0.16, -0.44, 0.62, 0, -2);
  ctx.scale(scale, scale);
  ctx.translate(-face.cx, -face.cy);
  ctx.lineWidth = 1.8 / scale;
  ctx.beginPath();
  face.points.forEach((p, i) => i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y));
  ctx.closePath();
  if (face.color !== 'none') {
    ctx.fillStyle = PALETTE.pencil;
    ctx.fill();
  }
  ctx.strokeStyle = face.color === 'none' ? '#665f53' : PALETTE.ink;
  ctx.stroke();
  ctx.restore();
}

// A monochrome, non-interactive title-bar mark. Redrawn only on a frame or first-face change.
export function drawEditorMark(canvas, frame, face) {
  const ctx = canvas?.getContext('2d');
  if (!ctx) return;
  ctx.save();
  ctx.scale(canvas.width / 36, canvas.height / 24);
  ctx.clearRect(0, 0, 36, 24);
  ctx.lineWidth = 1.8;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PALETTE.ink;
  ctx.fillStyle = PALETTE.ink;
  if (frame === 'terminal') {
    ctx.fillRect(5, 18, 25, 1);
    ctx.beginPath();
    ctx.arc(15, 12, 3.7, 0, Math.PI * 2);
    ctx.fill();
  } else if (frame === 'paint') {
    ctx.beginPath();
    ctx.moveTo(6, 17);
    ctx.lineTo(29, 6);
    ctx.stroke();
    ctx.fillStyle = PALETTE.paper;
    for (const [x, y] of [[6, 17], [29, 6]]) {
      ctx.fillRect(x - 2.4, y - 2.4, 4.8, 4.8);
      ctx.strokeRect(x - 2.4, y - 2.4, 4.8, 4.8);
    }
  } else if (frame === 'photoshop') {
    if (face) {
      drawSheet(ctx, face, false);
    } else {
      // Open registration corners leave space for the first accepted face.
      ctx.beginPath();
      ctx.moveTo(5, 14);
      ctx.lineTo(5, 4);
      ctx.lineTo(15, 4);
      ctx.moveTo(31, 10);
      ctx.lineTo(31, 20);
      ctx.lineTo(21, 20);
      ctx.stroke();
    }
  } else if (frame === 'blender') {
    // The sheet sits on a drafting plane. Empty runs only show the three viewport axes.
    ctx.strokeStyle = face ? PALETTE.pencil : PALETTE.ink;
    const x = face ? 4 : 16, y = face ? 17 : 14;
    const length = face ? 5 : 10;
    ctx.beginPath();
    ctx.moveTo(x, y - length);
    ctx.lineTo(x, y);
    ctx.lineTo(x + length, y + length * 0.35);
    ctx.moveTo(x, y);
    ctx.lineTo(x - length * 0.65, y + length * 0.55);
    ctx.stroke();
    if (face) drawSheet(ctx, face, true);
  }
  ctx.restore();
}
