import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { distToSegment } from '../src/v2/lasso.js';
import { brushPose, capsule, ToolEffects } from '../src/v2/tool-effects.js';

const tuning = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
function scene() {
  const g = new CoreGame(tuning, { startWindow: 1, seed: 7 });
  g.start();
  g.entities = [];
  const brush = g.spawn('brush', 200, 200, { fireIn: 0, color: 'cobalt' });
  return { g, brush };
}

test('paint splashes match the actual fan and its central direction', () => {
  const { g, brush } = scene();
  g.step(1 / 60);
  const shots = g.entities.filter(e => e.kind === 'paint');
  const fan = g.events.find(e => e.type === 'paintFan');
  assert.equal(shots.length, g.WT.PAINT_FAN);
  assert.equal(fan.color, brush.color);
  assert.equal(fan.x, brush.x);
  assert.equal(fan.y, brush.y);
  const mid = shots[Math.floor(shots.length / 2)];
  assert.ok(Math.abs(fan.angle - Math.atan2(mid.vy, mid.vx)) < 1e-8);
  const pose = brushPose({ ...brush, fireIn: 0 }, g, true);
  assert.ok(Math.abs(Math.sin(pose.angle) - Math.cos(fan.angle)) < 1e-8);
  assert.ok(Math.abs(-Math.cos(pose.angle) - Math.sin(fan.angle)) < 1e-8);
});

test('hidden shots, a frozen brush and an exhausted pool never emit a false splash', () => {
  for (const reason of ['eye', 'freeze', 'full']) {
    const { g, brush } = scene();
    if (reason === 'full') g.T = { ...tuning, ENTITY_CAP: 1 };
    else {
      g.buffs[reason] = 1;
      assert.equal(brushPose(brush, g, false).charge, 0);
    }
    g.step(1 / 60);
    assert.equal(g.count('paint'), 0);
    assert.ok(!g.events.some(e => e.type === 'paintFan'));
  }
});

test('eraser outline follows the actual segment including both round ends', () => {
  const width = tuning.VIEWPORT.RUB_W;
  for (const [x2, y2] of [[0, 900], [-300, 400], [900, 0]]) {
    const line = { x1: 0, y1: 0, x2, y2 };
    const edge = capsule(line, width);
    for (const p of edge) {
      assert.ok(Math.abs(distToSegment(p.x, p.y, 0, 0, x2, y2) - width / 2) < 1e-8);
    }
    const along = edge.map(p => (x2 * p.x + y2 * p.y) / Math.hypot(x2, y2));
    assert.ok(Math.abs(Math.min(...along) + width / 2) < 1e-8);
    assert.ok(Math.abs(Math.max(...along) - Math.hypot(x2, y2) - width / 2) < 1e-8);
  }
});

test('a window change discards paint and eraser residue even if time restarts', () => {
  const fx = new ToolEffects();
  fx.consume({ type: 'paintFan', t: 10 });
  fx.consume({ type: 'rub', t: 12 });
  fx.strokes.set(1, { points: [] });
  fx.consume({ type: 'window' });
  assert.equal(fx.splats.length, 0);
  assert.equal(fx.strokes.size, 0);
  assert.equal(fx.rub, null);
});
