import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createAugmentState } from '../src/augments.js';
import { makeFaceHistory } from '../src/legacy.js';
import { GameEngine } from '../src/engine.js';
import { Stage2D } from '../src/stage2d.js';

const balance = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url)));
const dt = 1 / 60;
const noop = () => {};
globalThis.document = { createElement: () => ({}) };

function stageWith(marks = { pins: [], smudges: [] }) {
  const g = Object.assign(Object.create(GameEngine.prototype), {
    balance, choice: { active: false }, augmentState: createAugmentState(), augmentsEnabled: false,
    faceHistory: makeFaceHistory(), playStartedAt: null, mode: '2d', ink: 3, score: 0, combo: 0, comboMax: 1, timeMs: 0, quills: 0, quillsTotal: 0,
    quillsSpent: 0, vertices: 0, dotsCollectedTotal: 0, purifiedCount: 0, legacyMarks: marks, selectedColor: 'ink',
    invulnTimer: 0, hitCount: 0, rand: () => 0.95, traits: new Set(), facesTotal: 0, firstFaceCloseMs: null,
    scoreBreakdown: { faces: 0, purified: 0, vertices: 0, quills: 0, enemies: 0, drops: 0, boss: 0 },
    collectedFaces: [], facesByColor: {}, dropsByColor: { ink: 0, cobalt: 0, ochre: 0, vermilion: 0 },
    dropsCollectedByColor: {}, trackLog: [], particles: { burst: noop, ring: noop, floatText: noop },
    audio: { playFaceClose: noop, playEvolve: noop, playPickup: noop, playHit: noop, playRollBeat: noop },
    hud: { queueToast: noop, showNotice: noop, setFrame: noop }, track(name, detail) { this.trackLog.push({ name, ...detail }); },
    triggerEvolution: noop, finishRun() { this.mode = 'result'; }, on2DComplete() { this.mode = 'fold'; },
  });
  const s = new Stage2D(g);
  s.enter(640, 360);
  s.drops.length = 0;
  s.enemies.length = 0;
  return s;
}

function tick(s, n = 1, input = {}) {
  for (let i = 0; i < n && s.game.mode === '2d'; i++) {
    s.game.timeMs += dt * 1000;
    s.game.invulnTimer = Math.max(0, s.game.invulnTimer - dt);
    s.update(dt, input);
  }
}
function box(x, y, halfWidth = 49, halfHeight = halfWidth) {
  return [{ x: x - halfWidth, y: y - halfHeight }, { x: x + halfWidth, y: y - halfHeight },
    { x: x + halfWidth, y: y + halfHeight }, { x: x - halfWidth, y: y + halfHeight }];
}
function start(s) {
  s.game.completeness = 85; tick(s);
  assert.ok(s.eraser);
}
function until(s, condition, maxFrames = 300) {
  for (let i = 0; i < maxFrames && !condition(s); i++) tick(s);
  assert.ok(condition(s), 'condition never became true');
}

test('the normal exit stays closed at 60%; an exact 85 or the total run clock starts the eraser once', () => {
  const s = stageWith();
  s.x = s.b.P2_RED_DOT_POS.x; s.y = s.b.P2_RED_DOT_POS.y;
  s.game.completeness = 60; tick(s);
  assert.equal(s.eraser, null);
  assert.equal(s.redDotActive, false);
  assert.equal(s.game.mode, '2d');
  s.game.completeness = 85; tick(s, 2);
  assert.equal(s.eraser.hp, 3);
  assert.equal(s.game.trackLog.filter(e => e.name === 'eraser_start').length, 1);
  const slow = stageWith(); slow.game.timeMs = 149960; tick(slow);
  assert.equal(slow.eraser, null);
  tick(slow, 2);
  assert.ok(slow.game.completeness >= 85);
  assert.equal(slow.game.trackLog[0].by, 'time');
});

test('three valid loops on three different openings unlock the dot; touching it is a separate action', () => {
  const s = stageWith(); start(s);
  for (const hp of [2, 1, 0]) {
    until(s, s => s.eraser.exposed);
    const { x, y } = s.eraser.heart;
    assert.equal(s._tryCommitFace(box(x, y), { closedBy: 'cross' }), true);
    assert.equal(s.eraser.hp, hp);
    assert.equal(s.eraser.hit(s), false, 'at most one hit per opening');
    assert.equal(s.redDotActive, !hp);
  }
  assert.equal(s.game.facesTotal, 3);
  assert.equal(s.game.facesByColor.none, 3);
  assert.equal(s.game.scoreBreakdown.boss, 3000);
  assert.ok(s.game.completeness >= 90);
  assert.ok(s.game.timeMs < 10000);
  assert.equal(s.game.mode, '2d');
  s.x = s.b.P2_RED_DOT_POS.x; s.y = s.b.P2_RED_DOT_POS.y;
  tick(s);
  assert.equal(s.game.mode, 'fold');
});

