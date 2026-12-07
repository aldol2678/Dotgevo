import assert from 'node:assert/strict';
import test from 'node:test';
import { drawClosingStroke, measureFaceOutline } from '../src/editor-marks.js';
import { PALETTE } from '../src/rng.js';

// The repeated point can occur at a snapped seam. It must not produce a NaN pen position.
const contour = [
  { x: 10, y: 20 }, { x: 110, y: 20 }, { x: 110, y: 20 },
  { x: 110, y: 80 }, { x: 10, y: 80 },
];

function recordStroke(face, age) {
  const lines = [];
  const colors = [];
  const ctx = {
    globalAlpha: 1,
    save() {}, restore() {}, beginPath() {}, moveTo() {}, fillRect() {}, strokeRect() {},
    lineTo(x, y) { lines.push([x, y]); },
    stroke() { colors.push(this.strokeStyle); },
  };
  drawClosingStroke(ctx, face, age);
  return { lines, colors };
}

test('the first-face bounds and perimeter come from the accepted contour, including the closing edge', () => {
  const face = measureFaceOutline(contour, 'cobalt');
  assert.equal(face.points, contour);
  assert.deepEqual([face.cx, face.cy, face.width, face.height], [60, 50, 100, 60]);
  assert.deepEqual(face.lengths, [100, 0, 60, 100, 60]);
  assert.equal(face.perimeter, 320);
});

test('the closing pen follows measured edge lengths and returns to the seam', () => {
  const face = measureFaceOutline(contour, 'cobalt');
  const half = recordStroke(face, 0.18);
  assert.deepEqual(half.lines.at(-1), [110, 80]);
  assert.deepEqual(half.colors, [PALETTE.paper, PALETTE.cobalt]);
  assert.deepEqual(recordStroke(face, 0.36).lines.at(-1), [10, 20]);
});

test('an unpainted face stays pencil-only and the stroke expires', () => {
  const face = measureFaceOutline(contour, 'none');
  assert.deepEqual(recordStroke(face, 0.2).colors, [PALETTE.paper, PALETTE.pencil]);
  assert.deepEqual(recordStroke(face, 0.6), { lines: [], colors: [] });
});
