import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { INK, tickInk } from '../src/v2/ink-return.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
const make = (opts = {}) => new CoreGame(T, { startWindow: 1, noAugments: true, seed: 17, inkReturn: true, ...opts });
const cut = (g, closedBy = 'snap') => g._resolveLoop({
  loop: [{ x: 480, y: 280 }, { x: 660, y: 280 }, { x: 660, y: 470 }, { x: 480, y: 470 }],
  area: 34200, centroid: { x: 570, y: 375 }, closedBy,
});
const empty = () => {
  const g = make();
  g.entities = [];
  g.inkRoom.lesson = null;
  g.start();
  return g;
};
const shot = (g, color = 'vermilion', source = { inkSource: 20 }) =>
  g.spawn('paint', 580, 380, { vx: -100, color, ...source });

test('first PAINT lesson warns, then replaces the fan with one slow classified shot, only once per run', () => {
  const g = make({ route: true });
  assert.equal(g.inkRoom.lesson?.brush.color, 'vermilion');
  g.start();
  for (let i = 0; i < 124; i++) g.step(1 / 60);
  assert.equal(g.events.filter(e => e.type === 'inkWarning').length, 1);
  assert.equal(g.events.filter(e => e.type === 'inkLesson').length, 1);
  const e = g.entities.find(e => e.inkLesson);
  assert.ok(e);
  assert.ok(Math.abs(Math.hypot(e.vx, e.vy) - INK.lessonSpeed) < 1e-7);
  assert.equal(g.entities.filter(e => e.kind === 'paint').length, 1);
  g._enterWindow(1);
  assert.equal(g.inkRoom.lesson, null);
  g.reset(17);
  assert.ok(g.inkRoom.lesson);
});

test('manual loop returns at most one eligible shot; captured siblings retain normal cut credit', () => {
  const g = empty();
  shot(g); shot(g); shot(g, 'cobalt'); shot(g, 'vermilion', {});
  cut(g, 'cross');
  assert.equal(g.inkRoom.shots.length, 1);
  assert.equal(g.stats.captures, 4);
  assert.equal(g.rip, 1);
  assert.equal(g.events.filter(e => e.type === 'inkReturn').length, 1);
});

test('non-manual and door loops never launch a return', () => {
  const g = empty();
  shot(g);
  cut(g, 'auto');
  assert.equal(g.inkRoom.shots.length, 0);
  shot(g);
  g.spawn('new3d', 560, 370);
  cut(g);
  assert.equal(g.inkRoom.shots.length, 0);
});

test('ballistic return holds briefly then interrupts only a live brush; no bonus score, tear or harm', () => {
  const g = empty();
  const e = g.spawn('brush', 776, 382);
  e.fireIn = 0.01;
  shot(g);
  cut(g);
  const score = g.score, rip = g.rip, ink = g.player.ink;
  const s = g.inkRoom.shots[0];
  tickInk(g, 0.07);
  assert.equal(s.x, 580);
  assert.ok(s.dx > 0.99);
  for (let i = 0; i < 30; i++) tickInk(g, 1 / 60);
  assert.equal(g.inkRoom.shots.length, 0);
  assert.equal(e.fireIn, INK.interrupt);
  assert.ok(!e.dead);
  assert.deepEqual([g.score, g.rip, g.player.ink], [score, rip, ink]);
  assert.equal(g.events.filter(e => e.type === 'inkReturnHit').length, 1);
});

test('missed return expires, never homes, and room transition clears the effect', () => {
  const g = empty();
  const e = g.spawn('brush', 780, 382);
  shot(g);
  cut(g);
  e.y += 120;
  for (let i = 0; i < 120; i++) tickInk(g, 1 / 60);
  assert.equal(g.inkRoom.shots.length, 0);
  assert.ok(!g.events.some(e => e.type === 'inkReturnHit'));
  shot(g);
  cut(g);
  g._enterWindow(2);
  assert.equal(g.inkRoom, null);
});

test('OFF preserves prior PAINT behavior; TXT and VIEWPORT never initialize the rule', () => {
  const g = make({ inkReturn: false });
  assert.equal(g.inkRoom, null);
  shot(g);
  cut(g);
  assert.ok(!g.events.some(e => e.type.startsWith('inkReturn')));
  for (const startWindow of [0, 2]) assert.equal(make({ startWindow }).inkRoom, null);
});

test('seed 17: ordinary movement closes a loop around the live lesson shot, then it hits the brush', () => {
  const g = make({ route: true, difficulty: 'normal' });
  const advance = (n, x = 0, y = 0) => { for (let f = 0; f < n; f++) g.step(1 / 60, { x, y }); };
  g.start();
  advance(294);
  for (const [x, y] of [[0, 1], [-1, 0], [0, -1], [1, 0]]) advance(18, x, y);
  advance(90);
  const sequence = g.events.filter(e => e.type.startsWith('ink')).map(e => e.type);
  assert.deepEqual(sequence, ['inkWarning', 'inkLesson', 'inkReturn', 'inkReturnHit']);
  assert.equal(g.windowName, 'paint');
  assert.equal(g.mode, 'play');
});

test('missing the opening shot never pauses or blocks play', () => {
  const g = make({ route: true, difficulty: 'normal' });
  g.start();
  for (let f = 0; f < 420; f++) g.step(1 / 60);
  assert.equal(g.mode, 'play');
  assert.ok(g.windowTime > 5.9);
  assert.equal(g.inkRoom.lesson, null);
  assert.ok(!g.events.some(e => e.type === 'inkReturn'));
});