test('loops outside the heart or with insufficient area cannot damage it; two misses shorten the next cycle', () => {
  const s = stageWith(); start(s);
  const boss = s.eraser;
  assert.equal(s._strikeHeart(box(boss.heart.x, boss.heart.y)), false);
  until(s, s => s.eraser.exposed);
  assert.equal(s._tryCommitFace(box(boss.heart.x, boss.heart.y, 12)), false);
  assert.equal(s._tryCommitFace(box(180, 580)), true);
  assert.equal(boss.hp, 3);
  until(s, s => s.eraser.misses === 2);
  assert.ok(Math.abs(boss.opensAt - 4.7) < 0.001);
  assert.equal(s.redDotActive, false);
});

test('each selected pigment pays for one valid boss face; a 3,999-pixel loop spends and registers nothing', () => {
  for (const color of ['ink', 'vermilion', 'cobalt', 'ochre']) {
    const s = stageWith(), g = s.game;
    g.generation = 3;
    g.addDropToInventory(color);
    assert.equal(g.selectColor(color), true);
    start(s);
    until(s, stage => stage.eraser.exposed);
    const { x, y } = s.eraser.heart;

    assert.equal(s._tryCommitFace(box(x, y, 64.5, 15.5), { closedBy: 'cross' }), false);
    assert.equal(s.eraser.hp, 3);
    assert.equal(g.dropsByColor[color], 1);
    assert.equal(g.collectedFaces.length, 0);
    assert.equal(s.closedPolys.length, 0);
    assert.equal(g.firstFaceCloseMs, null);

    assert.equal(s._tryCommitFace(box(x, y, 40, 25), { closedBy: 'cross' }), true);
    assert.equal(s.eraser.hp, 2);
    assert.equal(g.dropsByColor[color], 0);
    assert.equal(g.collectedFaces[0].areaPx2, 4000);
    assert.equal(g.collectedFaces[0].elementColor, color);
    assert.equal(s.closedPolys[0].color, color);
    assert.equal(g.firstImprint.color, color);

    until(s, stage => stage.eraser.exposed);
    const next = s.eraser.heart;
    assert.equal(s._tryCommitFace(box(next.x, next.y), { closedBy: 'cross' }), true);
    assert.equal(s.eraser.hp, 1);
    assert.equal(s.closedPolys[1].color, 'none');
    assert.equal(g.facesByColor.none, 1);
    assert.equal(g.totalDropsRemaining, 0);
  }
});

test('the sweep trims trail and ward only, charge locks its aim, and one volley produces eight slow homing crumbs', () => {
  const s = stageWith(); start(s);
  const b = s.eraser;
  const x = b.to.x, y = b.to.y;
  s.trail = [{ x: x - 120, y, age: 0 }, { x, y, age: 0 }, { x: x - 70, y: y + 90, age: 0 }];
  s.ward = { x, y, r: 30, life: 4, absorbLeft: 3 };
  until(s, s => s.eraser.pattern === 'charge');
  assert.equal(s.ward, null);
  assert.ok(!s.trail.some(p => p.x === x && p.y === y));
  assert.equal(s.game.collectedFaces.length, 0);
  const aim = { ...b.to };
  s.x = 170; s.y = 590;
  until(s, s => s.eraser.pattern === 'crumbs');
  assert.deepEqual(b.to, aim);
  assert.equal(s.game.ink, 3);
  assert.equal(s.bullets.filter(p => p.crumb).length, 8);
  const bullet = s.bullets[0]; const oldAngle = Math.atan2(bullet.vy, bullet.vx);
  tick(s, 34);
  assert.notEqual(Math.atan2(bullet.vy, bullet.vx), oldAngle);
});

test('a filled sheet still allows timed heart tracings without duplicating an archived face or its rewards', () => {
  const s = stageWith();
  s.closedMask.fill(1);
  s.game.generation = 3;
  s.game.addDropToInventory('cobalt', 3);
  start(s);
  for (let i = 0; i < 3; i++) {
    until(s, s => s.eraser.exposed);
    assert.equal(s.eraser.heart.traceOnly, true);
    const p = s.eraser.heart;
    assert.equal(s._tryCommitFace(box(p.x, p.y), { closedBy: 'cross' }), 'rejected');
  }
  assert.equal(s.game.facesTotal, 0);
  assert.equal(s.game.dropsByColor.cobalt, 3);
  assert.equal(s.game.collectedFaces.length, 0);
  assert.equal(s.closedPolys.length, 0);
  assert.equal(s.game.scoreBreakdown.faces, 0);
  assert.equal(s.game.scoreBreakdown.boss, 3000);
  assert.equal(s.redDotActive, true);
});

