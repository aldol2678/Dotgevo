// Route mode (src/v2/route.js): the opt-in course with a fork in each program. The default run must not notice it.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
import { COPY } from '../src/v2/copy.js';
import { COURSE, ITEMS, NODE_KINDS, RELICS, itemGrant, relicOffer, streamSeed } from '../src/v2/route.js';
import {
  BEST_KEY, LEVEL_KEY, ROUTE_MODE, STAMPS_KEY, bestKey, levelKey, loadBest, loadLevel, loadStamps, recordBest,
  recordStamps, saveLevel, stampsKey, windowTimes,
} from '../src/v2/summary.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const R = T.ROUTE;
const DT = 1 / 60;
const ROUTE_EVENTS = ['map', 'node', 'repair', 'relic', 'rewardOffer', 'item', 'itemRefused', 'itemFound', 'itemSkipped', 'room', 'rulerBlock', 'traceSave', 'flap'];

/** A route run standing in PAINT with nothing on the board. */
function inPaint(opts = {}) {
  const g = new CoreGame(T, { seed: 7, route: true, startWindow: 1, noAugments: true, ...opts });
  g.entities = [];
  quiet(g);
  g.start();
  return g;
}
function quiet(g) {
  g.timers = { line: Infinity, caret: Infinity, scrollAt: Infinity, pixel: Infinity, brush: Infinity, tool: Infinity,
    cube: Infinity, extrudeAt: Infinity, gizmoAt: Infinity, bossAt: Infinity };
}
function circleAround(g, cx, cy, r, maxS = 6) {
  const p = g.player;
  p.x = cx + r; p.y = cy;
  g.trail.reset(p.x, p.y);
  const loopsBefore = g.stats.loops;
  for (let i = 0; i < maxS / DT && g.stats.loops === loopsBefore && g.mode === 'play'; i++) {
    const ang = Math.atan2(p.y - cy, p.x - cx) + 0.5;
    const tx = cx + Math.cos(ang) * r, ty = cy + Math.sin(ang) * r;
    const l = Math.hypot(tx - p.x, ty - p.y) || 1;
    g.step(DT, { x: (tx - p.x) / l, y: (ty - p.y) / l });
  }
  return g.stats.loops > loopsBefore;
}
/** Fill the tear gauge, wait for the door and loop it. */
function throughDoor(g) {
  g.rip = g.WT.RIP_GOAL;
  for (let i = 0; i < 30 && !g.entities.some(e => e.kind === g.window.exitKind && !e.dead); i++) g.step(DT, {});
  const door = g.entities.find(e => e.kind === g.window.exitKind && !e.dead);
  assert.ok(door, 'the door stands');
  g.entities = [door];
  assert.ok(circleAround(g, door.x, door.y, 70), 'the door was looped');
}
function toMap(opts) {
  const g = inPaint(opts);
  throughDoor(g);
  assert.equal(g.mode, 'map');
  return g;
}
/** A route run standing in TXT with nothing on the board. */
function inTxt(opts = {}) {
  const g = new CoreGame(T, { seed: 7, route: true, noAugments: true, ...opts });
  g.entities = [];
  quiet(g);
  g.start();
  return g;
}
/** A route run that has just landed in VIEWPORT (the cubes of the landing are on the board). */
function landed(opts = {}) {
  const g = new CoreGame(T, { seed: 7, route: true, startWindow: 2, noAugments: true, ...opts });
  g.start();
  return g;
}
/** Remove `n` cubes the way a loop does. */
function cutCubes(g, n) {
  for (let i = 0; i < n; i++) {
    const cube = g.entities.find(e => e.kind === 'cube' && !e.dead) ?? g.spawn('cube', 300 + i * 40, 300);
    g._kill(cube, 'lasso');
  }
  g.step(DT, {});
}
function drain(g, s, input = {}) { for (let i = 0; i < s / DT; i++) g.step(DT, input); }
const types = g => g.events.map(e => e.type);
function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}

// ---------------------------------------------------------------------------------------------- course data
test('the course has no dead end: every file leads to the same boss', () => {
  const seen = new Set();
  const walk = (id, depth = 0) => {
    const node = COURSE.nodes[id];
    assert.ok(node, `node ${id}`);
    assert.ok(NODE_KINDS.includes(node.kind), `${id} kind`);
    assert.ok(depth < 20, 'no cycle');
    seen.add(id);
    if (id === COURSE.end) return assert.equal(node.next.length, 0);
    assert.ok(node.next.length >= 1, `${id} leads on`);
    for (const next of node.next) walk(next, depth + 1);
  };
  walk(COURSE.entry.txt);
  assert.deepEqual([...seen].sort(), Object.keys(COURSE.nodes).sort(), 'every node is on a path from the start');
  assert.deepEqual(COURSE.nodes.paint.next, ['storm', 'desk'], 'the PAINT fork: a fight or a rest');
  assert.deepEqual(COURSE.entry, { txt: 'txt', paint: 'paint', viewport: 'landing' });
  const forks = Object.values(COURSE.nodes).filter(node => node.next.length > 1);
  assert.equal(forks.length, 3, 'one fork in each program');
  for (const fork of forks) {
    const [fight, rest] = fork.next.map(id => COURSE.nodes[id]);
    assert.equal(fork.next.length, 2, 'two files to choose from');
    assert.ok(fight.room && fight.reward, 'the first file is a fight with a reward');
    assert.ok(rest.rest && !rest.reward, 'the second is a rest with none');
    assert.equal(fight.window, fork.window, 'a fork never leaves its program');
    assert.equal(rest.window, fork.window);
    assert.deepEqual(fight.next, rest.next, 'both files lead to the same place');
  }
  for (const [name, id] of Object.entries(COURSE.entry)) assert.equal(COURSE.nodes[id].window, name);
  for (const [id, node] of Object.entries(COURSE.nodes)) {
    if (node.room) assert.ok(R.ROOMS[node.room], `${id} room preset`);
    if (node.room) assert.ok(COPY.route.hints[node.room], `${id} says what it asks for`);
    if (node.rest) assert.equal(typeof R[node.rest], 'number', `${id} rest amount`);
    assert.ok(COPY.route.nodes[id], `${id} has words`);
    assert.ok(COPY.route.kinds[node.kind]);
  }
});

