// GDD v2.0 §11.3: the 3D layer's camera lands every board point where the 2D board camera puts it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { BoardCamera } from '../src/v2/camera.js';
import { MODEL_FIT, TILE, boardToWorld, matchBoardCamera, tileAround } from '../src/v2/layer3d.js';
import { KINDS } from '../src/v2/windows.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const W = 1280, H = 720;

/** What a perspective camera does with a world point (the same maths three.js runs), in canvas pixels. */
function perspective(m, P) {
  const norm = v => { const l = Math.hypot(...v); return v.map(c => c / l); };
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const fwd = norm(m.eye.map(c => -c)); // looks at the origin
  const right = norm(cross(fwd, m.up));
  const up = cross(right, fwd);
  const r = P.map((c, i) => c - m.eye[i]);
  const d = dot(r, fwd), f = (H / 2) / Math.tan(m.fovDeg * Math.PI / 360);
  return { x: W / 2 + f * dot(r, right) / d + m.shift.x, y: H / 2 - f * dot(r, up) / d + m.shift.y };
}

test('the 3D camera matches the board camera at every tilt, on the floor and above it', () => {
  const cam = new BoardCamera(T.ARENA);
  const a = T.ARENA;
  const points = [];
  for (const fx of [0, 0.25, 0.5, 0.8, 1]) for (const fy of [0, 0.4, 0.5, 1]) for (const h of [0, 40, 140]) {
    points.push([a.x + a.w * fx, a.y + a.h * fy, h]);
  }
  for (const tilt of [0.2, 0.5, 0.83, 1]) {
    cam.setTilt(tilt);
    const m = matchBoardCamera(cam, W, H);
    for (const [x, y, h] of points) {
      const want = cam.project(x, y, h), got = perspective(m, boardToWorld(cam, x, y, h));
      assert.ok(Math.abs(got.x - want.x) < 0.01 && Math.abs(got.y - want.y) < 0.01,
        `tilt ${tilt} (${x}, ${y}, ${h}): 3D ${got.x.toFixed(2)}, ${got.y.toFixed(2)} vs 2D ${want.x.toFixed(2)}, ${want.y.toFixed(2)}`);
    }
  }
});

test('a model is as big on screen as the board camera says a thing that size is', () => {
  const cam = new BoardCamera(T.ARENA);
  cam.setTilt(1);
  const m = matchBoardCamera(cam, W, H);
  const cx = T.ARENA.x + T.ARENA.w / 2, cy = T.ARENA.y + T.ARENA.h / 2;
  const half = MODEL_FIT.boss.width * KINDS.boss.r / 2;
  const l = perspective(m, boardToWorld(cam, cx - half, cy, 0)), r = perspective(m, boardToWorld(cam, cx + half, cy, 0));
  assert.ok(Math.abs((r.x - l.x) - 2 * half * cam.project(cx, cy, 0).s) < 0.01, 'the boss is r·2.2 board units wide on screen');
});

test('every model placement is for a real kind, and the boss keeps the code-drawn footprint', () => {
  for (const kind of Object.keys(MODEL_FIT)) assert.ok(KINDS[kind], `${kind} is not an entity kind`);
  assert.equal(MODEL_FIT.boss.perR, true);
  assert.equal(MODEL_FIT.boss.width, 2.2, 'the code-drawn eraser is r·2.2 wide');
  const listed = JSON.parse(readFileSync(new URL('../assets/v2/models/index.json', import.meta.url), 'utf8')).models;
  for (const key of listed) assert.ok(MODEL_FIT[key], `${key}.glb is listed but has no placement`);
});

test('a tile rendered round a model lands every pixel where the full-screen render would', () => {
  const cam = new BoardCamera(T.ARENA);
  cam.setTilt(1);
  const m = matchBoardCamera(cam, W, H);
  for (const [x, y, h] of [[T.ARENA.x + 37.3, T.ARENA.y + 12.9, 20], [T.ARENA.x + T.ARENA.w - 5, T.ARENA.y + T.ARENA.h, 0], [640.5, 360.25, 77]]) {
    const p = cam.project(x, y, h);
    const { at, view } = tileAround(p.x, p.y, m.shift);
    assert.ok(Number.isInteger(at.x) && Number.isInteger(at.y), 'stamped on whole pixels, so the copy is not blurred');
    assert.ok(Math.abs(at.x + TILE.w / 2 - p.x) <= 0.5 && Math.abs(at.y + TILE.h / 2 - p.y) <= 0.5, 'the tile is centred on the point');
    // setViewOffset(view) renders full-view pixel q at q − view; stamping at `at` puts it at q − view + at.
    // The full view is itself drawn shifted by `shift`, so the two must cancel exactly.
    assert.equal(at.x - view.x, m.shift.x);
    assert.equal(at.y - view.y, m.shift.y);
    assert.deepEqual([view.w, view.h], [TILE.w, TILE.h]);
    const got = perspective(m, boardToWorld(cam, x, y, h));
    assert.ok(Math.abs((got.x - m.shift.x - view.x) + at.x - p.x) < 0.01 && Math.abs((got.y - m.shift.y - view.y) + at.y - p.y) < 0.01);
  }
});
