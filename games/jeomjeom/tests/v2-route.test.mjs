// Route mode (src/v2/route.js): the opt-in course with a fork after PAINT. The default run must not notice it.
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
  assert.deepEqual(COURSE.nodes.paint.next, ['storm', 'desk'], 'the first fork: a fight or a rest');
  assert.equal(COURSE.entry.viewport, COURSE.end);
  for (const [id, node] of Object.entries(COURSE.nodes)) {
    if (node.room) assert.ok(R.ROOMS[node.room], `${id} room preset`);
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

test('a room preset only retunes its program: it adds no new rule to the base block', () => {
  const extras = ['TOOLS', 'FIRST_FAN_S']; // read with a fallback, so the base PAINT block does not carry them
  for (const key of Object.keys(R.ROOMS.STORM)) {
    if (key.startsWith('_')) continue;
    assert.ok(key in T.PAINT || extras.includes(key), key);
  }
  for (const key of extras) assert.ok(!(key in T.PAINT), `${key} stays out of the default PAINT block`);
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

test('route mode leaves TXT and the first PAINT as they are until the PAINT door', () => {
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
});

test('the map stops the run: nothing moves, nothing spawns, nothing hurts', () => {
  const g = toMap();
  g.spawn('paint', g.player.x, g.player.y, { vx: 0, vy: 0 });
  const before = JSON.stringify(g.debugState());
  drain(g, 3, { x: 1, y: 1, dash: true });
  assert.equal(JSON.stringify(g.debugState()), before);
  assert.equal(g.mode, 'map');
});

test('the fork hands over one supply, once, fixed by the seed', () => {
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const g = toMap({ seed });
    const want = itemGrant(streamSeed(g.seed, 'reward'), 'paint');
    assert.deepEqual(g.route.items, [want]);
    assert.equal(g.route.map.found, want);
    assert.equal(g.events.filter(e => e.type === 'itemFound').length, 1);
  }
  const all = new Set([...Array(40).keys()].map(seed => itemGrant(streamSeed(seed + 1, 'reward'), 'paint')));
  assert.deepEqual([...all].sort(), [...ITEMS].sort(), 'both supplies turn up across seeds');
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
    g.route.items.length = 0;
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
    assert.deepEqual(g.route.path, ['paint', 'desk', 'boss']);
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
  assert.deepEqual(g.route.path, ['paint', 'storm', 'boss']);
  assert.equal(g.WT, g.T.VIEWPORT);
  assert.equal(g.T.PAINT.RIP_GOAL, T.PAINT.RIP_GOAL, 'the preset is gone with the room');
  assert.equal(g.route.room, null);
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

// ---------------------------------------------------------------------------------------------- reward RNG
test('the same seed gives the same offer whatever happened in the fights', () => {
  const offers = [];
  for (const play of ['idle', 'busy', 'bot']) {
    const g = new CoreGame(T, { seed: 21, route: true, god: true });
    const bot = new LassoBot();
    g.start();
    for (let i = 0; i < 500 / DT && g.mode !== 'result' && g.windowName !== 'viewport'; i++) {
      if (g.mode === 'map') { offers.push({ play, supply: g.route.items.slice() }); g.chooseNode(0); continue; }
      if (g.mode === 'reward') { offers[offers.length - 1].relics = g.route.offer.ids.slice(); g.pickReward(0); continue; }
      const input = bot.input(g, DT);
      // 'idle' and 'busy' burn the enemy RNG differently: extra spawns draw from g.rand.
      if (play === 'busy' && i % 50 === 0 && g.mode === 'play') g.rand();
      if (play === 'idle' && i % 7 === 0 && g.mode === 'play') { g.rand(); g.rand(); }
      g.step(DT, input);
      g.events.length = 0;
    }
  }
  assert.equal(offers.length, 3);
  assert.equal(offers[0].relics.length, 3);
  for (const o of offers) {
    assert.deepEqual(o.relics, offers[0].relics, o.play);
    assert.deepEqual(o.supply, offers[0].supply, o.play);
  }
  const seed = new CoreGame(T, { seed: 21, route: true }).seed;
  assert.deepEqual(offers[0].relics, relicOffer(streamSeed(seed, 'reward'), 'storm', [], R.OFFER));
});

test('the route and its rewards never draw from the enemy RNG', () => {
  const g = inPaint();
  let draws = 0;
  const rand = g.rand;
  g.rand = () => { draws++; return rand(); };
  throughDoor(g);
  const atDoor = draws;
  drain(g, 1);
  assert.equal(draws, atDoor, 'opening the map and its supply');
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
test('both files lead to the boss and can be cleared with no fold, relic or supply', () => {
  for (const [path, file] of [[0, 'storm'], [1, 'desk']]) {
    for (const seed of [1, 2, 3]) {
      const g = new CoreGame(T, { seed, route: true });
      const bot = new LassoBot({ path: [path] });
      let boss = false;
      g.start();
      for (let i = 0; i < 700 / DT && g.mode !== 'result'; i++) {
        g.foldTimer = Infinity; // no fold can be opened
        g.route.relics.length = 0; g.route.items.length = 0;
        g.route.charge = { tracing: false, flap: false }; g.route.wall = null;
        g.step(DT, bot.input(g, DT));
        if (g.events.some(e => e.type === 'bossIn')) boss = true;
        g.events.length = 0;
      }
      assert.deepEqual(g.route.path, ['txt', 'paint', file, 'boss'], `${file} seed ${seed}`);
      assert.ok(boss, `${file} seed ${seed}: the boss came`);
      assert.ok(g.won, `${file} seed ${seed}: cleared`);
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