test('first build: three relics and two supplies, each with its words', () => {
  assert.deepEqual(RELICS, ['tracing', 'ruler', 'flap']);
  assert.deepEqual(ITEMS, ['cartridge', 'clip']);
  for (const id of RELICS) assert.equal(COPY.route.relics[id].length, 4);
  for (const id of ITEMS) assert.equal(COPY.route.items[id].length, 3);
  assert.equal(R.REPAIR_INK, 20, 'the repair desk restores 20 ink');
  assert.equal(R.ITEM_SLOTS, 2);
});

test('a room preset only retunes its program: what it adds is read with a fallback', () => {
  // Keys the default blocks do not carry. The windows read each of them with a fallback, so the default run
  // (which has none of them) plays as before.
  const extras = {
    TXT: ['OPEN_CARETS', 'STARTER_LINE'],
    PAINT: ['TOOLS', 'FIRST_FAN_S'],
    VIEWPORT: ['BOSS_AT_S', 'CUBES_ALONE', 'CLEAR_KIND', 'CLEAR_CUTS', 'SOFT_CAP_S'],
  };
  const program = { BLINK: 'TXT', STORM: 'PAINT', LANDING: 'VIEWPORT', CUBES: 'VIEWPORT' };
  assert.deepEqual(Object.keys(R.ROOMS).sort(), Object.keys(program).sort());
  for (const [room, key] of Object.entries(program)) {
    for (const k of Object.keys(R.ROOMS[room])) {
      if (k.startsWith('_')) continue;
      assert.ok(k in T[key] || extras[key].includes(k), `${room}.${k}`);
    }
    for (const k of extras[key]) assert.ok(!(k in T[key]), `${k} stays out of the default ${key} block`);
  }
  for (const level of Object.values(T.DIFFICULTY ?? {})) {
    for (const key of Object.keys(extras)) for (const k of extras[key]) assert.ok(!(k in (level[key] ?? {})), `${k} is in no difficulty block`);
  }
});

// ---------------------------------------------------------------------------------------------- default run
test('the default run builds no route and ignores route input', () => {
  const g = new CoreGame(T, { seed: 7 });
  assert.equal(g.route, null);
  assert.ok(!('route' in g.debugState()));
  g.start();
  assert.equal(g.chooseNode(0), false);
  assert.equal(g.pickReward(0), false);
  assert.equal(g.useItem(0), false);
  const before = JSON.stringify(g.debugState());
  const twin = new CoreGame(T, { seed: 7 });
  twin.start();
  for (let i = 0; i < 300; i++) { g.step(DT, { x: 1, node: 0, pick: 0, item: 0 }); twin.step(DT, { x: 1 }); }
  assert.notEqual(JSON.stringify(g.debugState()), before);
  assert.equal(JSON.stringify(g.debugState()), JSON.stringify(twin.debugState()));
});

test('the default run still goes TXT → PAINT → VIEWPORT with no map on the way', () => {
  const g = new CoreGame(T, { seed: 3 });
  const bot = new LassoBot();
  const modes = new Set(), seen = new Set();
  g.start();
  for (let i = 0; i < 600 / DT && g.mode !== 'result'; i++) {
    g.step(DT, bot.input(g, DT));
    modes.add(g.mode);
    for (const e of g.events) seen.add(e.type);
    g.events.length = 0;
  }
  assert.ok(g.won);
  assert.ok(!modes.has('map') && !modes.has('reward'));
  for (const type of ROUTE_EVENTS) assert.ok(!seen.has(type), type);
  assert.equal(g.stats.windowTimes.length, 3);
});

test('route mode leaves TXT as it is until the TXT door', () => {
  const a = new CoreGame(T, { seed: 11 }), b = new CoreGame(T, { seed: 11, route: true });
  const botA = new LassoBot(), botB = new LassoBot();
  a.start(); b.start();
  let steps = 0;
  for (; steps < 400 / DT && b.mode !== 'map'; steps++) {
    a.step(DT, botA.input(a, DT));
    b.step(DT, botB.input(b, DT));
    if (b.mode === 'map') break;
    if (steps % 240 === 0) {
      const sa = a.debugState(), sb = b.debugState();
      delete sb.route;
      assert.deepEqual(sb, sa, `same run at step ${steps}`);
    }
    a.events.length = 0; b.events.length = 0;
  }
  assert.equal(b.mode, 'map', 'the route run reached its fork');
  assert.equal(a.mode, 'rip', 'the default run tore straight on at the same step');
  assert.equal(a.score, b.score);
});

// ---------------------------------------------------------------------------------------------- the fork
test('looping the PAINT door opens the map instead of the tear', () => {
  const g = toMap();
  assert.ok(types(g).includes('map'));
  assert.ok(!types(g).includes('ripStart'));
  assert.ok(!types(g).includes('offer'));
  assert.equal(g.windowName, 'paint');
  assert.equal(g.windowIndex, 1);
  assert.deepEqual(g.route.map.options, ['storm', 'desk']);
  assert.deepEqual(g.route.path, ['paint']);
  assert.deepEqual(g.route.items, [], 'a fork hands over nothing by itself');
});