test('a fatal hit on the threshold takes precedence, and a fresh 2D run has no stale boss or gate', () => {
  const s = stageWith();
  s.game.completeness = 85; s.game.ink = 1;
  s.bullets.push({ x: s.x, y: s.y, vx: 0, vy: 0, life: 1, r: 4 });
  tick(s);
  assert.equal(s.game.mode, 'result');
  assert.equal(s.eraser, null);
  const fresh = stageWith(); start(fresh); fresh.redDotActive = true; fresh.enter(200, 300);
  assert.equal(fresh.eraser, null);
  assert.equal(fresh.redDotActive, false);
});

test('purifying a pin and a smudge in one uncolored face grants one multiplier and consumes each mark once', () => {
  const s = stageWith({ pins: [{ x: 330, y: 360 }], smudges: [{ x: 350, y: 380 }] });
  s.game.ink = 1;
  const loop = box(340, 370, 50);
  assert.equal(s._tryCommitFace(loop, { closedBy: 'cross' }), true);
  assert.equal(s.game.collectedFaces[0].elementColor, 'none');
  assert.equal(s.game.collectedFaces[0].purified, true);
  assert.equal(s.game.purifiedCount, 2);
  assert.equal(s.game.ink, 2);
  assert.equal(s.game.dropsByColor.ink, 2);
  assert.equal(s.game.completeness, 12);
  assert.equal(s.game.scoreBreakdown.faces, 390);
  assert.equal(s.game.scoreBreakdown.purified, 195);
  assert.equal(s.getEntities().marks.length, 0);
  assert.equal(s._tryCommitFace(loop), 'rejected');
  assert.equal(s.game.purifiedCount, 2);
  assert.equal(s.game.ink, 2);
});

test('legacy records only real 0D/1D hits and the first three 1D pins', () => {
  const s = stageWith(), g = s.game;
  g.mode = '1d';
  for (let i = 0; i < 4; i++) g.addVertex(i * 50, 220);
  assert.equal(g.legacyMarks.pins.length, 3);
  for (let i = 0; i < 6; i++) {
    g.mode = i < 3 ? '0d' : '1d'; g.ink = 3; g.invulnTimer = 0;
    assert.equal(g.damageEye(120 + i, 220), true);
    assert.equal(g.damageEye(35, 44), false);
  }
  assert.equal(g.legacyMarks.smudges.length, 5);
  assert.equal(g.legacyMarks.smudges[0].x, 121);
  g.mode = '2d'; g.invulnTimer = 0; g.damageEye(2, 3); g.addVertex(3, 4);
  assert.equal(g.legacyMarks.smudges.length, 5);
  assert.equal(g.legacyMarks.pins.length, 3);
});

test('a closed ink edge sends approaching gray dots back; an uncolored face has no rebound', () => {
  for (const color of ['ink', 'none']) {
    const s = stageWith();
    s.game.generation = 3;
    s.game.dropsByColor.ink = color === 'ink' ? 1 : 0;
    assert.equal(s._tryCommitFace(box(600, 370, 60), { closedBy: 'cross' }), true);
    const gray = { type: 'gray', x: 539.4, y: 366, r: 8 };
    s.x = 800; s.y = 366;
    s.enemies = [gray]; s._updateEnemies(dt); s._updateEnemies(dt);
    assert.equal(gray.x < 539.4, color === 'ink');
    assert.equal(s.colorEffects.ink, color === 'ink' ? 1 : 0);
  }
});

test('a hostile shot crosses a cobalt trail and physically reverses without damaging the eye', () => {
  const s = stageWith();
  s.game.selectedColor = 'cobalt'; s.game.dropsByColor.cobalt = 2;
  s.trail = [{ x: 300, y: 100 }, { x: 300, y: 260 }];
  const bullet = { x: 295, y: 180, vx: 280, vy: 0, r: 5, life: 3 };
  s.bullets = [bullet]; s.x = 320; s.y = 180;
  s._updateBullets(0.05);
  assert.equal(s.bullets.length, 1);
  assert.ok(bullet.vx < 0 && bullet.deflected);
  s.x = 290; s._updateBullets(0.04);
  assert.ok(bullet.x < 300);
  assert.equal(s.game.ink, 3);
  assert.equal(s.colorEffects.cobalt, 1);
});

