// Screen-space projection of a single scored strip. These drawings never advance a run.
import { PALETTE, getElementHex } from './rng.js';

export const OPENING_SECONDS = 1.86;
export const LIFT_SECONDS = 0.74;

function ramp(a, b, t) {
  const u = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

function mix(a, b, t) { return a + (b - a) * t; }

function path(ctx, points, closed = true) {
  ctx.beginPath();
  points.forEach(({ x, y }, i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y));
  if (closed) ctx.closePath();
}

function dot(ctx, x, y, radius, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.fill();
}

function line(ctx, a, b) {
  path(ctx, [a, b], false);
  ctx.stroke();
}

// Sample deterministic fibres in material coordinates, so the grain folds with the paper.
const fibres = (() => {
  let seed = 3031;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return Array.from({ length: 90 }, () => ({
    u: sample(),
    v: sample(),
    w: (1 + sample() * 3) / 290,
    h: (sample() - 0.5) / 110,
  }));
})();

export function fitImprint(points, color) {
  if (!points || points.length < 3) return null;
  const xs = points.map(p => p.x),
    ys = points.map(p => p.y);
  const left = Math.min(...xs),
    top = Math.min(...ys);
  const w = Math.max(...xs) - left,
    h = Math.max(...ys) - top;
  const scale = 0.7 / Math.max(1, w, h);
  return {
    color,
    points: points.map(p => ({
      u: 0.5 + (p.x - left - w / 2) * scale,
      v: 0.5 + (p.y - top - h / 2) * scale,
    }))
  };
}

/** Fold the stair around the live eye, including the ready frame before the first input. */
export function drawOpening(ctx, layout, eye, progress, direction = { x: 0, y: 0 }, imprint = null) {
  const t = Math.max(0, Math.min(1, progress));
  const unfold = ramp(0.045, 0.49, t);
  const edge = ramp(0.39, 0.73, t);
  const point = ramp(0.71, 0.99, t);
  const theta = (1 - unfold) * Math.PI / 2;
  const lift = Math.sin(Math.PI * ramp(0, 0.47, t));
  const lean = lift * 0.115 * direction.x;
  const flatten = 1 - edge;
  const stretch = 1 - point;
  const objectScale = layout.scale ?? 1;
  const rise = 76 * Math.sin(theta);
  const span = 76 * Math.cos(theta);

  // Each plane shares its hinge with the next. v is measured from front to back.
  const planes = [
    { z: -121, dz: 101, y: 0, dy: 0, paint: '#e4d3ad' },
    { z: -20, dz: span, y: 0, dy: rise, paint: '#ad9c7f' },
    { z: -20 + span, dz: 106, y: rise, dy: 0, paint: '#fcf3db' },
  ];
  function projectPanel(plane, u, v, originX, originY) {
    const x = (u - 0.5) * 189;
    const z = plane.z + plane.dz * v;
    const y = plane.y + plane.dy * v;
    const px = (x * mix(1, 0.84, edge) - z * mix(0.68, 0.36, edge)) * stretch;
    const py = (-x * 0.23 - z * 0.48 - y + direction.y * lift * 0.14 * z) * flatten;
    return {
      x: originX + (px - py * lean) * objectScale,
      y: originY + (py + px * lean) * objectScale
    };
  }
  const anchor = projectPanel(planes[0], 0.63, 0.53, 0, 0);
  const cx = eye.x - anchor.x;
  const cy = eye.y - anchor.y;
  const at = (plane, u, v) => projectPanel(plane, u, v, cx, cy);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  if (edge < 1) {
    const shadow = ctx.createRadialGradient(cx + 7, cy + 26 * objectScale, 0,
      cx + 7, cy + 26 * objectScale, 155 * objectScale);
    shadow.addColorStop(0, 'rgba(64,48,30,.24)');
    shadow.addColorStop(1, 'rgba(64,48,30,0)');
    ctx.save();
    ctx.globalAlpha *= (1 - edge);
    ctx.translate(0, cy * 0.55);
    ctx.scale(1, 0.45);
    ctx.fillStyle = shadow;
    ctx.fillRect(cx - 165 * objectScale, cy - 145 * objectScale, 340 * objectScale, 335 * objectScale);
    ctx.restore();
  }
  // Draw from back to front: the top tread, then the rise and the landing.
  if (stretch > 0.006)
    for (const i of [2, 1, 0]) {
      const panel = planes[i];
      const verts = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1]
      ].map(([u, v]) => at(panel, u, v));
      path(ctx, verts);
      ctx.fillStyle = panel.paint;
      ctx.fill();
      ctx.strokeStyle = '#494234';
      ctx.lineWidth = Math.max(0.8, (1.55 - edge * 0.65) * objectScale);
      ctx.stroke();
      if (edge > 0.97) continue;
      ctx.save();
      ctx.clip();
      ctx.lineWidth = Math.max(0.45, 0.8 * objectScale);
      ctx.strokeStyle = i === 1 ? 'rgba(70,52,31,.32)' : 'rgba(88,70,43,.32)';
      for (const f of fibres) line(ctx, at(panel, f.u, f.v), at(panel, f.u + f.w, f.v + f.h));
      // Hand-ruled lines reveal which way the paper is facing.
      ctx.strokeStyle = i === 1 ? 'rgba(59,49,37,.23)' : 'rgba(107,95,73,.11)';
      for (let k = 1; k < 11; k++) line(ctx, at(panel, k / 11, 0), at(panel, k / 11, 1));
      for (let k = 1; k < 6; k++) line(ctx, at(panel, 0, k / 6), at(panel, 1, k / 6));
      if (i === 2 && imprint) {
        const outline = imprint.points.map(p => at(panel, p.u, p.v));
        path(ctx, outline);
        if (imprint.color !== 'none') {
          ctx.save();
          ctx.globalAlpha *= 0.42;
          ctx.fillStyle = getElementHex(imprint.color);
          ctx.fill();
          ctx.restore();
        }
        ctx.strokeStyle = imprint.color === 'none' ? PALETTE.pencil : getElementHex(imprint.color);
        ctx.lineWidth = 1.6 * objectScale;
        ctx.stroke();
      }
      if (i === 2) {
        const goal = at(panel, 0.70, 0.63);
        const r = Math.max(1, 7 * objectScale * flatten);
        dot(ctx, goal.x, goal.y, r, PALETTE.vermilion);
        ctx.beginPath();
        ctx.arc(goal.x, goal.y, r + 3.2 * objectScale, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(154,56,35,.42)';
        ctx.stroke();
      }
      ctx.setLineDash([4 * objectScale, 4 * objectScale]);
      ctx.strokeStyle = 'rgba(70,58,40,.48)';
      line(ctx, at(panel, 0.018, 0.045), at(panel, 0.982, 0.045));
      ctx.restore();
    }
  const radius = mix(9 * objectScale, eye.r ?? 8, point);
  dot(ctx, eye.x, eye.y, radius, PALETTE.ink);
  dot(ctx, eye.x + stretch * radius * 0.18, eye.y - stretch * radius * 0.12,
    Math.max(1.4, radius * 0.28), PALETTE.vermilion);
  ctx.restore();
}