test('looping the TXT door opens the first map, and the rest tears on to PAINT', () => {
  const g = inTxt();
  throughDoor(g);
  assert.equal(g.mode, 'map');
  assert.ok(!types(g).includes('ripStart'));
  assert.deepEqual(g.route.map.options, ['blink', 'margin']);
  g.player.ink = 70;
  g.events.length = 0;
  assert.ok(g.chooseNode(1));
  assert.equal(g.player.ink, 70 + R.REPAIR_INK);
  assert.equal(g.events.find(e => e.type === 'repair').tears, true);
  assert.equal(g.mode, 'rip');
  drain(g, T.RIP_S + 0.2);
  assert.equal(g.windowName, 'paint');
  assert.deepEqual(g.route.path, ['txt', 'margin', 'paint']);
  assert.deepEqual(g.route.items, []);
  assert.equal(g.stats.windowTimes.length, 1);
});

test('Blink Twice is TXT re-entered with two cursors; its door hands over one supply fixed by the seed', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const g = inTxt({ seed });
    throughDoor(g);
    g.player.ink = 64; g.score = 999;
    g.events.length = 0;
    assert.ok(g.chooseNode(0));
    assert.equal(g.mode, 'play');
    assert.equal(g.windowName, 'txt');
    assert.equal(g.windowIndex, 0);
    assert.equal(g.route.room, 'BLINK');
    assert.equal(g.player.ink, 64);
    assert.equal(g.score, 999);
    assert.equal(g.entities.filter(e => e.kind === 'caret').length, R.ROOMS.BLINK.OPEN_CARETS);
    assert.ok(g.entities.every(e => !e.starter), 'the lesson line is not said twice');
    assert.ok(!types(g).includes('firstCaret'));
    assert.ok(!types(g).includes('window') && !types(g).includes('offer'));
    assert.equal(g.WT.RIP_GOAL, R.ROOMS.BLINK.RIP_GOAL);
    quiet(g);
    g.entities = [];
    throughDoor(g);
    const want = itemGrant(streamSeed(g.seed, 'reward'), 'blink');
    assert.deepEqual(g.route.items, [want]);
    assert.equal(g.events.filter(e => e.type === 'itemFound').length, 1);
    assert.equal(g.mode, 'rip', 'a supply is not chosen: the tear follows at once');
    assert.equal(g.route.relics.length, 0);
    drain(g, T.RIP_S + 0.2);
    assert.equal(g.windowName, 'paint');
    assert.deepEqual(g.route.path, ['txt', 'blink', 'paint']);
    assert.equal(g.T.TXT.RIP_GOAL, T.TXT.RIP_GOAL, 'the preset is gone with the room');
    assert.equal(g.stats.windowTimes.length, 1, 'TXT and its room are one window time');
  }
  const all = new Set([...Array(40).keys()].map(seed => itemGrant(streamSeed(seed + 1, 'reward'), 'blink')));
  assert.deepEqual([...all].sort(), [...ITEMS].sort(), 'both supplies turn up across seeds');
});

test('the map stops the run: nothing moves, nothing spawns, nothing hurts', () => {
  const g = toMap();
  g.spawn('paint', g.player.x, g.player.y, { vx: 0, vy: 0 });
  const before = JSON.stringify(g.debugState());
  drain(g, 3, { x: 1, y: 1, dash: true });
  assert.equal(JSON.stringify(g.debugState()), before);
  assert.equal(g.mode, 'map');
});

test('only a listed file opens, and only once', () => {
  const g = toMap();
  for (const bad of [-1, 2, 0.5, '0', null, undefined, NaN]) assert.equal(g.chooseNode(bad), false, String(bad));
  assert.equal(g.mode, 'map');
  assert.equal(g.chooseNode(1), true);
  assert.equal(g.chooseNode(1), false);
  assert.equal(g.chooseNode(0), false);
  assert.deepEqual(g.route.path, ['paint', 'desk']);
  assert.equal(g.events.filter(e => e.type === 'node').length, 1);
});

test('a step can open a file from the input, like a card', () => {
  const g = toMap();
  g.step(DT, { node: 1 });
  assert.equal(g.mode, 'rip');
  assert.equal(g.route.at, 'desk');
});

// ---------------------------------------------------------------------------------------------- repair desk
test('the repair desk restores 20 ink, never past the limit, and tears on to VIEWPORT', () => {
  for (const [ink, after, heal] of [[55, 75, 20], [90, 100, 10], [100, 100, 0]]) {
    const g = toMap();
    g.player.ink = ink;
    const score = g.score, shield = g.player.shield;
    g.events.length = 0;
    assert.ok(g.chooseNode(1));
    assert.equal(g.player.ink, after);
    assert.equal(g.events.find(e => e.type === 'repair').heal, heal);
    assert.equal(g.score, score, 'no fight, no score');
    assert.equal(g.player.shield, shield);
    assert.equal(g.mode, 'rip');
    assert.equal(g.events.find(e => e.type === 'ripStart').to, 'viewport');
    drain(g, T.RIP_S + 0.2);
    assert.equal(g.windowName, 'viewport');
    assert.equal(g.mode, 'play');
    assert.deepEqual(g.route.path, ['paint', 'desk', 'landing']);
    assert.equal(g.route.relics.length, 0, 'the desk gives no relic');
  }
});

// ---------------------------------------------------------------------------------------------- brush storm
function toStorm(opts) {
  const g = toMap(opts);
  g.events.length = 0;
  assert.ok(g.chooseNode(0));
  return g;
}

