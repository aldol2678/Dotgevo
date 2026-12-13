import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
import { KINDS } from '../src/v2/windows.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const DT = 1 / 60;

function fresh(opts = {}) {
  const g = new CoreGame(T, { seed: 7, ...opts });
  g.entities = []; // an empty window: each test places what it needs
  g.timers = { line: Infinity, caret: Infinity, scrollAt: Infinity, pixel: Infinity, brush: Infinity, tool: Infinity,
    cube: Infinity, extrudeAt: Infinity, gizmoAt: Infinity, bossAt: Infinity };
  g.start();
  return g;
}

/** Drive the player round a circle of radius r centred on (cx, cy) until the loop closes. */
function circleAround(g, cx, cy, r, maxS = 6) {
  const p = g.player;
  p.x = cx + r; p.y = cy;
  g.trail.reset(p.x, p.y);
  const loopsBefore = g.stats.loops;
  for (let i = 0; i < maxS / DT && g.stats.loops === loopsBefore; i++) {
    const ang = Math.atan2(p.y - cy, p.x - cx) + 0.5;
    const tx = cx + Math.cos(ang) * r, ty = cy + Math.sin(ang) * r;
    const l = Math.hypot(tx - p.x, ty - p.y) || 1;
    g.step(DT, { x: (tx - p.x) / l, y: (ty - p.y) / l });
  }
  return g.stats.loops > loopsBefore;
}

function drain(g, s) { for (let i = 0; i < s / DT; i++) g.step(DT, {}); }

test('balance v2 block has every number the core reads', () => {
  for (const k of ['PLAYER_SPEED', 'INK_MAX', 'DASH_CD', 'CUT_HITSTOP_S', 'CUT_HITSTOP_MAX', 'COMBO_WINDOW_S', 'BUCKET_MIN']) {
    assert.equal(typeof T[k], 'number', k);
  }
  for (const w of ['TXT', 'PAINT', 'VIEWPORT']) assert.ok(T[w], w);
  assert.ok(T.CUT_HITSTOP_S >= 0.1, 'the cut stops for at least 0.1s');
});

test('a loop round an enemy cuts it out: score, combo, hitstop, rip gauge', () => {
  const g = fresh();
  const c = g.spawn('caret', 500, 380, { vx: 0, fireIn: Infinity });
  assert.ok(circleAround(g, 500, 380, 80));
  assert.ok(c.dead, 'caught');
  const cut = g.events.find(e => e.type === 'cut');
  assert.equal(cut.n, 1);
  assert.ok(g.score > 0);
  assert.equal(g.combo, 1);
  assert.ok(g.hitstop >= T.CUT_HITSTOP_S - 1e-9);
  assert.ok(g.rip >= 1);
});

test('catching more at once stops longer, shakes harder and bursts the ink', () => {
  const g = fresh({ startWindow: 1 });
  for (let i = 0; i < 5; i++) g.spawn('pixel', 600 + (i % 3) * 14, 380 + Math.floor(i / 3) * 14);
  const far = g.spawn('pixel', 600, 380 + 130); // outside the loop, inside the blast
  g.buffs.freeze = 99; // keep the swarm still so the count is exact
  assert.ok(circleAround(g, 610, 388, 90));
  const cut = g.events.find(e => e.type === 'cut');
  assert.equal(cut.n, 5);
  assert.ok(g.hitstop > T.CUT_HITSTOP_S);
  assert.ok(g.events.some(e => e.type === 'blast'));
  assert.ok(far.dead, 'the ink blast took the one outside too');
});

test('an empty loop is not a cut and keeps no combo', () => {
  const g = fresh();
  assert.ok(circleAround(g, 600, 380, 80));
  assert.ok(g.events.some(e => e.type === 'emptyLoop'));
  assert.equal(g.combo, 0);
});

