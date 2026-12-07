import test from 'node:test';
import assert from 'node:assert/strict';
import { LegacySupport } from '../src/legacy-support.js';

function makeStage(x = 1.2, z = 0) {
  const enemy = { x, y: 0, z, id: 'star_0', alive: true, stun: 0 };
  return {
    game: { timeMs: 0, track() {} }, player: { x: 0, y: 0, z: 0, faceX: 1, faceZ: 0 },
    halfW: 6.4, halfD: 3.6, xMax: 4.9, parts: [], enemies: [enemy], _groundAt: () => 0,
    _nearestEnemy(x, y, z, radius) {
      return this.enemies.find(e => e.alive && Math.hypot(e.x-x, e.y+0.35-y, e.z-z) < radius);
    },
    _killEnemy(e) { e.alive = false; },
  };
}

function advance(support, stage, seconds) {
  for (let k = 0; k < Math.round(seconds * 60); k++) support.update(stage, 1/60);
}

test('triangle gives a warning before three neutral planes hit without spending parts', () => {
  const stage = makeStage(2);
  const support = new LegacySupport('triangle');
  advance(support, stage, 17.5);
  assert.equal(support.active, null);
  advance(support, stage, 1);
  assert.equal(support.active.planes.length, 3);
  assert.ok(stage.enemies[0].alive);
  advance(support, stage, 2);
  assert.equal(stage.enemies[0].alive, false);
  assert.deepEqual(stage.parts, []);
});

test('square pushes a contacted enemy, intercepts exactly three crossing wads, and expires', () => {
  const stage = makeStage();
  const support = new LegacySupport('square');
  advance(support, stage, 20.1);
  assert.ok(stage.enemies[0].x > 1.2);
  assert.equal(support.blockBullet({ x: 2.3, y: 0.45, z: 0 }), false);
  for (let i = 0; i < 3; i++) assert.ok(support.blockBullet({ x: 1.2, y: 0.45, z: 0.1 }));
  assert.equal(support.blockBullet({ x: 1.2, y: 0.45, z: 0.1 }), false);
  advance(support, stage, 0.1);
  assert.equal(support.active, null);
  support.activate(stage);
  advance(support, stage, 5.1);
  assert.equal(support.active, null);
});

test('a poly crane homes to one enemy after 15s; empty fields consume no resources', () => {
  const stage = makeStage(3);
  const support = new LegacySupport('poly');
  advance(support, stage, 14.8);
  assert.equal(support.active, null);
  advance(support, stage, 0.4);
  assert.ok(support.active);
  advance(support, stage, 1.2);
  assert.equal(stage.enemies[0].alive, false);
  assert.equal(support.active, null);
  advance(support, stage, 15);
  assert.equal(support.active, null);
  assert.deepEqual(stage.parts, []);
});

for (const [shape, period] of [['triangle', 18], ['poly', 15]]) {
  test(`${shape} stays ready on an empty field and restarts its period when a target returns`, () => {
    const stage = makeStage(2);
    const support = new LegacySupport(shape);
    const enemy = stage.enemies[0];
    const launches = [];
    stage.game.track = (name, detail) => launches.push([name, detail.shape]);
    const launch = ['legacy_support', shape];
    const tick = 1 / 60;

    advance(support, stage, period - tick);
    assert.deepEqual(launches, []);
    support.update(stage, tick);
    assert.deepEqual(launches, [launch]);

    // The first attack clears the field, which then remains empty across two deadlines.
    advance(support, stage, period * 2 + 2.5);
    assert.equal(enemy.alive, false);
    assert.equal(support.active, null);
    assert.deepEqual(launches, [launch]);

    enemy.alive = true;
    support.update(stage, tick);
    assert.deepEqual(launches, [launch, launch]);
    assert.ok(support.active);

    // Refill the field again before the next deadline. Waiting earned no extra casts.
    advance(support, stage, 3);
    assert.equal(enemy.alive, false);
    enemy.alive = true;
    advance(support, stage, period - 3 - tick);
    assert.deepEqual(launches, [launch, launch]);
    support.update(stage, tick);
    assert.deepEqual(launches, [launch, launch, launch]);
  });
}

test('a square still raises its wall every 20 seconds on an empty field', () => {
  const stage = makeStage();
  stage.enemies = [];
  const support = new LegacySupport('square');
  const tick = 1 / 60;

  for (let cycle = 0; cycle < 2; cycle++) {
    advance(support, stage, 20 - tick);
    assert.equal(support.active, null);
    support.update(stage, tick);
    assert.equal(support.active.charges, 3);
  }
});
