import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
const dt = 1 / 60;
function paint() {
  const g = new CoreGame(T, { seed: 7, startWindow: 1 });
  g.start();
  g.entities = [];
  return g;
}
function cut(g, n, shots = 0) {
  for (let i = 0; i < n; i++) g.spawn('pixel', 500 + i, 350);
  for (let i = 0; i < shots; i++) g.spawn('paint', 500 + i, 350, { vx: 0, vy: 0 });
  g._resolveLoop({ loop: [{x:400,y:250},{x:600,y:250},{x:600,y:450},{x:400,y:450}],
    centroid: {x:500,y:350}, closedBy: 'cross' });
  g._ripGauge();
}

test('PAINT time alone cannot open the exit. A live enemy loop finishes the rescue', () => {
  const g = paint();
  cut(g, 0, 1);
  g.windowTime = 99.99;
  g._ripGauge();
  assert.equal(g.rip, 0.25);
  g.windowTime = 100;
  g._ripGauge();
  assert.equal(g.rip, 40);
  assert.equal(g.tearSources.assist, 39.75);
  cut(g, 0, 1);
  for (let i = 0; i < 10; i++) g._kill(g.spawn('pixel', 800, 500), 'dash');
  g._ripGauge();
  assert.equal(g.rip, 40);
  assert.equal(g.exitSpawned, false);
  cut(g, 1);
  assert.equal(g.rip, 50);
  assert.equal(g.count('new3d'), 1);
  assert.equal(Object.values(g.debugState().tearSources).reduce((a,b) => a+b), 50);
});

test('only directly looped enemies earn combo protection and time multipliers', () => {
  for (const [n, expected, shield] of [[1,1,0],[2,2,0],[3,4,0.3],[5,7,0.5],[8,12,0.7],[12,18,0.7]]) {
    const g = paint();
    cut(g,n);
    assert.equal(g.rip, expected);
    assert.equal(g.player.invuln, shield);
  }
  for (const [sec, factor] of [[59,1],[60,1.5],[80,2]]) {
    const g = paint();
    g.windowTime = sec;
    g.spawn('pixel', 605, 350);
    cut(g,1,3);
    assert.equal(g.tearSources.blast, 1);
    assert.equal(g.rip, factor + 0.75 + 1);
    assert.equal(g.player.invuln, 0);
  }
});

test('one dash displays its total once, with stage-local accounting', () => {
  const g = paint();
  for (let i = 1; i <= 3; i++) g.spawn('pixel', g.player.x + i * 25, g.player.y);
  g.step(dt, { x: 1, dash: true });
  for (let i = 0; i < 20; i++) g.step(dt);
  assert.equal(g.stats.dashKills, 3);
  assert.equal(g.rip, 3);
  assert.equal(g.debugState().tearSources.dash, 3);
  assert.deepEqual(g.events.filter(e => e.type === 'dashTear').map(e => e.amount), [3]);
  g._enterWindow(2);
  assert.equal(g.tearSources.dash, 0);
});

test('a cut guards the remaining stroke, but a passing shot still hits the player', () => {
  const g = paint();
  const {x,y} = g.player;
  g.trail.reset(x-300,y);
  for (let i = 285; i >= 0; i -= 15) g.trail.update(0,x-i,y);
  function shot(offset) {
    const e = g.spawn('paint', x-offset, y, {vx:0,vy:0});
    g._contacts();
    return e;
  }
  shot(250);
  g.time += 0.36;
  shot(200);
  assert.equal(g.stats.trailCuts, 1);
  g.time += 0.64;
  assert.equal(shot(150).dead, false);
  assert.equal(g.stats.trailCuts, 1);
  g.time += 0.02;
  shot(90);
  assert.equal(g.stats.trailCuts, 2);
  shot(0);
  assert.equal(g.stats.hits, 1);
  assert.equal(g.trail.guardUntil, 0);
});

test('pixel population is capped and exit opening clears a path without scoring kills', () => {
  const g = paint();
  for (let i = 0; i < 23; i++) g.spawn('pixel', 480, 300);
  g.timers.pixel = 0;
  g.window.update(g,dt);
  assert.equal(g.count('pixel'),24);
  const brush = g.spawn('brush', 200, 200, { fireIn:0 });
  g._updateEntities(dt);
  assert.equal(g.count('paint'),3);
  brush.fireIn = 0.1;
  g.rip = 50;
  g._ripGauge();
  assert.equal(g.count('paint'),0);
  assert.equal(g.count('pixel'),24);
  assert.ok(g.timers.pixel >= 3 && brush.fireIn >= 2 && g.player.invuln >= 1);
  assert.equal(g.score,0);
  const edge = {x:130,y:166};
  const e = g.spawn('pixel', 120, 165);
  g.window.openExit(g,edge);
  assert.ok(Math.hypot(e.x-edge.x,e.y-edge.y) >= 179.99);
  assert.ok(e.x >= g.arena.x && e.y >= g.arena.y);
});
