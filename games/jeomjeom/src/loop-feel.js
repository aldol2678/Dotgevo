// How closing a loop feels and how the first loop is taught without words (GDD v1.5 §3.7.6).
// Presentation only: nothing here decides whether a face closes. Pure maths, tested with `node --test`.

export const INK_SPREAD_S = 0.42; // a fresh face fills outward from the point where it was closed
export const PULSE_PERIOD_S = 1.15; // the closable start point beats about once a second
export const GUIDE_DELAY_S = 0.45; // the first triangle lands before the guide starts
export const GUIDE_DRAW_S = 1.1;
export const GUIDE_FRACTION = 0.5; // the guide stops half way round; the player closes the rest
export const GUIDE_RADIUS = 84; // 22,000px²: comfortably over the smallest face
export const GUIDE_RADII = [GUIDE_RADIUS, 66, 50]; // a tight corner gets a smaller loop (50px is still 7,800px²)
export const GUIDE_FADE_S = 0.4;
export const GUIDE_DOT_GAP = 15;
// Room kept between the guide and the HUD at the top and bottom of the paper, and its sides.
const GUIDE_MARGIN = { top: 52, bottom: 64, side: 34 };
const GUIDE_WALL_CLEARANCE = 10;

const clamp01 = (value) => Math.max(0, Math.min(1, value));

/** How far the wash has spread (0..1 of the face's reach) and how much of it is still wet. */
export function inkSpread(age) {
  const k = clamp01(age / INK_SPREAD_S);
  return { k, reach: 1 - (1 - k) ** 3, wet: (1 - k) ** 2 };
}

/** Farthest corner of a face from the point where it was closed: the wash has covered it at reach 1. */
export function spreadReach(points, x, y) {
  let reach = 0;
  for (const p of points) reach = Math.max(reach, Math.hypot(p.x - x, p.y - y));
  return reach;
}

/** A two-beat pulse, 0..1: a strong beat, a softer one, then rest. */
export function heartbeat(seconds) {
  const p = (((seconds % PULSE_PERIOD_S) + PULSE_PERIOD_S) % PULSE_PERIOD_S) / PULSE_PERIOD_S;
  const beat = (centre, width) => Math.exp(-(((p - centre) / width) ** 2));
  return Math.min(1, beat(0.14, 0.075) + 0.55 * beat(0.37, 0.085));
}

function distToSegment(px, py, w) {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const lenSq = dx * dx + dy * dy || 1;
  const t = clamp01(((px - w.x1) * dx + (py - w.y1) * dy) / lenSq);
  return Math.hypot(px - (w.x1 + t * dx), py - (w.y1 + t * dy));
}

/**
 * A circle through `start`, on the side of it with the most room, as points that begin at `start`
 * and run all the way round. Returns null when no side keeps clear of the walls and the paper edge.
 */
export function guideLoop(start, { W, H, walls = [], radii = GUIDE_RADII, steps = 48 } = {}) {
  for (const radius of radii) {
    const guide = guideCircle(start, { W, H, walls, radius, steps });
    if (guide) return guide;
  }
  return null;
}

function guideCircle(start, { W, H, walls, radius, steps }) {
  let best = null;
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2;
    const cx = start.x + Math.cos(angle) * radius;
    const cy = start.y + Math.sin(angle) * radius;
    let room = Math.min(
      cx - radius - GUIDE_MARGIN.side, W - cx - radius - GUIDE_MARGIN.side,
      cy - radius - GUIDE_MARGIN.top, H - cy - radius - GUIDE_MARGIN.bottom,
    );
    // A wall inside the circle is as bad as one across it: the loop could not be rolled as drawn.
    for (const wall of walls) room = Math.min(room, distToSegment(cx, cy, wall) - radius - GUIDE_WALL_CLEARANCE);
    // Between equally roomy sides, lean towards the middle of the paper.
    const inward = -Math.hypot(cx - W / 2, cy - H / 2) / Math.hypot(W, H);
    const score = Math.min(room, 60) + inward;
    if (room >= 0 && (!best || score > best.score)) best = { cx, cy, angle, score };
  }
  if (!best) return null;
  const from = best.angle + Math.PI; // the angle of `start` as seen from the centre
  const points = [];
  for (let i = 0; i <= steps; i++) {
    const a = from + (i / steps) * Math.PI * 2;
    points.push({ x: best.cx + Math.cos(a) * radius, y: best.cy + Math.sin(a) * radius });
  }
  return { cx: best.cx, cy: best.cy, radius, points, length: Math.PI * 2 * radius };
}

/**
 * What to draw of the guide `age` seconds after the plane opened. `drawn` is the share of the whole loop
 * that has been dotted in (it stops at GUIDE_FRACTION); `alpha` falls to 0 once `endedFor` seconds have
 * passed since the guide was no longer needed. With `still`, the half loop is there from the start.
 */
export function guideAt(age, { still = false, endedFor = -1 } = {}) {
  const k = still ? 1 : clamp01((age - GUIDE_DELAY_S) / GUIDE_DRAW_S);
  const eased = k < 0.5 ? 2 * k * k : 1 - ((-2 * k + 2) ** 2) / 2;
  const alpha = endedFor < 0 ? 1 : still ? 0 : 1 - clamp01(endedFor / GUIDE_FADE_S);
  return { drawn: GUIDE_FRACTION * eased, alpha, settled: k >= 1 };
}

/** Evenly spaced dots along the first `drawn` share of the guide, and the tip with its heading. */
export function guideDots(guide, drawn, gap = GUIDE_DOT_GAP) {
  const dots = [];
  const limit = guide.length * clamp01(drawn);
  const { points } = guide;
  let walked = 0;
  let next = gap; // the start point itself is marked by its own ring
  let tip = { x: points[0].x, y: points[0].y, angle: 0 };
  for (let i = 1; i < points.length && walked < limit; i++) {
    const a = points[i - 1], b = points[i];
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const end = Math.min(walked + length, limit);
    while (next <= end) {
      const k = (next - walked) / length;
      dots.push({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
      next += gap;
    }
    const k = (end - walked) / length;
    tip = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, angle };
    walked += length;
  }
  return { dots, tip };
}
