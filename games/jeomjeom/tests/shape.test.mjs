// node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { findCorners, shapeClass, dominantShape } from '../src/shape.js';

/** Walk a polygon's edges and drop a point every `step` px, like the 2D trail does (it samples by distance). */
function walk(corners, step, { start = 0, reverse = false, jitter = 0, seed = 1 } = {}) {
  let s = seed >>> 0;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296 - 0.5;
  };
  const ring = reverse ? corners.slice().reverse() : corners.slice();
  const edges = ring.map((a, i) => [a, ring[(i + 1) % ring.length]]);
  const perimeter = edges.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
  const pts = [];
  for (let d = start % step; d < perimeter; d += step) {
    let left = d;
    for (const [a, b] of edges) {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (left <= len) {
        const t = left / len;
        pts.push({ x: a.x + (b.x - a.x) * t + rnd() * jitter, y: a.y + (b.y - a.y) * t + rnd() * jitter });
        break;
      }
      left -= len;
    }
  }
  return pts;
}

/** n points spread evenly over the outline (the "36-point triangle" of the roadmap). */
function sampled(corners, n, opts) {
  const perimeter = corners.reduce((sum, a, i) => {
    const b = corners[(i + 1) % corners.length];
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  return walk(corners, perimeter / n + 1e-9, opts).slice(0, n);
}

const regular = (n, r = 120, cx = 640, cy = 360, rot = -Math.PI / 2) =>
  Array.from({ length: n }, (_, i) => ({
    x: cx + Math.cos(rot + (i / n) * Math.PI * 2) * r,
    y: cy + Math.sin(rot + (i / n) * Math.PI * 2) * r,
  }));

const TRIANGLE = [{ x: 500, y: 300 }, { x: 740, y: 300 }, { x: 620, y: 480 }];
const SQUARE = [{ x: 500, y: 250 }, { x: 740, y: 250 }, { x: 740, y: 490 }, { x: 500, y: 490 }];
const PENTAGON = regular(5);

test('roadmap cases: 36-point triangle is 3, 48-point square is 4, pentagon is 5', () => {
  assert.equal(findCorners(sampled(TRIANGLE, 36)).vertices, 3);
  assert.equal(findCorners(sampled(SQUARE, 48)).vertices, 4);
  assert.equal(findCorners(sampled(PENTAGON, 60)).vertices, 5);
});

test('same loop from another start point, the other way round, at another density', () => {
  const shapes = [[TRIANGLE, 3], [SQUARE, 4], [PENTAGON, 5], [regular(6), 6], [regular(8), 8]];
  for (const [shape, want] of shapes) {
    for (const step of [6, 12, 25]) {
      for (const start of [0, 3.5, 77, 211]) {
        for (const reverse of [false, true]) {
          const got = findCorners(walk(shape, step, { start, reverse })).vertices;
          assert.equal(got, want, `${want}-gon step ${step} start ${start} reverse ${reverse}`);
        }
      }
    }
  }
});

test('hand wobble of a few pixels does not add corners', () => {
  for (const [shape, want] of [[TRIANGLE, 3], [SQUARE, 4], [PENTAGON, 5]]) {
    for (let seed = 1; seed <= 40; seed++) {
      const got = findCorners(walk(shape, 12, { start: seed * 7, jitter: 4, seed })).vertices;
      assert.equal(got, want, `${want}-gon seed ${seed}`);
    }
  }
});

test('bare corner lists (QA loops, quill closes) count as given', () => {
  assert.equal(findCorners(TRIANGLE).vertices, 3);
  assert.equal(findCorners(SQUARE).vertices, 4);
  assert.equal(findCorners(PENTAGON).vertices, 5);
});

test('the smallest faces that can close (4,000px²) still classify', () => {
  const tri = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 100, y: 180 }]; // 4,000px²
  const strip = [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 110 }, { x: 100, y: 110 }]; // 400×10
  assert.equal(findCorners(walk(tri, 12)).vertices, 3);
  assert.equal(findCorners(walk(strip, 12)).vertices, 4);
});