test('the storm room is PAINT re-entered: the run carries over, the board is new', () => {
  const g = toMap();
  g.player.ink = 61; g.player.shield = 9; g.score = 4321;
  g.paperImprint = { outline: [{ x: -0.4, y: -0.4 }, { x: 0.4, y: -0.4 }, { x: 0, y: 0.5 }] };
  const picks = g.picks.slice(), imprint = g.paperImprint, base = T.PAINT.RIP_GOAL;
  const paintTime = g.windowTime;
  g.events.length = 0;
  assert.ok(g.chooseNode(0));
  assert.equal(g.mode, 'play');
  assert.equal(g.windowName, 'paint');
  assert.equal(g.windowIndex, 1);
  assert.equal(g.route.room, 'STORM');
  assert.equal(g.player.ink, 61);
  assert.equal(g.player.shield, 9);
  assert.equal(g.score, 4321);
  assert.deepEqual(g.picks, picks);
  assert.equal(g.paperImprint, imprint);
  assert.equal(g.rip, 0);
  assert.equal(g.exitSpawned, false);
  assert.equal(g.windowTime, 0);
  assert.equal(g.route.banked, paintTime);
  assert.ok(g.player.invuln > 0, 'a breath before the first shot');
  assert.ok(!types(g).includes('window'), 'no program change');
  assert.ok(!types(g).includes('ripStart'));
  assert.equal(g.events.find(e => e.type === 'room').id, 'storm');
  // the preset
  assert.equal(g.WT.RIP_GOAL, R.ROOMS.STORM.RIP_GOAL);
  assert.equal(T.PAINT.RIP_GOAL, base, 'the shared balance block is not written to');
  assert.equal(g.entities.filter(e => e.kind === 'brush').length, R.ROOMS.STORM.OPEN_BRUSHES);
  assert.equal(g.entities.filter(e => e.kind === 'pixel').length, R.ROOMS.STORM.OPEN_SWARMS * T.PAINT.PIXEL_GROUP[0]);
  assert.ok(g.entities.filter(e => e.kind === 'brush').every(e => e.fireIn === R.ROOMS.STORM.FIRST_FAN_S));
  assert.ok(g.entities.every(e => e.kind !== g.window.exitKind), 'no door yet');
});

test('the storm door opens on TEAR and still has to be looped; then one relic is offered', () => {
  const g = toStorm();
  quiet(g);
  g.entities = [];
  drain(g, 2);
  assert.equal(g.mode, 'play');
  g.events.length = 0;
  throughDoor(g);
  assert.equal(g.mode, 'reward');
  assert.ok(!types(g).includes('ripStart'), 'the tear waits for the choice');
  assert.equal(g.route.offer.ids.length, 3);
  assert.deepEqual([...g.route.offer.ids].sort(), [...RELICS].sort());
  const frozen = JSON.stringify(g.debugState());
  drain(g, 2, { x: 1, dash: true });
  assert.equal(JSON.stringify(g.debugState()), frozen, 'the offer stops the run');
  for (const bad of [-1, 3, 1.5, '1', undefined]) assert.equal(g.pickReward(bad), false);
  const want = g.route.offer.ids[1];
  assert.equal(g.pickReward(1), true);
  assert.equal(g.pickReward(1), false, 'a second confirm takes nothing');
  assert.equal(g.pickReward(0), false);
  assert.deepEqual(g.route.relics, [want]);
  assert.equal(g.mode, 'rip');
  drain(g, T.RIP_S + 0.2);
  assert.equal(g.windowName, 'viewport');
  assert.deepEqual(g.route.path, ['paint', 'storm', 'landing']);
  assert.equal(g.T.PAINT.RIP_GOAL, T.PAINT.RIP_GOAL, 'the preset is gone with the room');
  assert.equal(g.route.room, 'LANDING');
});

test('the storm door also comes at the time cap, and waits to be looped', () => {
  const g = toStorm();
  quiet(g);
  g.entities = [];
  g.windowTime = R.ROOMS.STORM.SOFT_CAP_S;
  g.step(DT, {});
  g.step(DT, {});
  assert.ok(g.exitSpawned);
  assert.equal(g.mode, 'play');
  drain(g, 3);
  assert.equal(g.mode, 'play', 'waiting alone does not clear the room');
  const door = g.entities.find(e => e.kind === g.window.exitKind);
  assert.ok(circleAround(g, door.x, door.y, 70));
  assert.equal(g.mode, 'reward');
});

test('PAINT and its room count as one window time', () => {
  const g = toMap();
  const first = g.windowTime;
  g.chooseNode(0);
  quiet(g);
  g.entities = [];
  drain(g, 4);
  assert.equal(windowTimes(g)[1].time, +(first + g.windowTime).toFixed(2), 'a run that ends in the room reports both');
  throughDoor(g);
  const room = g.windowTime;
  g.pickReward(0);
  assert.equal(g.stats.windowTimes.length, 1, 'startWindow 1: PAINT is the only finished window');
  assert.equal(g.stats.windowTimes[0], +(first + room).toFixed(2));
});

// ---------------------------------------------------------------------------------------------- viewport
test('VIEWPORT opens on the landing: cubes and the Extrude button, no Eraser yet', () => {
  const g = landed();
  assert.equal(g.route.at, 'landing');
  assert.equal(g.route.room, 'LANDING');
  assert.deepEqual(g.route.count && { kind: g.route.count.kind, goal: g.route.count.goal, done: g.route.count.done }, { kind: 'cube', goal: R.ROOMS.LANDING.CLEAR_CUTS, done: 0 });
  assert.equal(g.entities.filter(e => e.kind === 'cube').length, T.VIEWPORT.OPEN_CUBES);
  assert.equal(g.entities.filter(e => e.kind === 'extrude').length, 1);
  g.opts.god = true;
  drain(g, 6);
  assert.equal(g.boss, null, 'the Eraser waits for the fork');
  assert.equal(g.entities.filter(e => e.kind === 'gizmo').length, 0);
  assert.ok(g.entities.filter(e => e.kind === 'cube').length <= R.ROOMS.LANDING.CUBE_MAX);
  assert.equal(g.mode, 'play');
});