/** Tiny pickups are drawn from their actual last positions to the next body's axis. */
export function drawFirstLine(ctx, drops, body, progress) {
  if (!drops.length || progress >= 1) return;
  const k = ramp(0, 0.84, progress);
  const ca = Math.cos(body.angle),
    sa = Math.sin(body.angle);
  ctx.save();
  ctx.globalAlpha *= 1 - ramp(0.7, 1, progress);
  drops.forEach((d, i) => {
    const along = (i / Math.max(1, drops.length - 1) - 0.5) * body.halfLen * 2;
    const x = mix(d.x, body.x + ca * along, k);
    const y = mix(d.y, body.y + sa * along, k) - Math.sin(Math.PI * k) * 12;
    dot(ctx, x, y, 3.8, getElementHex(d.color));
  });
  ctx.restore();
}

export function drawFirstTriangle(ctx, body, radius, color, progress) {
  if (progress >= 1) return;
  const n = 3 * ramp(0, 0.86, progress);
  const corners = Array.from({ length: 3 }, (_, i) => ({
    x: body.x + Math.cos(body.angle + i * Math.PI * 2 / 3) * radius,
    y: body.y + Math.sin(body.angle + i * Math.PI * 2 / 3) * radius,
  }));
  ctx.save();
  ctx.globalAlpha *= 1 - ramp(0.78, 1, progress);
  ctx.strokeStyle = color === 'none' ? PALETTE.pencil : getElementHex(color);
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < Math.ceil(n); i++) {
    const a = corners[i],
      b = corners[(i + 1) % 3],
      k = Math.min(1, n - i);
    const tip = { x: mix(a.x, b.x, k), y: mix(a.y, b.y, k) };
    line(ctx, a, tip);
    if (i === Math.ceil(n) - 1) dot(ctx, tip.x, tip.y, 3.2, ctx.strokeStyle);
  }
  ctx.restore();
}