test('concave outlines keep their inner corners', () => {
  const ell = [
    { x: 400, y: 200 }, { x: 600, y: 200 }, { x: 600, y: 300 },
    { x: 500, y: 300 }, { x: 500, y: 400 }, { x: 400, y: 400 },
  ];
  assert.equal(findCorners(walk(ell, 12)).vertices, 6);
});

test('a round loop is a polygon of at most 8 and a degenerate one is floored at 3', () => {
  for (const n of [9, 12, 24, 64]) {
    const { vertices } = findCorners(regular(n));
    assert.ok(vertices >= 5 && vertices <= 8, `${n} points on a circle gave ${vertices}`);
  }
  assert.equal(findCorners([{ x: 0, y: 0 }, { x: 10, y: 0 }]).vertices, 3);
  assert.equal(findCorners([]).vertices, 3);
});

test('snap close: the gap between the last and first point is not an edge', () => {
  // Square walked from a corner, stopped 36px to the side of the start (inside the 40px snap radius).
  const open = walk(SQUARE, 12).filter((p) => !(p.x === 500 && p.y < 290));
  open.push({ x: 530, y: 270 });
  assert.equal(findCorners(open, { snapClosed: true }).vertices, 4);
  // Triangle stopped 30px short of its start corner along the last edge.
  const tri = walk(TRIANGLE, 12);
  const cut = tri.slice(0, tri.length - 2);
  assert.equal(findCorners(cut, { snapClosed: true }).vertices, 3);
});

test('snap close onto the side of the first stroke (recorded keyboard run)', () => {
  // Right, down-left, up-left: the last stroke came within 40px of the first one before reaching the start.
  const run = [[248, 300], [264, 300], [280, 300], [296, 300], [312, 300], [328, 300], [344, 300], [360, 300], [376, 300],
    [392, 300], [408, 300], [424, 300], [440, 300], [456, 300], [457.9, 312.9], [446.6, 324.2], [435.2, 335.5],
    [423.9, 346.8], [412.6, 358.1], [401.3, 369.4], [390, 380.8], [378.7, 392.1], [367.4, 403.4], [358.5, 412.3],
    [347, 408.7], [335.7, 397.4], [324.3, 386.1], [313, 374.8], [301.7, 363.4], [290.4, 352.1], [279.1, 340.8],
    [267.8, 329.5]].map(([x, y]) => ({ x, y }));
  const { vertices, corners } = findCorners(run, { snapClosed: true });
  assert.equal(vertices, 3);
  // The closing corner sits on the first stroke near where the last one was heading (238,300), not mid-gap.
  const closing = corners.find((c) => c.x < 300);
  assert.ok(Math.abs(closing.y - 300) < 2 && Math.abs(closing.x - 238.3) < 15, JSON.stringify(closing));
});

/** The 2D trail, as stage2d.js keeps it: a point per `step` px, snap-closed 40px from an earlier point. */
function trailLoop(corners, step, start) {
  const edges = corners.map((a, i) => [a, corners[(i + 1) % corners.length]]);
  const perimeter = edges.reduce((sum, [a, b]) => sum + Math.hypot(b.x - a.x, b.y - a.y), 0);
  const at = (d) => {
    let left = ((d % perimeter) + perimeter) % perimeter;
    for (const [a, b] of edges) {
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (left <= len) return { x: a.x + ((b.x - a.x) * left) / len, y: a.y + ((b.y - a.y) * left) / len };
      left -= len;
    }
    return { ...corners[0] };
  };
  const trail = [];
  for (let d = start; d < start + perimeter * 1.5; d += step) {
    const p = at(d);
    const n = trail.length;
    for (let i = 0; i < n - 5; i++) {
      if (Math.hypot(p.x - trail[i].x, p.y - trail[i].y) <= 40) return [...trail.slice(i), p];
    }
    trail.push(p);
  }
  return null;
}