test('a room with no door is done when enough cubes are gone, however they went', () => {
  const g = landed();
  g.opts.god = true;
  const cubes = g.entities.filter(e => e.kind === 'cube');
  g._kill(cubes[0], 'lasso');
  g._kill(cubes[1], 'dash');
  g.step(DT, {});
  assert.equal(g.route.count.done, 2);
  assert.equal(g.mode, 'play');
  cubes[2].dead = true; // left by itself: not the player's doing
  g.step(DT, {});
  assert.equal(g.route.count.done, 2);
  g.events.length = 0;
  g._kill(g.spawn('cube', 400, 300), 'pillar');
  g.step(DT, {});
  assert.equal(g.mode, 'map');
  assert.ok(types(g).includes('roomClear'));
  assert.deepEqual(g.route.map.options, ['cubes', 'plane']);
  assert.equal(g.route.count, null);
});

test('past its time cap a counted room asks for one more, never for none', () => {
  const g = landed();
  g.opts.god = true;
  g.windowTime = R.ROOMS.LANDING.SOFT_CAP_S;
  drain(g, 2);
  assert.equal(g.mode, 'play', 'waiting alone does not clear the room');
  assert.equal(g.route.count.goal, 1);
  cutCubes(g, 1);
  assert.equal(g.mode, 'map');
});

test('Crossed Cubes offers a relic, then the Eraser comes as in the default run', () => {
  const g = landed();
  g.opts.god = true;
  cutCubes(g, R.ROOMS.LANDING.CLEAR_CUTS);
  const landing = g.windowTime;
  g.player.ink = 58; g.score = 777;
  g.events.length = 0;
  assert.ok(g.chooseNode(0));
  assert.equal(g.route.room, 'CUBES');
  assert.equal(g.windowName, 'viewport');
  assert.equal(g.windowIndex, 2);
  assert.ok(!types(g).includes('window') && !types(g).includes('ripStart') && !types(g).includes('offer'));
  assert.equal(g.player.ink, 58);
  assert.equal(g.score, 777);
  assert.equal(g.entities.filter(e => e.kind === 'cube').length, R.ROOMS.CUBES.OPEN_CUBES);
  assert.equal(g.route.count.goal, R.ROOMS.CUBES.CLEAR_CUTS);
  drain(g, 4);
  assert.equal(g.boss, null);
  cutCubes(g, R.ROOMS.CUBES.CLEAR_CUTS);
  assert.equal(g.mode, 'reward');
  const room = g.windowTime;
  const offer = g.route.offer.ids.slice();
  assert.equal(offer.length, 3);
  g.events.length = 0;
  assert.ok(g.pickReward(0));
  assert.equal(g.mode, 'play', 'no tear: the boss is in this program');
  assert.ok(!types(g).includes('ripStart'));
  assert.equal(g.route.at, 'boss');
  assert.equal(g.route.room, null);
  assert.equal(g.route.count, null);
  assert.deepEqual(g.route.relics, [offer[0]]);
  assert.equal(g.T.VIEWPORT.BOSS_AT_S, undefined, 'the default VIEWPORT block again');
  assert.equal(g.T.VIEWPORT.CUBE_MAX, T.VIEWPORT.CUBE_MAX);
  assert.equal(g.entities.filter(e => e.kind === 'extrude').length, 1);
  assert.ok(Math.abs(g.route.banked - (landing + room)) < 1e-9, 'the landing and the room are banked for the window time');
  drain(g, 1.2);
  assert.ok(g.boss, 'the Eraser is in');
  assert.equal(g.boss.hp, T.VIEWPORT.BOSS_HP);
  assert.deepEqual(g.route.path, ['landing', 'cubes', 'boss']);
});

test('Safe Plane restores ink and the Eraser comes with no fight in between', () => {
  const g = landed();
  g.opts.god = true;
  cutCubes(g, R.ROOMS.LANDING.CLEAR_CUTS);
  g.player.ink = 45;
  g.events.length = 0;
  assert.ok(g.chooseNode(1));
  assert.equal(g.player.ink, 45 + R.REPAIR_INK);
  assert.equal(g.events.find(e => e.type === 'repair').tears, false);
  assert.equal(g.mode, 'play');
  assert.equal(g.route.at, 'boss');
  assert.deepEqual(g.route.relics, []);
  drain(g, 1.2);
  assert.ok(g.boss);
  assert.deepEqual(g.route.path, ['landing', 'plane', 'boss']);
});

test('a won run reports three window times, rooms included', () => {
  const g = landed();
  g.opts.god = true;
  cutCubes(g, R.ROOMS.LANDING.CLEAR_CUTS);
  const landing = g.windowTime;
  g.chooseNode(1);
  drain(g, 2);
  const boss = g.windowTime;
  g._finish(true);
  assert.deepEqual(g.stats.windowTimes, [+(landing + boss).toFixed(2)]);
});