test('PAINT carries the strongest enemy loop into VIEWPORT without changing the rip clock', () => {
  const g = fresh({ startWindow: 1 });
  const closeAt = (x, kinds) => {
    g.entities = [];
    kinds.forEach((kind, i) => g.spawn(kind, x + i * 10, 360));
    const loop = [{ x: x - 80, y: 290 }, { x: x + 85, y: 310 }, { x: x + 65, y: 420 }, { x: x - 50, y: 405 }];
    g._resolveLoop({ loop, centroid: { x, y: 360 }, closedBy: 'snap' });
    return loop;
  };

  closeAt(500, ['paint', 'layer_lock']);
  assert.equal(g.paperImprint, null, 'a shot and a tool do not make an imprint');
  const original = closeAt(450, ['pixel', 'brush']);
  const first = g.paperImprint;
  assert.equal(first.enemies, 2);
  assert.equal(first.outline.length, original.length);
  assert.equal(first.outline[0].x, -0.5);
  original[0].x = 0;
  assert.equal(first.outline[0].x, -0.5, 'retains a private copy of the outline');

  closeAt(680, ['pixel', 'pixel', 'paint']);
  assert.equal(g.paperImprint, first, 'an equal enemy count retains the earlier cut');
  closeAt(700, ['pixel', 'pixel', 'pixel', 'new3d']);
  const winner = g.paperImprint;
  assert.equal(winner.enemies, 3);
  assert.notEqual(winner, first);
  assert.equal(g.mode, 'rip');
  assert.equal(g.ripTimer, T.RIP_S);
  g.hitstop = 0;
  g.step(T.RIP_S - 0.01, {});
  assert.equal(g.mode, 'rip');
  g.step(0.011, {});
  assert.equal(g.windowName, 'viewport');
  assert.equal(g.mode, 'augment');
  assert.ok(g.pick(1));
  assert.equal(g.mode, 'play');
  assert.equal(g.paperImprint, winner);
  g.reset(8);
  assert.equal(g.paperImprint, null);
});

test('the exit works with no recorded PAINT loop', () => {
  const g = fresh({ startWindow: 1 });
  const exit = g.spawn('new3d', 500, 360);
  assert.ok(circleAround(g, exit.x, exit.y, 105));
  assert.equal(g.paperImprint, null);
  assert.equal(g.mode, 'rip');
  drain(g, T.RIP_S + T.CUT_HITSTOP_MAX + 2 * DT);
  assert.equal(g.windowName, 'viewport');
  assert.equal(g.paperImprint, null);
});

function straightStroke(g) {
  g.player.x = 300; g.player.y = 300;
  g.trail.reset(300, 300);
  for (let i = 0; i < 40; i++) g.step(DT, { x: 1, y: 0 });
}

test('the same stroke spends its first projectile on a nick, then the next contact cuts', () => {
  for (const [startWindow, kind] of [[0, 'glyph'], [1, 'paint'], [2, 'crumb']]) {
    const g = fresh({ startWindow });
    straightStroke(g);
    const points = g.trail.points.slice();
    const ink = g.player.ink;
    const bullet = () => g.spawn(kind, 360, 301, { vx: 0, vy: 0 });
    const first = bullet();
    g._contacts();
    assert.ok(first.dead, 'the first shot is spent');
    assert.deepEqual(g.trail.points, points, 'the stroke stays intact');
    assert.equal(g.player.ink, ink);
    assert.equal(g.stats.trailCuts, 0);
    assert.equal(g.events.filter(e => e.type === 'trailNick').length, 1);
    if (kind === 'paint') {
      const simultaneous = bullet();
      g._contacts();
      assert.ok(!simultaneous.dead);
      assert.equal(g.stats.trailCuts, 0);
      simultaneous.dead = true;
      drain(g, T.PAINT.LINE_GUARD_S.nick + DT);
    }
    const second = bullet();
    g._contacts();
    assert.ok(second.dead);
    assert.ok(g.trail.points.length < points.length);
    assert.equal(g.stats.trailCuts, 1);
    assert.equal(g.events.filter(e => e.type === 'trailCut').length, 1);
  }
});

test('the eraser tool spends no protection, while a caret still cuts an untouched line', () => {
  const g = fresh({ startWindow: 1 });
  straightStroke(g);
  g.buffs.eraser = 5;
  const b = g.spawn('paint', 360, 300, { vx: 0, vy: 0 });
  g._contacts();
  assert.ok(b.dead);
  assert.equal(g.events.filter(e => e.type === 'trailNick').length, 0);
  g.buffs.eraser = 0;
  g.spawn('paint', 360, 300, { vx: 0, vy: 0 });
  g._contacts();
  assert.equal(g.events.filter(e => e.type === 'trailNick').length, 1);

  const h = fresh();
  straightStroke(h);
  h.spawn('caret', 360, 300, { vx: 0, vy: 0 });
  h._contacts();
  assert.equal(h.stats.trailCuts, 1);
  assert.ok(h.events.some(e => e.type === 'trailCut'));
});

