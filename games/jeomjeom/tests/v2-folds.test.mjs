import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { enemySpeed, finishOf, pattern, tickFold, unfold } from '../src/v2/folds.js';
const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;

function game(card, stage = 1) {
  const g = new CoreGame(T, { seed: 7, startWindow: stage });
  g.start();
  g.entities = [];
  if (card) g.picks.push({ id: card, stage: 1 });
  return g;
}
function outline(n) {
  return Array.from({ length: n }, (_, i) => ({
    x: 480 + 120 * Math.cos((i * 2 * Math.PI) / n),
    y: 300 + 120 * Math.sin((i * 2 * Math.PI) / n),
  }));
}
function cut(g, n, count = 1) {
  for (let i = 0; i < count; i++) g.spawn('pixel', 480 + i * 5, 300);
  g._resolveLoop({ loop: outline(n), centroid: { x: 480, y: 300 }, closedBy: 'cross' });
}
function advance(g, seconds) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    g.time += 1 / 60;
    tickFold(g, 1 / 60);
  }
}

test('v1 shape classes and material choice are independent', () => {
  for (const [n, id] of [
    [3, 'triangle'],
    [4, 'square'],
    [5, 'poly'],
    [8, 'poly'],
  ]) {
    assert.equal(pattern(outline(n), 'cross'), id);
    const g = game('magnetism');
    cut(g, n);
    assert.equal(g.fold.shape, id);
    assert.equal(finishOf(g), 'wash');
  }
});
test('empty loops, tools, bullets and TXT do not summon. A reset clears a fold', () => {
  const txt = game(null, 0);
  cut(txt, 3);
  assert.equal(txt.fold, null);
  const g = game();
  cut(g, 4, 0);
  g.spawn('paint', 480, 300);
  g.spawn('layer_eye', 470, 300);
  cut(g, 3, 0);
  assert.equal(g.fold, null);
  cut(g, 6);
  assert.equal(g.fold.shape, 'poly');
  g.reset();
  assert.deepEqual([g.fold, g.foldTimer, g.imprintShape, g.stats.folds], [null, 0, null, 0]);
});
test('three planes cut nearby shots and strike three distinct enemies. No loop rewards or boss damage', () => {
  const g = game(),
    p = g.player;
  const boss = g.spawn('boss', p.x, p.y, { hp: 5 }),
    tool = g.spawn('extrude', p.x, p.y);
  const bullet = g.spawn('paint', p.x, p.y),
    far = g.spawn('paint', p.x + 200, p.y);
  const mobs = [0, 1, 2, 3].map((i) => g.spawn('pixel', p.x + 120, p.y + i * 25));
  unfold(g, 'triangle', p);
  advance(g, 2);
  assert.equal(mobs.filter((e) => e.dead).length, 3);
  assert.ok(bullet.dead && !far.dead && !tool.dead && !boss.dead);
  assert.deepEqual([g.stats.foldKills, g.stats.foldBlocks, g.refill, g.stats.loops, boss.hp], [3, 1, 0, 0, 5]);
});
test('wall intercepts only three shots, pushes enemies, never moves the exit', () => {
  const g = game(),
    p = g.player;
  const shots = Array.from({ length: 4 }, () => g.spawn('paint', p.x + 23, p.y));
  const mob = g.spawn('pixel', p.x + 20, p.y),
    exit = g.spawn('new3d', p.x, p.y);
  unfold(g, 'square', p);
  advance(g, 0.6);
  assert.equal(shots.filter((s) => s.dead).length, 3);
  assert.equal(mob.x, p.x + 20 + T.FOLD.PUSH);
  assert.equal(exit.x, p.x);
  assert.equal(g.stats.foldBlocks, 3);
});
test('gold reflects once toward a nearby enemy, leaving other live targets intact', () => {
  const g = game('double_stroke'),
    p = g.player;
  const targets = [60, 80].map((dx) => g.spawn('pixel', p.x + dx, p.y));
  for (let i = 0; i < 3; i++) g.spawn('paint', p.x + 35, p.y);
  unfold(g, 'square', p);
  advance(g, 0.2);
  assert.ok(targets[0].dead && !targets[1].dead);
  assert.equal(g.stats.foldKills, 1);
});
test('hanji shield respects the cap and cannot be farmed during the cooldown', () => {
  const g = game('purification');
  cut(g, 3);
  assert.equal(g.player.shield, 20);
  advance(g, 4);
  cut(g, 4);
  assert.equal(g.fold, null);
  g.player.shield = 39;
  advance(g, 4.1);
  cut(g, 5);
  assert.equal(g.player.shield, 40);
  assert.equal(g.stats.folds, 2);
});
test('watercolor only slows nearby minor foes while the fold is live', () => {
  const g = game('magnetism'),
    p = g.player;
  const near = g.spawn('pixel', p.x, p.y);
  unfold(g, 'square', p);
  assert.equal(enemySpeed(g, near), 0.55);
  for (const k of ['boss', 'paint', 'layer_lock']) assert.equal(enemySpeed(g, g.spawn(k, p.x, p.y)), 1);
  assert.equal(enemySpeed(g, g.spawn('pixel', p.x + 200, p.y)), 1);
  advance(g, 5.2);
  assert.equal(enemySpeed(g, near), 1);
});
test('crane stuns at the pulse, hits at most twice and hologram repeats exactly once', () => {
  const g = game('reverberation'),
    p = g.player;
  const targets = [1, 2, 3].map((i) => g.spawn('pixel', p.x + 100, p.y + i * 12));
  unfold(g, 'poly', p);
  advance(g, 0.4);
  assert.equal(g.fold.beats, 0);
  advance(g, 0.15);
  assert.equal(enemySpeed(g, targets[2]), 0);
  g.time += 2;
  assert.equal(enemySpeed(g, targets[2]), 1);
  advance(g, 5);
  assert.equal(g.fold.beats, 2);
  assert.equal(g.stats.foldKills, 2);
});
test('best cut wins even during cooldown. Carry waits for the VIEWPORT card and runs once', () => {
  const g = game('purification');
  cut(g, 3);
  cut(g, 4, 2);
  cut(g, 6, 2);
  assert.equal(g.fold.shape, 'triangle');
  assert.equal(g.imprintShape, 'square');
  g._beginRip(g.player);
  for (let i = 0; i < 130; i++) g.step(1 / 60);
  assert.equal(g.mode, 'augment');
  assert.equal(g.fold, null);
  g.pick(0);
  g.step(1 / 60);
  assert.equal(g.fold.shape, 'square');
  assert.equal(g.fold.finish, 'hanji');
  assert.equal(g.stats.folds, 2);
  assert.equal(g.carryFold, null);
});
