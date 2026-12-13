import assert from 'node:assert/strict';
import test from 'node:test';
import {
  Trail, captures, distToOutline, grazes, pointInPolygon, polygonArea, polygonCentroid, segIntersect,
} from '../src/v2/lasso.js';

const square = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

/** Walk the trail along a path at `speed` px/s, 60 Hz, returning the first close. */
function walk(trail, path, speed = 320) {
  const dt = 1 / 60;
  let [x, y] = path[0];
  trail.reset(x, y);
  for (let k = 1; k < path.length; k++) {
    const [tx, ty] = path[k];
    for (;;) {
      const d = Math.hypot(tx - x, ty - y);
      const step = speed * dt;
      if (d <= step) { x = tx; y = ty; } else { x += (tx - x) / d * step; y += (ty - y) / d * step; }
      const res = trail.update(dt, x, y);
      if (res) return res;
      if (x === tx && y === ty) break;
    }
  }
  return null;
}

test('geometry helpers', () => {
  assert.equal(polygonArea(square), 10000);
  assert.deepEqual(polygonCentroid(square), { x: 50, y: 50 });
  assert.ok(pointInPolygon(50, 50, square));
  assert.ok(!pointInPolygon(150, 50, square));
  assert.deepEqual(segIntersect(0, 0, 10, 10, 0, 10, 10, 0), { x: 5, y: 5 });
  assert.equal(segIntersect(0, 0, 10, 0, 0, 5, 10, 5), null);
  assert.equal(distToOutline(50, 50, square), 50);
});

test('captures: centre rule vs whole rule', () => {
  assert.ok(captures(square, 90, 50, 20));
  assert.ok(!captures(square, 90, 50, 20, 'whole'));
  assert.ok(captures(square, 50, 50, 20, 'whole'));
  assert.ok(!captures(square, 120, 50, 0));
});

test('a square walked past its start closes by crossing', () => {
  // With the 40px snap the tip always snaps before it crosses; switch the snap off to see the cross close.
  const t = new Trail({ snap: 0 });
  const res = walk(t, [[100, 100], [300, 100], [300, 300], [100, 300], [100, 60]]);
  assert.ok(res, 'closed');
  assert.equal(res.closedBy, 'cross');
  assert.ok(Math.abs(res.area - 40000) < 2500, `area ${res.area}`);
  assert.ok(Math.abs(res.centroid.x - 200) < 15 && Math.abs(res.centroid.y - 200) < 15);
  assert.equal(t.points.length, 1, 'trail restarts at the player');
});

test('coming back near the start snaps the loop shut', () => {
  const t = new Trail();
  const res = walk(t, [[100, 100], [300, 100], [300, 300], [100, 300], [100, 125]]);
  assert.ok(res);
  assert.equal(res.closedBy, 'snap');
});

test('tiny loops are ignored and a straight line never closes', () => {
  const t = new Trail();
  assert.equal(walk(t, [[100, 100], [140, 100], [140, 140], [100, 140], [100, 90]]), null);
  const s = new Trail();
  assert.equal(walk(s, [[0, 0], [1000, 0]]), null);
});

test('old trail ages out, so a slow loop does not close', () => {
  const t = new Trail({ life: 1.0 });
  assert.equal(walk(t, [[100, 100], [300, 100], [300, 300], [100, 300], [100, 60]], 320), null);
});

test('standing still does not age the first point', () => {
  const t = new Trail({ life: 1.0 });
  t.reset(10, 10);
  for (let i = 0; i < 600; i++) t.update(1 / 60, 10, 10);
  assert.equal(t.points[0].age, 0);
});

test('cutBy removes everything older than the touched segment', () => {
  const t = new Trail();
  t.reset(0, 0);
  for (let x = 12; x <= 240; x += 12) t.update(1 / 60, x, 0);
  const before = t.points.length;
  const cut = t.cutBy(60, 3, 4);
  assert.ok(cut);
  assert.ok(t.points.length < before);
  assert.ok(t.points[0].x >= 60);
  // the segment at the tip is never cut
  assert.equal(t.cutBy(t.tip.x - 2, 0, 1), null);
  assert.equal(t.cutBy(500, 500, 10), null);
});

test('closable start only when the loop would count', () => {
  const t = new Trail();
  t.reset(100, 100);
  for (let x = 112; x <= 300; x += 12) t.update(1 / 60, x, 100);
  assert.equal(t.closableStart(300, 100), null, 'a straight line encloses nothing');
  for (let y = 112; y <= 300; y += 12) t.update(1 / 60, 300, y);
  assert.ok(t.closableStart(300, 300));
});

test('graze band', () => {
  assert.ok(grazes(0, 0, 6, 20, 0, 4, 16));
  assert.ok(!grazes(0, 0, 6, 8, 0, 4, 16), 'touching is a hit, not a graze');
  assert.ok(!grazes(0, 0, 6, 60, 0, 4, 16));
});

test('only a fresh stroke restores the absorb, not trimming the damaged stroke', () => {
  const t = new Trail();
  t.reset(0, 0);
  for (let x = 12; x <= 144; x += 12) t.update(.01, x, 0);
  assert.ok(t.cutBy(60, 1, 3, { soften: true }).nicked);
  const visible = t.visibleNick;
  assert.ok(visible && Math.abs(visible.x - 60) < 1e-8);
  assert.ok(t.cutBy(96, 1, 3, { soften: true }).removed);
  assert.equal(t.visibleNick, null);
  assert.ok(t.cutBy(110, 1, 3, { soften: true }).removed, 'a partial cut does not give a new charge');
  t.reset(0, 0);
  for (let x = 12; x <= 144; x += 12) t.update(.01, x, 0);
  assert.ok(t.cutBy(60, 1, 3, { soften: true }).nicked);
});