/** Clip just the upper-right tip to a diagonal hinge. The original polygon supplies the silhouette. */
export function makeFlap(points, color) {
  if (points.length < 3) return null;
  const n = { x: 0.75, y: -Math.sqrt(1 - 0.75 ** 2) };
  const distances = points.map(p => p.x * n.x + p.y * n.y);
  const hi = Math.max(...distances),
    lo = Math.min(...distances);
  const depth = Math.min(44, (hi - lo) * 0.29);
  if (depth < 2) return null;
  const crease = hi - depth,
    tip = [];
  for (let i = 0; i < points.length; i++) {
    const j = (i + 1) % points.length;
    const a = points[i],
      b = points[j],
      da = distances[i] - crease,
      db = distances[j] - crease;
    if (da >= 0) tip.push({ x: a.x, y: a.y, d: da });
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      tip.push({ x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), d: 0 });
    }
  }
  return tip.length >= 3 ? { tip, n, color } : null;
}

export function drawFlap(ctx, flap, progress) {
  if (!flap || progress <= 0 || progress >= 1) return;
  const angle = Math.sin(Math.PI * progress) ** 1.3 * 1.32;
  const folded = flap.tip.map(p => ({
    x: p.x + (Math.cos(angle) - 1) * p.d * flap.n.x,
    y: p.y + (Math.cos(angle) - 1) * p.d * flap.n.y - Math.sin(angle) * p.d * 0.63,
  }));
  ctx.save();
  ctx.lineJoin = 'round';
  if (flap.color !== 'none') {
    const shadow = flap.tip.map(p => ({
      x: p.x + p.d * Math.sin(angle) * 0.22,
      y: p.y + p.d * Math.sin(angle) * 0.28
    }));
    path(ctx, shadow);
    ctx.fillStyle = 'rgba(73,56,40,.22)';
    ctx.fill();
    path(ctx, folded);
    ctx.fillStyle = '#faf0db';
    ctx.fill();
  }
  path(ctx, folded);
  ctx.strokeStyle = flap.color === 'none' ? PALETTE.pencil : getElementHex(flap.color);
  ctx.lineWidth = 1.35;
  ctx.stroke();
  ctx.restore();
}

export const CRUMPLE_SECONDS = 0.62;

/**
 * The page crumples around a hit and springs flat again. Creases radiate from the hit as
 * pairs of a lit edge and a shaded facet; `seed` keeps one hit's creases still while it plays.
 * Nothing here is opaque: the heaviest facet is a 10% shade.
 */
export function drawCrumple(ctx, crumple, W, H) {
  const t = crumple.age / CRUMPLE_SECONDS;
  if (t < 0 || t >= 1) return;
  // Snap in over the first tenth, then relax.
  const strength = t < 0.1 ? t / 0.1 : (1 - (t - 0.1) / 0.9) ** 2;
  let seed = (crumple.seed * 2654435761) >>> 0;
  const sample = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const reach = Math.hypot(W, H) * 0.34;
  const count = 9;
  const spokes = Array.from({ length: count }, (_, i) => {
    const angle = (i + sample() * 0.7) / count * Math.PI * 2;
    const length = reach * (0.45 + sample() * 0.55);
    const bend = (sample() - 0.5) * 0.5;
    const mid = {
      x: crumple.x + Math.cos(angle + bend) * length * 0.5,
      y: crumple.y + Math.sin(angle + bend) * length * 0.5,
    };
    const end = { x: crumple.x + Math.cos(angle) * length, y: crumple.y + Math.sin(angle) * length };
    return { mid, end };
  });
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  // Facets between neighbouring creases: every other one falls into shade.
  for (let i = 0; i < count; i += 2) {
    const a = spokes[i], b = spokes[(i + 1) % count];
    path(ctx, [{ x: crumple.x, y: crumple.y }, a.mid, a.end, b.end, b.mid]);
    ctx.fillStyle = `rgba(64, 48, 30, ${0.1 * strength})`;
    ctx.fill();
  }
  for (const { mid, end } of spokes) {
    const crease = [{ x: crumple.x, y: crumple.y }, mid, end];
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = `rgba(64, 48, 30, ${0.3 * strength})`;
    path(ctx, crease.map(p => ({ x: p.x + 1.2, y: p.y + 1.6 })), false);
    ctx.stroke();
    ctx.lineWidth = 1.2;
    ctx.strokeStyle = `rgba(255, 250, 236, ${0.75 * strength})`;
    path(ctx, crease, false);
    ctx.stroke();
  }
  ctx.restore();
}