test('swarmers hurt but do not cut the line', () => {
  const g = fresh({ startWindow: 1 });
  g.player.x = 300; g.player.y = 300;
  g.trail.reset(300, 300);
  for (let i = 0; i < 40; i++) g.step(DT, { x: 1, y: 0 });
  g.spawn('pixel', 360, 300);
  const n = g.trail.points.length;
  g.step(DT, { x: 1, y: 0 });
  assert.ok(g.trail.points.length >= n);
});

test('a shot depletes the starting shield, drops the loop, gives invulnerability; no ink ends the run', () => {
  const g = fresh();
  g.spawn('glyph', g.player.x, g.player.y, { vx: 0, vy: 0 });
  g.step(DT, {});
  assert.equal(g.player.ink, T.INK_MAX);
  assert.equal(g.player.shield, 0);
  assert.ok(g.player.invuln > 0);
  assert.equal(g.trail.points.length, 1);
  g.player.ink = 1; g.player.invuln = 0; g.hitstop = 0;
  g.spawn('glyph', g.player.x, g.player.y, { vx: 0, vy: 0 });
  g.step(DT, {});
  assert.equal(g.mode, 'result');
  assert.equal(g.won, false);
  assert.ok(g.restartLock <= T.RESULT_DELAY_FAIL_S + 1e-9);
});

test('a dash cuts small things it passes through and is not hurt by them', () => {
  const g = fresh();
  g.player.x = 300; g.player.y = 300; g.player.dirX = 1; g.player.dirY = 0;
  const c = g.spawn('glyph', 380, 300, { vx: 0, vy: 0 });
  g.step(DT, { x: 1, y: 0, dash: true });
  for (let i = 0; i < 12; i++) g.step(DT, { x: 1, y: 0 });
  assert.ok(c.dead);
  assert.equal(g.player.ink, T.INK_MAX);
  assert.ok(g.stats.dashKills >= 1);
});

test('Space pressed during a hitstop still dashes afterwards', () => {
  const g = fresh();
  g.hitstop = 0.1;
  g.step(DT, { x: 1, y: 0, dash: true });
  assert.equal(g.player.dashT, 0);
  drain(g, 0.12);
  assert.ok(g.events.some(e => e.type === 'dash'));
});

test('a graze scores once per thing', () => {
  const g = fresh();
  g.spawn('glyph', g.player.x + g.player.r + 6 + 10, g.player.y, { vx: 0, vy: 0 });
  g.step(DT, {});
  g.step(DT, {});
  assert.equal(g.stats.grazes, 1);
});

test('the rip gauge brings the way out; looping it tears into the next window', () => {
  const g = fresh();
  g.rip = T.TXT.RIP_GOAL;
  g.step(DT, {});
  const exit = g.entities.find(e => e.kind === 'findbox');
  assert.ok(exit, 'find box appeared');
  g.step(DT);
  assert.equal(g.mode, 'augment');
  assert.ok(g.pick(1), 'even a fast exit gives a TXT pick');
  assert.ok(circleAround(g, exit.x, exit.y, 70));
  assert.equal(g.mode, 'rip');
  drain(g, T.RIP_S + T.CUT_HITSTOP_MAX + 0.1);
  assert.equal(g.mode, 'augment');
  assert.ok(g.pick(1));
  assert.equal(g.mode, 'play');
  assert.equal(g.windowName, 'paint');
  assert.ok(g.player.invuln > 0);
});

