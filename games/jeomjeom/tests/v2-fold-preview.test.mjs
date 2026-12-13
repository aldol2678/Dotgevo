import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { FoldPreview, previewShape } from '../src/v2/fold-preview.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;

function partial(n = 4) {
  const g = new CoreGame(T, { startWindow: 1, seed: 3 });
  g.start();
  g.entities = [];
  g.spawn('pixel', 600, 360);
  const vertices = Array.from({length:n}, (_, i) => {
    const a = 2 * Math.PI * i / n;
    return {x:600 + 130 * Math.cos(a), y:360 + 130 * Math.sin(a)};
  });
  g.trail.reset(vertices[0].x, vertices[0].y);
  for (let i=1; i<n; i++) {
    const a = vertices[i-1], b = vertices[i];
    const count = Math.floor(Math.hypot(b.x - a.x, b.y - a.y) / 14);
    for (let j=1; j<=count; j++) {
      g.trail.update(0, a.x + (b.x-a.x)*j/count, a.y + (b.y-a.y)*j/count);
    }
  }
  Object.assign(g.player, vertices.at(-1));
  return g;
}

test('the forecast agrees with actual closures for three shapes without modifying the run', () => {
  for (const [n, expected] of [[3,'triangle'], [4,'square'], [6,'poly']]) {
    const g = partial(n);
    const before = JSON.stringify(g);
    assert.equal(previewShape(g), expected);
    assert.equal(JSON.stringify(g), before);
    const p = g.player, first = g.trail.points[0];
    const dx = first.x-p.x, dy = first.y-p.y, d = Math.hypot(dx,dy);
    for (let i=0; i<60 && !g.fold; i++) g.step(1/60, {x:dx/d, y:dy/d});
    assert.equal(g.fold?.shape, expected);
    assert.equal(previewShape(g), null);
  }
});

test('a projectile, tool, dead enemy, exit, expired return or cooldown cannot promise a fold', () => {
  const g = partial();
  g.entities[0].dead = true;
  g.spawn('paint',600,360);
  g.spawn('layer_eye',600,360);
  assert.equal(previewShape(g), null);
  g.entities[0].dead = false;
  g.foldTimer = 0.5;
  assert.equal(previewShape(g), null);
  g.foldTimer = 0;
  const exit = g.spawn('new3d',600,360);
  assert.equal(previewShape(g), null);
  exit.dead = true;
  assert.equal(previewShape(g), 'square');
  g.trail.points.forEach(p => p.age = g.trail.o.life);
  assert.equal(previewShape(g), null);
});

test('preview waits for two matching samples and clears on reset or window change', () => {
  const g = partial();
  const view = new FoldPreview();
  assert.equal(view.update(g), null);
  g.time += 0.06;
  assert.equal(view.update(g), 'square');
  g.trail.reset(g.player.x, g.player.y);
  assert.equal(view.update(g), null);
  g._enterWindow(2);
  assert.equal(view.update(g), null);
});