test('vermilion burns beyond a closed edge, ochre collects drops up to 120 px from the edge', () => {
  const red = stageWith();
  red.game.generation = 3;
  red.game.selectedColor = 'vermilion'; red.game.dropsByColor.vermilion = 2;
  red.enemies = [{ x: 779, y: 370, type: 'watcher' }, { x: 781, y: 370, type: 'watcher' }];
  assert.equal(red._tryCommitFace(box(620, 370, 80), { closedBy: 'cross' }), true);
  assert.deepEqual(red.enemies.map(e => e.x), [781]);
  assert.equal(red.colorEffects.vermilion, 1);
  const gold = stageWith();
  gold.game.generation = 3;
  gold.game.selectedColor = 'ochre'; gold.game.dropsByColor.ochre = 2;
  gold.drops = [{ x: 819, y: 375, color: 'ink' }, { x: 821, y: 375, color: 'ink' }];
  assert.equal(gold._tryCommitFace(box(620, 370, 80), { closedBy: 'cross' }), true);
  assert.deepEqual(gold.drops.map(d => d.x), [821]);
  assert.equal(gold.colorEffects.ochre, 1);
});

test('after eight seconds the first-face assist joins only a real 3,000-pixel trail; cleanup and rewards occur once', () => {
  const s = stageWith({ pins: [{ x: 625, y: 351 }], smudges: [] });
  s.game.ink = 1;
  s.game.addDropToInventory('vermilion');
  s.game.timeMs = 7990;
  // A straight stroke still has zero area. Failing here must not spend the assist.
  s.trail = [{ x: 540, y: 360, age: 0 }, { x: 590, y: 360, age: 0 }, { x: 640, y: 360, age: 0 }];
  tick(s);
  assert.equal(s.game.facesTotal, 0);
  const almost = [{ x: 540.1, y: 360 }, { x: 640, y: 300 }, { x: 640, y: 360 }];
  s.trail = almost.map(p => ({ ...p, age: 0 })); tick(s);
  assert.equal(s.game.facesTotal, 0, '2,997 square pixels are too small');
  const triangle = [{ x: 540, y: 360 }, { x: 640, y: 300 }, { x: 640, y: 360 }];
  assert.equal(s._tryCommitFace(triangle, { closedBy: 'cross' }), false, 'direct minimum is still 4,000');
  s.trail = triangle.map(p => ({ ...p, age: 0 })); tick(s);
  const first = s.game.collectedFaces[0];
  assert.equal(first.areaPx2, 3000);
  assert.equal(first.closedBy, 'auto');
  assert.equal(first.elementColor, 'none');
  assert.equal(s.closedPolys[0].color, 'none');
  assert.equal(s.game.dropsByColor.vermilion, 1);
  assert.equal(first.purified, true);
  assert.equal(s.game.ink, 2);
  assert.equal(s.game.firstFaceCloseMethod, 'auto');
  assert.equal(s.game.purifiedCount, 1);
  assert.equal(s.trail.length, 1);
  assert.ok(s.closedMask.some(cell => cell === 1), 'assisted area is occupied');
  s.trail = box(640, 360, 70).map(p => ({ ...p, age: 0 }));
  s.x = s.trail.at(-1).x; s.y = s.trail.at(-1).y;
  tick(s, 4);
  assert.equal(s.game.trackLog.filter(e => e.name === 'first_face_assist').length, 1);
  assert.equal(s.game.facesTotal, 1);
});

test('a manual close wins at the deadline; an assisted array can never strike a boss', () => {
  const s = stageWith(); s.game.timeMs = 7999;
  s._tryCommitFace(box(410, 370), { closedBy: 'snap' });
  tick(s, 5);
  assert.equal(s.game.firstFaceCloseMethod, 'snap');
  assert.equal(s.game.trackLog.some(e => e.name === 'first_face_assist'), false);
  start(s);
  until(s, s => s.eraser.exposed);
  const p = s.eraser.heart;
  assert.equal(s._tryCommitFace(box(p.x, p.y), { closedBy: 'auto' }), false);
  assert.equal(s.eraser.hp, 3);
  assert.equal(s.game.facesTotal, 1);
});

test('even a single transition pin earned at the 1D travel limit fits inside a reachable 2D loop', () => {
  const s = stageWith({ pins: [{ x: 40, y: 44 }], smudges: [] });
  const loop = [{ x: 45, y: 47 }, { x: 145, y: 47 }, { x: 145, y: 140 }, { x: 45, y: 140 }];
  s._tryCommitFace(loop, { closedBy: 'cross' });
  assert.equal(s.game.purifiedCount, 1);
  assert.deepEqual(s.game.legacyMarks.pins, [{ x: 40, y: 44 }]);
});