test('snap close preserves both shoulders of an 80px house pentagon when the start moves', () => {
  const house = [[570, 350], [570, 310], [610, 270], [650, 310], [650, 350]].map(([x, y]) => ({ x, y }));
  for (const ring of [house, house.slice().reverse()]) {
    for (let start = 0; start < 320; start += 2) {
      const loop = trailLoop(ring, 16, start);
      assert.equal(findCorners(loop, { snapClosed: true }).vertices, 5, `start at ${start}px`);
    }
  }
});

test('simulated trails: any start point, snap-closed like the game does it', () => {
  // Shapes a keyboard can draw (strokes along the axes and diagonals).
  const shapes = [
    [[[200, 300], [400, 300], [300, 400]], 3],
    [[[200, 300], [360, 300], [200, 460]], 3],
    [[[620, 260], [780, 260], [780, 420], [620, 420]], 4],
    [[[300, 200], [400, 300], [300, 400], [200, 300]], 4],
    [[[200, 200], [520, 200], [520, 300], [200, 300]], 4],
    [[[150, 470], [300, 470], [300, 560], [225, 635], [150, 560]], 5],
    [[[300, 200], [400, 200], [470, 270], [470, 370], [300, 370]], 5],
    [[[300, 200], [400, 200], [470, 270], [400, 340], [300, 340], [230, 270]], 6],
  ];
  let runs = 0;
  for (const [raw, want] of shapes) {
    const corners = raw.map(([x, y]) => ({ x, y }));
    for (const ring of [corners, corners.slice().reverse()]) {
      for (const step of [12, 16, 22]) {
        for (let start = 0; start < 600; start += 13) {
          const loop = trailLoop(ring, step, start);
          assert.ok(loop, 'the trail closes');
          const got = findCorners(loop, { snapClosed: true }).vertices;
          assert.equal(got, want, `${want}-gon ${JSON.stringify(raw)} step ${step} start ${start}`);
          runs++;
        }
      }
    }
  }
  assert.ok(runs > 2000);
});

test('a slight bend in a long side is not a corner; a real 45° turn is', () => {
  const bent = [{ x: 300, y: 300 }, { x: 500, y: 290 }, { x: 700, y: 300 }, { x: 700, y: 480 }, { x: 300, y: 480 }];
  assert.equal(findCorners(walk(bent, 12)).vertices, 4);
  const chamfer = [{ x: 300, y: 300 }, { x: 600, y: 300 }, { x: 700, y: 400 }, { x: 700, y: 500 }, { x: 300, y: 500 }];
  assert.equal(findCorners(walk(chamfer, 12)).vertices, 5);
});

test('hand-habit classes', () => {
  assert.deepEqual([3, 4, 5, 6, 7, 8].map(shapeClass), ['triangle', 'square', 'poly', 'poly', 'poly', 'poly']);
});

test('dominant shape: 40% of the faces, ties and empty runs are poly', () => {
  const faces = (tri, sq, poly) => [...Array(tri).fill(3), ...Array(sq).fill(4), ...Array(poly).fill(6)];
  assert.equal(dominantShape([]), 'poly');
  assert.equal(dominantShape([3]), 'triangle');
  assert.equal(dominantShape(faces(4, 3, 3)), 'triangle'); // exactly 40%
  assert.equal(dominantShape(faces(1, 3, 1)), 'square');
  assert.equal(dominantShape(faces(7, 6, 5)), 'poly'); // 38.9%: most common, but under 40%
  assert.equal(dominantShape(faces(2, 2, 1)), 'poly'); // tie for first
  assert.equal(dominantShape(faces(1, 1, 1)), 'poly');
  assert.equal(dominantShape([5, 6, 8, 3]), 'poly');
});