test('TXT opens gently: a line to loop beside the player, and no caret before the first cut', () => {
  const g = new CoreGame(T, { seed: 3 });
  const p = g.player;
  const starter = g.entities.find(e => e.starter);
  assert.ok(Math.hypot(starter.x - p.x, starter.y - p.y) < 220, 'the starter line is a short walk away');
  g.start();
  const still = { x: 0, y: 0 };
  for (let i = 0; i < (T.TXT.CARET_GRACE_S - 0.4) / DT; i++) g.step(DT, still);
  assert.equal(g.count('caret'), 0, 'nothing that cuts the line while the first loop is being learned');
  for (let i = 0; i < 2 / DT; i++) g.step(DT, still);
  assert.equal(g.count('caret'), 1, 'the grace runs out on its own');

  // A cut ends the grace at once.
  const h = new CoreGame(T, { seed: 3 });
  h.start();
  const line = h.entities.find(e => e.starter);
  circleAround(h, line.x, line.y, 60);
  assert.ok(h.stats.captures >= 1);
  assert.ok(h.windowTime < 3, `first cut at ${h.windowTime.toFixed(2)}s`);
  drain(h, T.AUGMENT.FIRST_DELAY + 0.3);
  assert.equal(h.mode, 'augment');
  assert.equal(h.count('caret'), 0);
  h.pick(0);
  drain(h, T.TXT.CARET_FIRST_S - T.AUGMENT.FIRST_DELAY + 0.1);
  assert.equal(h.count('caret'), 1, 'the first caret follows the first cut');
});

test('a window never walls the player: past the soft cap the exit comes anyway', () => {
  const g = fresh();
  g.windowTime = T.TXT.SOFT_CAP_S;
  g.step(DT, {});
  assert.ok(g.exitSpawned);
});

test('PAINT tools: lock freezes, eye clears bullets', () => {
  const g = fresh({ startWindow: 1 });
  const px = g.spawn('pixel', 900, 300);
  const b = g.spawn('paint', 200, 600, { vx: 10, vy: 0 });
  const lock = g.spawn('layer_lock', 600, 380);
  assert.ok(circleAround(g, lock.x, lock.y, 70));
  assert.ok(g.buffs.freeze > 0);
  const x0 = px.x;
  g.hitstop = 0;
  g.step(DT, {});
  assert.equal(px.x, x0, 'frozen');
  const eye = g.spawn('layer_eye', 600, 380);
  g.buffs.freeze = 0;
  assert.ok(circleAround(g, eye.x, eye.y, 70));
  assert.ok(b.dead, 'bullet layer hidden');
});

test('VIEWPORT: the Extrude button raises a pillar under the boss; enclosing the whole boss also hits', () => {
  const g = fresh({ startWindow: 2 });
  const boss = g.spawn('boss', 900, 300, { hp: 2, maxHp: 2, stun: 99 });
  boss.r = T.VIEWPORT.BOSS_R;
  g.boss = boss;
  const ex = g.spawn('extrude', 400, 450);
  assert.ok(circleAround(g, ex.x, ex.y, 70));
  drain(g, T.VIEWPORT.PILLAR_DELAY_S + T.CUT_HITSTOP_MAX + 0.1);
  assert.ok(g.events.some(e => e.type === 'pillar'));
  assert.equal(boss.hp, 1);
  boss.hitCd = 0; boss.stun = 99;
  assert.ok(circleAround(g, boss.x, boss.y, boss.r + 40));
  assert.equal(boss.hp, 0);
  assert.equal(g.mode, 'clear');
  drain(g, T.RESULT_DELAY_WIN_S + 0.3);
  assert.equal(g.mode, 'result');
  assert.equal(g.won, true);
});

test('half a boss in the loop does not count', () => {
  const g = fresh({ startWindow: 2 });
  const boss = g.spawn('boss', 700, 380, { hp: 3, maxHp: 3, stun: 99 });
  boss.r = T.VIEWPORT.BOSS_R;
  g.boss = boss;
  const ring = (r) => Array.from({ length: 24 }, (_, i) => ({ x: 700 + Math.cos(i / 24 * 6.283) * r, y: 380 + Math.sin(i / 24 * 6.283) * r }));
  g._resolveLoop({ loop: ring(50), area: 7800, centroid: { x: 700, y: 380 }, closedBy: 'snap' });
  assert.equal(boss.hp, 3);
  g._resolveLoop({ loop: ring(boss.r + 20), area: 22000, centroid: { x: 700, y: 380 }, closedBy: 'snap' });
  assert.equal(boss.hp, 2);
});

test('a god-mode bot finishes all three windows on five seeds (QA baseline, not human time)', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const g = new CoreGame(T, { seed, god: true });
    const bot = new LassoBot();
    g.start();
    for (let i = 0; i < 60 * 480 && g.mode !== 'result'; i++) { g.step(DT, bot.input(g)); g.events.length = 0; }
    assert.equal(g.won, true, `seed ${seed} at ${g.windowName}`);
    assert.equal(g.stats.windowTimes.length, 3);
  }
});

