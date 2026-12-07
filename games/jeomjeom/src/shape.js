// Corner count of a closed face, independent of how densely the loop was sampled.
// Pure geometry: no game state, so it can be tested with `node --test`.

export const VERTEX_MIN = 3;
export const VERTEX_MAX = 8;

const DEFAULTS = {
  // A corner must cut off at least this share of the face when it is removed...
  minAreaFrac: 0.04,
  // ...and the outline must turn by at least this much there.
  minTurnDeg: 30,
  // The trail drops a point every 12px or more, so a corner usually falls between two samples and shows
  // up as a short chord. A chord whose neighbouring sides meet within this path length is one corner.
  cornerGapPx: 40,
  // A snap close joins the end of the trail to an earlier point up to the snap radius away. The corner the
  // player was heading for is where the last stroke would have met the trail; look this far for it.
  closeGapPx: 120,
};

function signedArea2(pts) {
  let a = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % n];
    a += p.x * q.y - q.x * p.y;
  }
  return a;
}

function triArea(a, b, c) {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5;
}

/** Angle between the incoming and outgoing edge at b, in radians (0 = straight on). */
function turnAt(a, b, c) {
  const ux = b.x - a.x;
  const uy = b.y - a.y;
  const vx = c.x - b.x;
  const vy = c.y - b.y;
  const lu = Math.hypot(ux, uy);
  const lv = Math.hypot(vx, vy);
  if (lu < 1e-9 || lv < 1e-9) return 0;
  return Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / (lu * lv))));
}

// A 12px trail sample can straddle a turn between two of the eight walking directions.
// Look at the measured end of the stroke before polygon reduction can remove a short side.
function sampledEndGuide(pts, index, step) {
  const octant = Math.PI / 4;
  const angles = [];
  for (let i = 0; i < 3; i++) {
    const a = pts[index + i * step];
    const b = pts[index + (i + 1) * step];
    angles.push(Math.atan2(b.y - a.y, b.x - a.x));
  }
  const onWalkingAxis = (angle) => Math.abs(angle / octant - Math.round(angle / octant)) < 1e-6;
  if (!angles.some(onWalkingAxis)) return null;

  const end = pts[index];
  const next = pts[index + step];
  if (!onWalkingAxis(angles[1]) || turnAt(end, next, pts[index + 2 * step]) > octant) return next;
  const heading = Math.round(angles[0] / octant) * octant;
  return { x: end.x + Math.cos(heading), y: end.y + Math.sin(heading) };
}

/** Where the edge into `a` and the edge out of `b` meet, if that is a corner cut off between a and b. */
function cutCorner(prev, a, b, next, maxGap) {
  const d1x = a.x - prev.x;
  const d1y = a.y - prev.y;
  const d2x = next.x - b.x;
  const d2y = next.y - b.y;
  const denom = d1x * d2y - d1y * d2x;
  if (Math.abs(denom) < 1e-9) return null; // parallel sides: a real short edge (the end of a strip)
  const t = ((b.x - a.x) * d2y - (b.y - a.y) * d2x) / denom;
  const u = ((b.x - a.x) * d1y - (b.y - a.y) * d1x) / denom;
  if (t < 0 || u > 0) return null; // the sides meet behind a or beyond b
  const x = a.x + d1x * t;
  const y = a.y + d1y * t;
  if (Math.hypot(x - a.x, y - a.y) + Math.hypot(b.x - x, b.y - y) > maxGap) return null;
  return { x, y };
}

/**
 * Corners of a closed loop.
 *
 * The loop is reduced by repeatedly dropping its least significant point: first the one whose removal
 * changes the area least (while that is under `minAreaFrac` of the face), then any point where the
 * outline barely turns. A short chord left between two survivors is then replaced by the point where
 * its neighbouring sides meet, because the real corner was cut off between two samples. What is left are
 * the corners. Sampling density, start point and direction only decide which collinear points get dropped
 * first, so they do not change the count.
 *
 * `snapClosed`: the loop was closed by snapping its last point onto its first (they are up to the snap
 * radius apart). Sampled walking directions can recover the missing corner before reduction. For
 * free-angle ends, the surviving sides define the closing corner or the midpoint of the gap.
 *
 * Returns `{ vertices, corners }`; `vertices` is `corners.length` clamped to 3..8.
 */