// ---------------------------------------------------------------------------------------------- reward RNG
test('the same seed and the same choices give the same rewards whatever happened in the fights', () => {
  const runs = [];
  for (const play of ['bot', 'busy', 'idle']) {
    const g = new CoreGame(T, { seed: 21, route: true, god: true });
    const bot = new LassoBot();
    const got = { play, supply: null, offers: [], enemy: 0 };
    runs.push(got);
    g.start();
    for (let i = 0; i < 700 / DT && g.mode !== 'result' && g.route.at !== 'boss'; i++) {
      if (g.mode === 'map') { g.chooseNode(0); continue; }
      if (g.mode === 'reward') { got.offers.push(g.route.offer.ids.slice()); g.pickReward(1); continue; }
      // 'busy' and 'idle' burn the enemy RNG at their own pace: every later spawn lands somewhere else.
      if (play === 'busy' && i % 50 === 0 && g.mode === 'play') g.rand();
      if (play === 'idle' && i % 7 === 0 && g.mode === 'play') { g.rand(); g.rand(); }
      g.step(DT, bot.input(g, DT));
      for (const e of g.events) if (e.type === 'itemFound') got.supply = e.id;
      g.events.length = 0;
    }
    got.enemy = g.rand();
    got.relics = g.route.relics.slice();
    assert.deepEqual(g.route.path, ['txt', 'blink', 'paint', 'storm', 'landing', 'cubes', 'boss'], play);
  }
  const [first] = runs;
  assert.ok(first.supply);
  assert.equal(first.offers.length, 2, 'two relic rooms on this path');
  assert.equal(first.offers[0].length, 3);
  assert.equal(first.offers[1].length, 2, 'the second offer leaves out the relic already held');
  for (const run of runs) {
    assert.equal(run.supply, first.supply, run.play);
    assert.deepEqual(run.offers, first.offers, run.play);
    assert.deepEqual(run.relics, first.relics, run.play);
  }
  assert.notEqual(runs[1].enemy, first.enemy, 'the enemy stream really was somewhere else');
  assert.notEqual(runs[2].enemy, first.enemy);
  const reward = streamSeed(new CoreGame(T, { seed: 21, route: true }).seed, 'reward');
  assert.equal(first.supply, itemGrant(reward, 'blink'));
  assert.deepEqual(first.offers[0], relicOffer(reward, 'storm', [], R.OFFER));
  assert.deepEqual(first.offers[1], relicOffer(reward, 'cubes', [first.offers[0][1]], R.OFFER));
});

test('another choice changes only what follows from it', () => {
  const offers = (picks) => {
    const g = new CoreGame(T, { seed: 21, route: true, god: true });
    const bot = new LassoBot(), seen = [];
    g.start();
    for (let i = 0; i < 700 / DT && g.route.at !== 'boss'; i++) {
      if (g.mode === 'reward') { seen.push(g.route.offer.ids.slice()); g.pickReward(picks[seen.length - 1]); continue; }
      g.step(DT, bot.input(g, DT));
      g.events.length = 0;
    }
    return seen;
  };
  const a = offers([0, 0]), b = offers([2, 0]);
  assert.deepEqual(a[0], b[0], 'the first offer does not know what will be taken');
  assert.ok(!a[1].includes(a[0][0]) && !b[1].includes(b[0][2]), 'what was taken is not offered again');
});

test('the route and its rewards never draw from the enemy RNG', () => {
  const g = inPaint();
  let draws = 0;
  const rand = g.rand;
  g.rand = () => { draws++; return rand(); };
  throughDoor(g);
  const atDoor = draws;
  drain(g, 1);
  assert.equal(draws, atDoor, 'opening the map');
  g.chooseNode(0);
  quiet(g);
  g.entities = [];
  throughDoor(g); // the room's own spawns are enemy draws, as in any window
  const atOffer = draws;
  assert.equal(g.mode, 'reward');
  g.pickReward(2);
  assert.equal(draws, atOffer, 'offering and taking a relic');
});

test('offers differ between seeds and never repeat a held relic', () => {
  const orders = new Set();
  for (let seed = 1; seed <= 40; seed++) orders.add(relicOffer(streamSeed(seed, 'reward'), 'storm', [], 3).join());
  assert.ok(orders.size >= 4, `orders seen: ${orders.size}`);
  assert.deepEqual(relicOffer(5, 'storm', ['ruler'], 3).sort(), ['flap', 'tracing']);
  assert.deepEqual(relicOffer(5, 'storm', RELICS, 3), []);
  assert.notDeepEqual(streamSeed(9, 'reward'), streamSeed(9, 'route'), 'two streams from one seed');
});

// ---------------------------------------------------------------------------------------------- relics
/** A route run in a fight in PAINT, holding `relics`, with the fight begun again so they are armed. */
function fight(relics = [], items = []) {
  const g = inPaint();
  g.route.relics.push(...relics);
  g.route.items.push(...items);
  g.route._fight(g);
  g.events.length = 0;
  return g;
}
function line(g, s = 0.8) {
  g.player.x = 420; g.player.y = 380;
  g.trail.reset(g.player.x, g.player.y);
  drain(g, s, { x: 1 });
}
const shotOn = (g, back = 120) => g.spawn('paint', g.player.x - back, g.player.y, { vx: 0, vy: 0 });

test('Tracing Paper: once a fight the line survives the shot that would cut it', () => {
  const g = fight(['tracing']);
  line(g);
  shotOn(g);
  g.step(DT, {});
  assert.ok(g.trail.nick, 'the line took its own first absorb');
  assert.ok(!types(g).includes('traceSave'), 'the relic waits behind the line’s own absorb');
  const points = g.trail.points.length;
  g.trail.guardUntil = 0;
  const second = shotOn(g, 150);
  g.step(DT, {});
  assert.ok(second.dead);
  assert.equal(g.events.filter(e => e.type === 'traceSave').length, 1);
  assert.equal(g.stats.trailCuts, 0);
  assert.ok(g.trail.points.length >= points);
  assert.equal(g.route.charge.tracing, false);
  g.trail.guardUntil = 0;
  shotOn(g, 180);
  g.step(DT, {});
  assert.equal(g.stats.trailCuts, 1, 'the third shot cuts');
  g.route._fight(g);
  assert.equal(g.route.charge.tracing, true, 'ready again in the next fight');
});