test('same seed, same inputs, same run', () => {
  const run = () => {
    const g = new CoreGame(T, { seed: 42, god: true });
    const bot = new LassoBot();
    g.start();
    for (let i = 0; i < 60 * 40; i++) { g.step(DT, bot.input(g)); g.events.length = 0; }
    return JSON.stringify(g.debugState());
  };
  assert.equal(run(), run());
});

test('boss attacks announce themselves: a telegraph event, then the attack 0.9s later', () => {
  const g = fresh({ startWindow: 2, god: true });
  const boss = g.spawn('boss', 640, 200, { hp: 5, maxHp: 5, stun: 0 });
  boss.r = T.VIEWPORT.BOSS_R;
  g.boss = boss;
  const seen = [];
  for (let i = 0; i < 20 / DT && seen.filter(e => e.type === 'telegraph').length < 4; i++) {
    g.step(DT, {});
    for (const e of g.events) if (['telegraph', 'rub', 'crumbs', 'summon'].includes(e.type)) seen.push(e);
    g.events.length = 0;
  }
  const teles = seen.filter(e => e.type === 'telegraph');
  assert.ok(teles.length >= 3, 'telegraph events exist');
  for (const tl of teles.slice(0, 3)) {
    assert.ok(['rub', 'crumbs', 'summon'].includes(tl.attack), `attack ${tl.attack}`);
    const hit = seen.find(e => e.type === tl.attack && e.t > tl.t);
    assert.ok(hit, `${tl.attack} followed`);
    assert.ok(Math.abs(hit.t - tl.t - T.VIEWPORT.TELEGRAPH_S) < 0.05, `gap ${hit.t - tl.t}`);
  }
});

test('an event keeps its own type and time whatever the payload holds', () => {
  const g = fresh();
  g.time = 12.5;
  g.emit('probe', { type: 'other', t: 0, x: 1 });
  const e = g.events.at(-1);
  assert.equal(e.type, 'probe');
  assert.equal(e.t, 12.5);
  assert.equal(e.x, 1);
});

// ---- how PAINT and VIEWPORT open (GDD v2.0 §4.2, §4.3): in use from the first frame, nothing on top of the player
test('PAINT opens with swarms, a brush and two tools already on the canvas, all away from the player', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = new CoreGame(T, { seed, startWindow: 1 });
    g.start();
    const W = T.PAINT, p = g.player;
    const of = kind => g.entities.filter(e => e.kind === kind);
    assert.equal(of('pixel').length, W.OPEN_SWARMS * W.PIXEL_GROUP[0]);
    assert.equal(of('brush').length, W.OPEN_BRUSHES);
    assert.deepEqual(g.entities.filter(e => KINDS[e.kind].ui).map(e => e.kind), ['tool_eraser', 'layer_eye'].slice(0, W.OPEN_TOOLS));
    for (const e of g.entities) {
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      assert.ok(d >= (KINDS[e.kind].ui ? 200 : W.OPEN_KEEP - 60), `seed ${seed}: ${e.kind} opens ${d.toFixed(0)} from the player`);
    }
    const [a, b] = g.entities.filter(e => KINDS[e.kind].ui);
    assert.ok(Math.abs(a.x - b.x) >= 330 || Math.abs(a.y - b.y) >= 60, `seed ${seed}: the two tools' help lines would overlap`);
    for (const e of of('brush')) assert.ok(e.fireIn >= W.BRUSH_FIRE_S - 0.01, 'the opening brush does not fire in the first second');
    // the next timed tool carries on the cycle
    assert.equal(g.timers.toolIx, W.OPEN_TOOLS);
  }
});