export function findCorners(loopPts, opts = {}) {
  const minAreaFrac = opts.minAreaFrac ?? DEFAULTS.minAreaFrac;
  const minTurn = ((opts.minTurnDeg ?? DEFAULTS.minTurnDeg) * Math.PI) / 180;
  const cornerGap = opts.cornerGapPx ?? DEFAULTS.cornerGapPx;
  const closeGap = opts.closeGapPx ?? DEFAULTS.closeGapPx;

  let pts = [];
  for (const p of loopPts || []) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) continue;
    pts.push({ x: p.x, y: p.y });
  }
  // Coincident neighbours (including last == first) carry no direction.
  pts = pts.filter((p, i) => {
    const q = pts[(i + pts.length - 1) % pts.length];
    return i === 0 ? true : Math.hypot(p.x - q.x, p.y - q.y) > 0.5;
  });
  while (pts.length > 1 && Math.hypot(pts[0].x - pts[pts.length - 1].x, pts[0].y - pts[pts.length - 1].y) <= 0.5) {
    pts.pop();
  }
  if (pts.length < 3) return { vertices: VERTEX_MIN, corners: pts };

  const faceArea = Math.abs(signedArea2(pts)) * 0.5;
  const areaFloor = faceArea * minAreaFrac;

  const reduce = () => {
    while (pts.length > 3) {
      const n = pts.length;
      let weakest = -1;
      let weakestArea = Infinity;
      let straightest = -1;
      let straightestTurn = Infinity;
      for (let i = 0; i < n; i++) {
        const a = pts[(i + n - 1) % n];
        const b = pts[i];
        const c = pts[(i + 1) % n];
        const area = triArea(a, b, c);
        if (area < weakestArea) {
          weakestArea = area;
          weakest = i;
        }
        const turn = turnAt(a, b, c);
        if (turn < straightestTurn) {
          straightestTurn = turn;
          straightest = i;
        }
      }
      if (weakestArea < areaFloor) pts.splice(weakest, 1);
      else if (straightestTurn < minTurn) pts.splice(straightest, 1);
      else break;
    }
  };

  /** Replace one chord that cuts a corner off by that corner. Returns false when there is none. */
  const joinCutCorner = () => {
    const n = pts.length;
    if (n <= 3) return false;
    for (let k = 0; k < n; k++) {
      const a = pts[k];
      const b = pts[(k + 1) % n];
      const corner = cutCorner(pts[(k + n - 1) % n], a, b, pts[(k + 2) % n], cornerGap);
      if (!corner) continue;
      pts[k] = corner;
      pts.splice((k + 1) % n, 1);
      return true;
    }
    return false;
  };

  const head = pts[0];
  const tail = pts[pts.length - 1];
  let usedSamples = false;
  if (opts.snapClosed && pts.length > 3) {
    const firstGuide = sampledEndGuide(pts, 0, 1);
    const lastGuide = sampledEndGuide(pts, pts.length - 1, -1);
    if (firstGuide && lastGuide) {
      usedSamples = true;
      const corner = cutCorner(lastGuide, tail, head, firstGuide, closeGap);
      // Allow one reduction budget per endpoint. A larger extrapolation can erase a real side.
      if (corner && triArea(tail, corner, head) <= 2 * areaFloor) pts.push(corner);
    }
  }
  reduce();
  // Free-angle strokes still use the surviving sides to close the gap.
  if (opts.snapClosed && !usedSamples && pts.length > 3 && pts[0] === head && pts[pts.length - 1] === tail) {
    const n = pts.length;
    const corner = cutCorner(pts[n - 2], tail, head, pts[1], closeGap)
      || { x: (head.x + tail.x) / 2, y: (head.y + tail.y) / 2 };
    pts[0] = corner;
    pts.pop();
    reduce();
  }
  while (joinCutCorner()) reduce();

  return {
    vertices: Math.max(VERTEX_MIN, Math.min(VERTEX_MAX, pts.length)),
    corners: pts,
  };
}

/** 3 → triangle, 4 → square, 5..8 → poly (the hand-habit classes of GDD §3.11.4). */
export function shapeClass(vertices) {
  if (vertices <= 3) return 'triangle';
  if (vertices === 4) return 'square';
  return 'poly';
}

/**
 * Most common class among closed faces (GDD §3.11.4): it must reach `minRatio` of the faces, and a tie
 * for first place, or no faces at all, is `poly`.
 */
export function dominantShape(vertexCounts, minRatio = 0.4) {
  const tally = { triangle: 0, square: 0, poly: 0 };
  for (const v of vertexCounts || []) tally[shapeClass(v)] += 1;
  return dominantShapeFromCounts(tally, minRatio);
}

export function dominantShapeFromCounts(tally, minRatio = 0.4) {
  const total = tally.triangle + tally.square + tally.poly;
  if (total === 0) return 'poly';
  const ranked = Object.entries(tally).sort((x, y) => y[1] - x[1]);
  if (ranked[0][1] === ranked[1][1]) return 'poly';
  return ranked[0][1] / total >= minRatio ? ranked[0][0] : 'poly';
}
