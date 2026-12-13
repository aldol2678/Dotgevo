import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { KINDS } from '../src/v2/windows.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
const dt = 1 / 60;
function arena(hp = 3) {
  const g = new CoreGame(T, { startWindow:2, seed:3 });
  g.start();
  g.entities = [];
  g.timers = { bossAt:Infinity, cube:Infinity, gizmoAt:Infinity, extrudeAt:Infinity };
  g.boss = g.spawn('boss', 640, 230, { hp, maxHp:6, stun:0, attackIn:99 });
  return g;
}
function run(g, seconds) {
  for (let i=0; i<Math.ceil(seconds/dt); i++) g.step(dt);
}
function tool(g, kind) {
  KINDS[kind].onCapture({x:350,y:350},g);
}

test('third pillar enters phase 2 once and hit stun really expires', () => {
  const g = arena(6);
  for (let i=0; i<3; i++) {
    tool(g,'extrude');
    assert.ok(g.pillars.at(-1).track);
    run(g,2);
  }
  assert.equal(g.boss.hp,3);
  assert.equal(g.boss.stun,0);
  assert.equal(g.events.filter(e => e.type === 'bossPhase').length,1);
  tool(g,'extrude');
  assert.ok(g.boss.evade);
});

test('the announced dodge stays in the arena, misses once, then permits a tracked retry', () => {
  for (const [x,y] of [[104,140],[1176,616],[640,310]]) {
    const g = arena();
    const b = g.boss;
    Object.assign(b,{x,y});
    Object.assign(g.player, {x:640,y:500});
    tool(g,'extrude');
    const target = {...b.evade};
    run(g,0.6);
    assert.deepEqual([b.x,b.y],[x,y]);
    run(g,0.38);
    assert.deepEqual([b.x,b.y],[target.x,target.y]);
    assert.ok(b.x>=104 && b.x<=1176 && b.y>=140 && b.y<=616);
    assert.equal(b.hp,3);
    assert.ok(b.exposed);
    assert.equal(g.events.filter(e => e.type === 'evade').length,1);
    run(g,2.6);
    assert.equal(g.count('extrude'),1);
    tool(g,'extrude');
    run(g,0.6);
    assert.equal(b.hp,2);
    assert.ok(!b.exposed);
  }
});

test('XYZ holds one lock after stun, redirects a dodge in motion and works in either capture order', () => {
  for (const [first, delay] of [['gizmo',3],['gizmo',0],['extrude',0],['extrude',0.93]]) {
    const g = arena();
    tool(g,first);
    run(g,delay);
    tool(g,first === 'gizmo' ? 'extrude' : 'gizmo');
    run(g,1.3);
    assert.equal(g.boss.hp,2);
    assert.ok(!g.boss.locked && !g.boss.evade);
    assert.equal(g.stats.bossHits,1);
  }
});

test('a post-attack opening allows an immediate strike and closes if unused', () => {
  for (const delay of [0,1.8]) {
    const g = arena();
    g.boss.tele = {type:'summon',t:g.WT.TELEGRAPH_S};
    g.step(dt);
    assert.equal(g.boss.recovery,g.WT.RECOVERY_S);
    run(g,delay);
    tool(g,'extrude');
    assert.equal(g.pillars[0].track,delay === 0);
  }
});

test('enclosing the whole boss during phase 2 can finish a run without tools', () => {
  const g = arena(1);
  g._resolveLoop({loop:[{x:540,y:130},{x:740,y:130},{x:740,y:330},{x:540,y:330}],
    centroid:{x:640,y:230},closedBy:'cross'});
  assert.ok(g.won);
  assert.equal(g.stats.bossHits,1);
});

// The order of use, as measured by tools/viewport-balance.mjs part 1.
test('XYZ before EXTRUDE skips the dodge altogether; EXTRUDE alone is dodged once, then tracks', () => {
  const dodges = (steps) => {
    const g = arena();
    let n = 0;
    for (const step of steps) {
      if (typeof step === 'string') tool(g, step);
      else for (let i = 0; i < Math.ceil(step / dt); i++) { g.step(dt); n += g.events.filter(e => e.type === 'evade').length; g.events.length = 0; }
    }
    return { n, hp: g.boss.hp, extrudes: g.stats.weapons };
  };
  const W = T.VIEWPORT, retry = W.EVADE_WARN_S + W.EVADE_MOVE_S + W.EVADE_RETRY_S;
  assert.deepEqual(dodges(['extrude', retry, 'extrude', 2]), { n: 1, hp: 2, extrudes: 2 });
  assert.deepEqual(dodges(['gizmo', 'extrude', 2]), { n: 0, hp: 2, extrudes: 2 });
  assert.deepEqual(dodges(['gizmo', W.GIZMO_STUN_S + 0.5, 'extrude', 2]), { n: 0, hp: 2, extrudes: 2 });
  assert.deepEqual(dodges(['extrude', 0.3, 'gizmo', 2]), { n: 0, hp: 2, extrudes: 2 });
});