test('Tracing Paper does not answer what is not a shot', () => {
  const g = fight(['tracing']);
  line(g);
  g.trail.nick = { x: 0, y: 0 };
  g.spawn('brush', g.player.x - 120, g.player.y, { vx: 0, vy: 0, fireIn: Infinity });
  g.step(DT, {});
  assert.equal(g.route.charge.tracing, true);
  assert.ok(!types(g).includes('traceSave'));
});

test('Cutting Ruler: the PAINT loop stands as a wall and stops one shot', () => {
  const bare = fight(['ruler']);
  assert.equal(bare.route.wall, null, 'no PAINT loop yet, no wall');
  const g = inPaint();
  g.paperImprint = { outline: [{ x: -0.5, y: -0.5 }, { x: 0.5, y: -0.5 }, { x: 0.5, y: 0.5 }, { x: -0.5, y: 0.5 }] };
  g.route.relics.push('ruler');
  g.route._fight(g);
  const wall = g.route.wall;
  assert.ok(wall);
  const a = g.arena;
  for (const q of wall.poly) assert.ok(q.x >= a.x - 1 && q.x <= a.x + a.w + 1 && q.y >= a.y - 1 && q.y <= a.y + a.h + 1, 'inside the board');
  assert.ok(Math.hypot(wall.x - g.player.x, wall.y - g.player.y) <= R.RELIC.RULER_DIST + 1);
  const pixel = g.spawn('pixel', wall.x, wall.y);
  const shot = g.spawn('paint', wall.x, wall.y, { vx: 0, vy: 0 });
  const next = g.spawn('paint', wall.x + 4, wall.y, { vx: 0, vy: 0 });
  g.events.length = 0;
  g.step(DT, {});
  assert.ok(shot.dead);
  assert.ok(!next.dead, 'one shot only');
  assert.ok(!pixel.dead, 'foes walk through it');
  assert.equal(g.route.wall, null);
  assert.equal(g.events.filter(e => e.type === 'rulerBlock').length, 1);
});

test('Fold Flap: the first cutting loop of a fight adds shield, within the cap', () => {
  const g = fight(['flap']);
  g.player.shield = 10;
  const cutOne = () => {
    g.entities = [];
    g.foldTimer = Infinity; // no fold opens: a fold's own kill would take the foe before the loop does
    const foe = g.spawn('caret', 600, 380, { vx: 0, fireIn: Infinity });
    assert.ok(circleAround(g, 600, 380, 70));
    assert.ok(foe.dead, 'the loop cut');
  };
  cutOne();
  assert.equal(g.player.shield, 10 + R.RELIC.FLAP_SHIELD);
  assert.equal(g.events.filter(e => e.type === 'flap').length, 1);
  cutOne();
  assert.equal(g.player.shield, 10 + R.RELIC.FLAP_SHIELD, 'once a fight');
  g.route._fight(g);
  g.player.shield = g.player.shieldCap - 2;
  cutOne();
  assert.equal(g.player.shield, g.player.shieldCap, 'never past the cap');
  assert.equal(g.events.filter(e => e.type === 'flap').at(-1).shield, 2);
});

test('Fold Flap is not fed by an empty loop', () => {
  const g = fight(['flap']);
  const shield = g.player.shield;
  assert.ok(circleAround(g, 600, 380, 70));
  assert.equal(g.player.shield, shield);
  assert.equal(g.route.charge.flap, true);
});

// ---------------------------------------------------------------------------------------------- supplies
test('Ink Cartridge: used by hand on the map, never wasted on full ink', () => {
  const g = toMap();
  g.route.items = ['cartridge'];
  g.player.ink = 100;
  g.events.length = 0;
  assert.equal(g.useItem(0), false);
  assert.deepEqual(g.route.items, ['cartridge'], 'kept');
  assert.ok(types(g).includes('itemRefused'));
  g.player.ink = 70;
  assert.equal(g.useItem(0), true);
  assert.equal(g.player.ink, 70 + R.ITEM.CARTRIDGE_INK);
  assert.deepEqual(g.route.items, []);
  assert.equal(g.useItem(0), false, 'nothing left to use');
  g.route.items = ['cartridge'];
  g.player.ink = 95;
  g.step(DT, { item: 0 });
  assert.equal(g.player.ink, 100, 'ink over the limit is lost');
  assert.equal(g.mode, 'map', 'using a supply does not leave the map');
});

test('supplies are not used outside the map, and the clip is never used by hand', () => {
  const g = fight([], ['cartridge']);
  g.player.ink = 50;
  assert.equal(g.useItem(0), false);
  g.step(DT, { item: 0 });
  assert.equal(g.player.ink, 50);
  const m = toMap();
  m.route.items = ['clip'];
  assert.equal(m.useItem(0), false);
  assert.deepEqual(m.route.items, ['clip']);
});

test('Paper Clip: the first line of the next fight lasts longer, then the line is as before', () => {
  const g = toMap();
  g.route.items = ['clip'];
  const life = g.trail.o.life;
  g.events.length = 0;
  g.chooseNode(0);
  quiet(g);
  g.entities = [];
  assert.deepEqual(g.route.items, [], 'spent as the fight begins');
  assert.equal(g.events.filter(e => e.type === 'item' && e.id === 'clip').length, 1);
  assert.equal(g.trail.o.life, life + R.ITEM.CLIP_LIFE_S);
  drain(g, 0.5, { x: 1 });
  assert.equal(g.trail.o.life, life + R.ITEM.CLIP_LIFE_S, 'still the first line');
  assert.ok(circleAround(g, 600, 380, 60));
  g.step(DT, {});
  assert.equal(g.trail.o.life, life, 'the next line is an ordinary one');
  g.route._fight(g);
  assert.equal(g.trail.o.life, life, 'one clip, one line');
});