test('VIEWPORT opens with EXTRUDE a short walk from the player, clear of where the boss comes in', () => {
  const a = T.ARENA, W = T.VIEWPORT;
  const spots = [[a.x + a.w / 2, a.y + a.h / 2], [a.x + 30, a.y + 30], [a.x + a.w - 30, a.y + a.h - 30], [a.x + a.w / 2, a.y + 100], [a.x + 40, a.y + a.h - 40]];
  for (const [px, py] of spots) for (const seed of [1, 2, 3]) {
    const g = new CoreGame(T, { seed, startWindow: 2 });
    g.player.x = px; g.player.y = py;
    g._enterWindow(2);
    const ex = g.entities.filter(e => e.kind === 'extrude');
    assert.equal(ex.length, 1, 'one EXTRUDE from the first frame');
    const d = Math.hypot(ex[0].x - px, ex[0].y - py);
    assert.ok(d >= 120 && d <= 420, `player at ${px | 0},${py | 0}: EXTRUDE is ${d.toFixed(0)} away`);
    assert.ok(ex[0].x >= a.x + 90 && ex[0].x <= a.x + a.w - 90 && ex[0].y >= a.y + 90 && ex[0].y <= a.y + a.h - 90, 'inside the edges');
    assert.ok(Math.hypot(ex[0].x - (a.x + a.w / 2), ex[0].y - (a.y + 120)) >= 239, 'not under the boss as it comes in');
    assert.equal(g.count('cube'), W.OPEN_CUBES);
    assert.equal(g.count('boss'), 0, 'the Eraser comes a second later');
  }
  // looping the first EXTRUDE brings the next one back after EXTRUDE_RESPAWN_S, as before
  const g = new CoreGame(T, { seed: 4, startWindow: 2, god: true });
  g.start();
  for (let i = 0; i < 2 / DT; i++) g.step(DT, {});
  const e = g.entities.find(o => o.kind === 'extrude');
  KINDS.extrude.onCapture(e, g); e.dead = true;
  assert.equal(g.timers.extrudeAt, g.windowTime + W.EXTRUDE_RESPAWN_S);
});

test('a fading stroke grants one extra attempt, even when several samples expire', () => {
  const g = new CoreGame(T, { seed: 3 });
  g.start();
  for (let i = 0; i < 45; i++) g.step(DT, { x: 1, y: 0 });
  drain(g, T.TRAIL.life);
  assert.equal(g.events.filter(e => e.type === 'trailFade').length, 1);
  assert.equal(g.stats.trailCuts, 0);
  for (let i = 0; i < 45; i++) g.step(DT, { x: -1, y: 0 });
  drain(g, T.TXT.CARET_GRACE_S + T.TXT.CARET_FIRST_S + 0.3 - g.windowTime);
  assert.equal(g.count('caret'), 0);
  drain(g, T.TXT.CARET_RETRY_S);
  assert.equal(g.count('caret'), 1);
  assert.equal(g.events.filter(e => e.type === 'firstCaret').length, 1);
  g.reset(3);
  assert.equal(g.stats.trailFades, 0);
  assert.equal(g.trail.faded, false);
});

test('multiple empty loops extend the opening only once, until the first cut', () => {
  const g = new CoreGame(T, { seed: 3, noAugments: true });
  g.start();
  g.entities = [];
  g.timers.line = Infinity;
  assert.ok(circleAround(g, 500, 350, 60));
  assert.ok(circleAround(g, 500, 350, 60));
  assert.equal(g.stats.emptyLoops, 2);
  drain(g, T.TXT.CARET_GRACE_S + T.TXT.CARET_FIRST_S + 0.1 - g.windowTime);
  assert.equal(g.count('caret'), 0);
  drain(g, T.TXT.CARET_RETRY_S);
  assert.equal(g.count('caret'), 1);
});

test('TXT gives extra TEAR for a hand-looped line without buffing scroll or score', () => {
  const g = fresh();
  g.spawn('textline', 500, 380);
  assert.ok(circleAround(g, 500, 380, 80));
  assert.equal(g.rip, 0.75);
  assert.equal(g.score, 55);
  g.spawn('textline', 700, 300);
  KINDS.scrollthumb.onCapture({x:1000,y:300},g);
  assert.equal(g.rip, 1.25);
  assert.equal(g.tearSources.scroll, 0.5);
});

test('TXT keeps the opening grace, caps cursors and still requires looping FIND', () => {
  const g = new CoreGame(T, {seed:7, god:true, noAugments:true});
  g.start();
  g.player.invuln = 60;
  drain(g, 44.9);
  assert.equal(g.count('caret'), 2);
  assert.equal(g.exitSpawned, false);
  drain(g, 0.2);
  assert.equal(g.count('findbox'), 1);
  assert.equal(g.mode, 'play');
});