test('the bag holds two supplies: a third is skipped unless it replaces one', () => {
  const g = toMap();
  g.route.items = ['clip', 'cartridge'];
  g.events.length = 0;
  assert.equal(g.route.addItem(g, 'clip'), -1);
  assert.deepEqual(g.route.items, ['clip', 'cartridge']);
  assert.ok(types(g).includes('itemSkipped'));
  assert.equal(g.route.addItem(g, 'cartridge', 0), 0);
  assert.deepEqual(g.route.items, ['cartridge', 'cartridge']);
  assert.equal(g.route.addItem(g, 'nonsense'), -1);
  assert.equal(g.route.addItem(g, 'clip', 5), -1, 'no such slot');
});

// ---------------------------------------------------------------------------------------------- clearable
test('every path leads to the boss and can be cleared with no fold, relic or supply', () => {
  const files = [['blink', 'margin'], ['storm', 'desk'], ['cubes', 'plane']];
  for (let mask = 0; mask < 8; mask++) {
    const path = [mask & 1, (mask >> 1) & 1, (mask >> 2) & 1];
    for (const seed of [1, 2]) {
      const g = new CoreGame(T, { seed, route: true });
      const bot = new LassoBot({ path });
      let boss = false;
      g.start();
      for (let i = 0; i < 900 / DT && g.mode !== 'result'; i++) {
        g.foldTimer = Infinity; // no fold can be opened
        g.route.relics.length = 0; g.route.items.length = 0;
        g.route.charge = { tracing: false, flap: false }; g.route.wall = null;
        g.step(DT, bot.input(g, DT));
        if (g.events.some(e => e.type === 'bossIn')) boss = true;
        g.events.length = 0;
      }
      const name = `path ${path.join('')} seed ${seed}`;
      assert.deepEqual(g.route.path, ['txt', files[0][path[0]], 'paint', files[1][path[1]], 'landing', files[2][path[2]], 'boss'], name);
      assert.ok(boss, `${name}: the boss came`);
      assert.ok(g.won, `${name}: cleared`);
      assert.equal(g.stats.folds, 0);
      assert.equal(g.stats.windowTimes.length, 3);
    }
  }
});

// ---------------------------------------------------------------------------------------------- records
test('route mode keeps its level, best and stamps under its own keys', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    assert.notEqual(bestKey(level, ROUTE_MODE), bestKey(level));
    assert.notEqual(stampsKey(level, ROUTE_MODE), stampsKey(level));
    assert.ok(bestKey(level, ROUTE_MODE).startsWith('dotgevo_v2_route_'));
  }
  assert.equal(bestKey('normal'), BEST_KEY);
  assert.equal(stampsKey('normal'), STAMPS_KEY);
  assert.equal(levelKey(), LEVEL_KEY);
  assert.equal(levelKey(ROUTE_MODE), 'dotgevo_v2_route_difficulty');
});

test('a route result never changes a default record', () => {
  const seed = { [BEST_KEY]: '12345', [`${BEST_KEY}_hard`]: '777', [STAMPS_KEY]: '["bigLoop"]', [LEVEL_KEY]: 'hard' };
  const st = memoryStorage(seed);
  const g = new CoreGame(T, { seed: 2, route: true });
  const bot = new LassoBot({ path: [0] });
  g.start();
  for (let i = 0; i < 700 / DT && g.mode !== 'result'; i++) { g.step(DT, bot.input(g, DT)); g.events.length = 0; }
  assert.ok(g.won && g.score > 12345, 'a score that would beat the default best');
  const kept = recordBest(st, g.score, { level: 'normal', mode: ROUTE_MODE });
  assert.equal(kept.isNew, true);
  recordStamps(st, g, { mode: ROUTE_MODE });
  saveLevel(st, 'easy', ROUTE_MODE);
  for (const [key, value] of Object.entries(seed)) assert.equal(st.m.get(key), value, key);
  assert.equal(loadBest(st, 'normal'), 12345);
  assert.equal(loadBest(st, 'normal', ROUTE_MODE), g.score);
  assert.deepEqual(loadStamps(st, 'normal'), ['bigLoop']);
  assert.equal(loadLevel(st), 'hard');
  assert.equal(loadLevel(st, ROUTE_MODE), 'easy');
  assert.deepEqual([...st.m.keys()].filter(k => !(k in seed)).sort(),
    ['dotgevo_v2_route_best', 'dotgevo_v2_route_difficulty', 'dotgevo_v2_route_stamps'].filter(k => st.m.has(k)).sort());
  assert.ok(st.m.has('dotgevo_v2_route_best'));
});

test('route mode starts from the level chosen in the default run, without writing to it', () => {
  const st = memoryStorage({ [LEVEL_KEY]: 'hard' });
  assert.equal(loadLevel(st, ROUTE_MODE), 'hard');
  assert.equal(st.m.size, 1);
  assert.equal(loadBest(st, 'hard', ROUTE_MODE), 0, 'no route best yet');
});

test('an assisted route run is shown but not recorded', () => {
  const st = memoryStorage();
  recordBest(st, 9999, { assisted: true, level: 'normal', mode: ROUTE_MODE });
  assert.equal(st.m.size, 0);
});
