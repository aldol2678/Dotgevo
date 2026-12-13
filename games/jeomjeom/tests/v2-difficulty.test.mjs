// Easy, Normal and Hard: what each level changes, what it must not, and where its records are kept.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
import { COPY } from '../src/v2/copy.js';
import { applyCard } from '../src/v2/augments.js';
import { DEFAULT_LEVEL, LEVELS, levelOf, toolPointer, tuningFor } from '../src/v2/difficulty.js';
import { levelAt } from '../src/v2/studio.js';
import {
  BEST_KEY, LEVEL_KEY, STAMPS_KEY, bestKey, loadBest, loadLevel, loadRecords, loadStamps, recordBest, recordStamps,
  saveLevel, stampsKey,
} from '../src/v2/summary.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const dt = 1 / 60;
const SQUARE = [{ x: 400, y: 250 }, { x: 600, y: 250 }, { x: 600, y: 450 }, { x: 400, y: 450 }];
const cutSquare = (g) => { g._resolveLoop({ loop: SQUARE, centroid: { x: 500, y: 350 }, closedBy: 'cross' }); g._ripGauge(); };

function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}
const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };

function paint(difficulty, seed = 7) {
  const g = new CoreGame(T, { seed, startWindow: 1, difficulty });
  g.start();
  g.entities = [];
  return g;
}
function botRun(opts, frames, base = T) {
  const g = new CoreGame(base, opts), bot = new LassoBot();
  g.start();
  for (let i = 0; i < frames && g.mode !== 'result'; i++) {
    g.step(dt, bot.input(g, dt));
    g.events.length = 0;
  }
  return g;
}

test('three levels, Normal by default, and anything else is Normal', () => {
  assert.deepEqual(LEVELS, ['easy', 'normal', 'hard']);
  assert.equal(DEFAULT_LEVEL, 'normal');
  for (const [given, level] of [['easy', 'easy'], ['HARD', 'hard'], ['normal', 'normal'], ['', 'normal'], [null, 'normal'], [undefined, 'normal'], ['insane', 'normal'], [3, 'normal']]) {
    assert.equal(levelOf(given), level, String(given));
  }
  assert.equal(new CoreGame(T).difficulty, 'normal');
  assert.equal(new CoreGame(T, { difficulty: 'hard' }).debugState().difficulty, 'hard');
  for (const level of LEVELS) {
    assert.ok(T.DIFFICULTY[level], `${level} is in balance.json`);
    assert.equal(typeof COPY.difficulty.names[level], 'string');
    assert.equal(typeof COPY.difficulty.notes[level], 'string');
  }
});

test('Normal is balance.json as written, and a level never rewrites the shared numbers', () => {
  const before = JSON.stringify(T);
  const normal = tuningFor(T, 'normal');
  for (const key of Object.keys(T)) assert.deepEqual(normal[key], T[key], key);
  assert.notEqual(normal.VIEWPORT, T.VIEWPORT, 'a card rewrites VIEWPORT: every run needs its own');
  const easy = tuningFor(T, 'easy'), hard = tuningFor(T, 'hard');
  easy.TRAIL.life = 99;
  hard.PAINT.FLANK.SHARE = 1;
  hard.VIEWPORT.BOSS_HP = 1;
  assert.equal(JSON.stringify(T), before);
  assert.equal(tuningFor(T, 'easy').TRAIL.life, 4.5);
});

test('only the listed numbers differ between levels', () => {
  const changed = (level) => {
    const t = tuningFor(T, level), out = [];
    for (const key of Object.keys(t)) {
      if (key === 'DIFFICULTY' || JSON.stringify(t[key]) === JSON.stringify(T[key])) continue;
      if (t[key] === null || typeof t[key] !== 'object') { out.push(key); continue; }
      for (const k of Object.keys(t[key])) if (JSON.stringify(t[key][k]) !== JSON.stringify(T[key]?.[k])) out.push(`${key}.${k}`);
    }
    return out.sort();
  };
  assert.deepEqual(changed('normal'), []);
  assert.deepEqual(changed('easy'), ['GUIDE.TOOL_HINTS_REPEAT', 'GUIDE.TOOL_NOTICE', 'GUIDE.TOOL_POINTER', 'PAINT.TOOL_EVERY_S', 'TRAIL.life']);
  assert.deepEqual(changed('hard'), ['MULTI_COUNT_CAP', 'PAINT.FLANK', 'PAINT.MULTI_TEAR_CAP', 'PAINT.TOOL_EVERY_S']);
  // Vitals, enemy counts, timers and the boss are the same on every level.
  for (const level of LEVELS) {
    const t = tuningFor(T, level);
    for (const key of ['VITALS', 'TXT', 'VIEWPORT', 'AUGMENT', 'FOLD']) assert.deepEqual(t[key], T[key], `${level} ${key}`);
  }
});

test('an older cached balance.json without the new blocks plays every level as Normal', () => {
  const old = structuredClone(T);
  delete old.DIFFICULTY;
  delete old.GUIDE;
  delete old.PAINT.TOOL_COMBO;
  for (const level of LEVELS) {
    assert.deepEqual(tuningFor(old, level).TRAIL, T.TRAIL);
    assert.equal(toolPointer(new CoreGame(old, { difficulty: level, startWindow: 1 })), null);
  }
  const a = botRun({ seed: 4, difficulty: 'hard', noAugments: true }, 60 * 150, old);
  const b = botRun({ seed: 4, difficulty: 'normal', noAugments: true, toolCombo: false }, 60 * 150);
  const strip = (s) => { delete s.difficulty; return JSON.stringify(s); };
  assert.equal(strip(a.debugState()), strip(b.debugState()));
  assert.ok(a.windowIndex >= 1, 'the run got past TXT');
});

test('a level is chosen on the title only and survives a restart', () => {
  const g = new CoreGame(T, { seed: 9 });
  assert.equal(g.setDifficulty('easy'), 'easy');
  assert.equal(g.trail.o.life, 4.5);
  assert.equal(g.seed, 9, 'choosing a level does not move the seed');
  g.start();
  assert.equal(g.setDifficulty('hard'), 'easy', 'a run keeps the level it started with');
  g.reset();
  assert.equal(g.difficulty, 'easy');
  assert.equal(g.setDifficulty('nonsense'), 'normal');
});

test('Easy: the line lasts a second longer, and Long Ink Pen adds the same 1.5 s on every level', () => {
  for (const [level, life, withCard] of [['easy', 4.5, 6], ['normal', 3.5, 5], ['hard', 3.5, 5]]) {
    const g = new CoreGame(T, { seed: 1, difficulty: level });
    assert.equal(g.trail.o.life, life, level);
    applyCard(g, 'long_memory');
    assert.equal(g.trail.o.life, withCard, `${level} with the card`);
  }
  assert.ok(COPY.build.cards.long_memory.join(' ').includes('1.5s longer'));
  assert.equal(COPY.title.life(4.5), 'Your line fades after 4.5s.');
});

test('Easy: the pointer names a tool to walk to; the other levels have none', () => {
  const g = paint('easy');
  assert.equal(toolPointer(g), null, 'nothing to point at');
  const far = g.spawn('tool_eraser', g.player.x + 400, g.player.y);
  const near = g.spawn('layer_lock', g.player.x - 150, g.player.y);
  assert.equal(toolPointer(g), near);
  near.dead = true;
  assert.equal(toolPointer(g), far);
  g.exitSpawned = true;
  assert.equal(toolPointer(g), null, 'an open exit comes first');
  for (const level of ['normal', 'hard']) {
    const other = paint(level);
    other.spawn('tool_eraser', 300, 300);
    assert.equal(toolPointer(other), null, level);
    assert.equal(other.T.GUIDE.TOOL_HINTS_REPEAT, false);
  }
  assert.equal(g.T.GUIDE.TOOL_HINTS_REPEAT, true);
  assert.equal(g.T.GUIDE.TOOL_NOTICE, true);

  // VIEWPORT: XYZ while the Eraser can still dodge, EXTRUDE otherwise.
  const v = new CoreGame(T, { seed: 3, startWindow: 2, difficulty: 'easy' });
  v.start();
  v.entities = [];
  v.boss = v.spawn('boss', 640, 230, { hp: 6, maxHp: 6, stun: 0 });
  const extrude = v.spawn('extrude', 300, 400), xyz = v.spawn('gizmo', 900, 400);
  assert.equal(toolPointer(v), extrude, 'phase 1: pillars track, no lock needed');
  v.boss.hp = 3;
  assert.equal(toolPointer(v), xyz);
  v.boss.locked = true;
  assert.equal(toolPointer(v), extrude, 'already locked: strike');
});

test('Normal alone spaces PAINT tools out; a first half minute still shows four on every level', () => {
  // 13 s was the interval before the tool combo. Normal has 15 s to offset the combo; Easy and Hard keep 13.
  assert.deepEqual(LEVELS.map(level => tuningFor(T, level).PAINT.TOOL_EVERY_S), [13, 15, 13]);
  for (const level of LEVELS) assert.equal(tuningFor(T, level).PAINT.TOOL_FIRST_S, 8, level);
  const arrivals = (difficulty, seconds) => {
    const g = new CoreGame(T, { seed: 7, startWindow: 1, god: true, difficulty });
    g.start();
    const at = [];
    const note = () => { for (const e of g.events) if (e.type === 'toolSpawn') at.push(Math.round(g.windowTime)); g.events.length = 0; };
    note();
    for (let i = 0; i < 60 * seconds; i++) { g.step(dt); note(); }
    return at;
  };
  assert.deepEqual(arrivals('normal', 45), [0, 0, 8, 23, 38]);
  assert.deepEqual(arrivals('easy', 45), [0, 0, 8, 21, 34]);
  assert.deepEqual(arrivals('hard', 45), [0, 0, 8, 21, 34]);
  for (const level of LEVELS) assert.equal(arrivals(level, 30).length, 4, `${level}: the combo can still be learnt early`);
});

test('a tool arriving in PAINT is announced to the renderer on every level', () => {
  const g = new CoreGame(T, { seed: 5, startWindow: 1 });
  const opening = g.events.filter(e => e.type === 'toolSpawn');
  assert.equal(opening.length, T.PAINT.OPEN_TOOLS);
  g.start();
  g.events.length = 0;
  g.timers.tool = 0;
  g.window.update(g, dt);
  const [event] = g.events.filter(e => e.type === 'toolSpawn');
  assert.ok(['tool_eraser', 'layer_eye', 'layer_lock'].includes(event.kind));
  assert.equal(g.count(event.kind) >= 1, true);
});

test('Hard: part of each pixel group is a flanker; Normal and Easy draw nothing extra', () => {
  const flankers = (level) => {
    const g = new CoreGame(T, { seed: 11, startWindow: 1, difficulty: level });
    const pixels = g.entities.filter(e => e.kind === 'pixel');
    return { pixels: pixels.length, flank: pixels.filter(e => e.flank).length, sides: new Set(pixels.map(e => e.flank).filter(Boolean)) };
  };
  assert.equal(flankers('normal').flank, 0);
  assert.equal(flankers('easy').flank, 0);
  let pixels = 0, flank = 0;
  const sides = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const g = new CoreGame(T, { seed, startWindow: 1, difficulty: 'hard' });
    for (const e of g.entities) if (e.kind === 'pixel') { pixels++; if (e.flank) { flank++; sides.add(e.flank); } }
  }
  const share = flank / pixels;
  assert.ok(Math.abs(share - T.DIFFICULTY.hard.PAINT.FLANK.SHARE) < 0.08, `share ${share.toFixed(2)}`);
  assert.deepEqual([...sides].sort(), [-1, 1]);
  // Same seed, same level: the same run.
  const a = botRun({ seed: 6, startWindow: 1, difficulty: 'hard' }, 60 * 20).debugState();
  const b = botRun({ seed: 6, startWindow: 1, difficulty: 'hard' }, 60 * 20).debugState();
  assert.deepEqual(a, b);
});

test('Hard: a flanker comes in from the side of the player\'s path, then turns in', () => {
  const walk = (flank) => {
    const g = paint('hard');
    g.timers = { pixel: Infinity, brush: Infinity, tool: Infinity };
    g.player.x = 700; g.player.y = 380; g.player.dirX = 1; g.player.dirY = 0;
    const e = g.spawn('pixel', 300, 380);
    e.flank = flank;
    e.wob = 0;
    let side = 0;
    for (let i = 0; i < 60 * 4.5; i++) { g.window.update(g, dt); g._updateEntities(dt); side = Math.max(side, Math.abs(e.y - 380)); }
    return { e, side };
  };
  const straight = walk(0), left = walk(-1), right = walk(1);
  assert.ok(straight.side < 25, `a plain pixel walks straight in (${straight.side.toFixed(0)} px)`);
  assert.ok(left.side > 70 && right.side > 70, 'a flanker swings wide');
  assert.ok(left.e.y < 380 && right.e.y > 380, 'one to each side of the path');
  // Once at the player's side it is an ordinary pixel again and closes in.
  const g = paint('hard');
  g.timers = { pixel: Infinity, brush: Infinity, tool: Infinity };
  g.player.dirX = 1; g.player.dirY = 0;
  const e = g.spawn('pixel', g.player.x, g.player.y + 120 + 60);
  e.flank = 1;
  for (let i = 0; i < 60 * 3 && e.flank; i++) g._updateEntities(dt);
  assert.equal(e.flank, 0);
  const d0 = Math.hypot(e.x - g.player.x, e.y - g.player.y);
  for (let i = 0; i < 30; i++) g._updateEntities(dt);
  assert.ok(Math.hypot(e.x - g.player.x, e.y - g.player.y) < d0);
});

test('Hard: the multi-cut TEAR bonus stops at the cap and the score bonus stops growing', () => {
  const cut = (level, n) => {
    const g = paint(level);
    g.opts.toolCombo = false;
    for (let i = 0; i < n; i++) g.spawn('pixel', 500 + i, 350);
    cutSquare(g);
    return g;
  };
  for (const [n, normal, hard] of [[2, 2, 2], [3, 4, 4], [6, 9, 9], [8, 12, 11], [12, 18, 15], [20, 30, 23]]) {
    assert.equal(cut('normal', n).rip, normal, `Normal ×${n}`);
    assert.equal(cut('easy', n).rip, normal, `Easy ×${n}`);
    assert.equal(cut('hard', n).rip, hard, `Hard ×${n}`);
  }
  assert.equal(cut('hard', 12).tearSources.bonus, T.DIFFICULTY.hard.PAINT.MULTI_TEAR_CAP);
  // Score: 1 + 0.25 per extra thing, counted up to MULTI_COUNT_CAP things on Hard.
  const per = (n) => 1 + T.MULTI_BONUS * (n - 1);
  assert.equal(cut('hard', 6).score, cut('normal', 6).score, 'below the cap nothing changes');
  assert.equal(cut('hard', 8).score, cut('normal', 8).score);
  const normal = cut('normal', 12).score, hard = cut('hard', 12).score;
  assert.ok(Math.abs(hard / normal - per(8) / per(12)) < 0.001, `${hard} / ${normal}`);
  // The loop still counts in full for the BIG LOOP stamp and the guard it grants.
  assert.equal(cut('hard', 20).stats.biggest, 20);
  assert.equal(cut('hard', 8).player.invuln, T.PAINT.MULTI_GUARD_S.large);
});

test('every level can be played to the end by the bot', () => {
  for (const level of LEVELS) {
    const g = botRun({ seed: 2, god: true, difficulty: level }, 60 * 400);
    assert.equal(g.mode, 'result', level);
    assert.ok(g.won, `${level} cleared`);
    assert.equal(g.debugState().difficulty, level);
  }
});

// ---------------------------------------------------------------- records
test('records: Normal keeps the old keys, so a best saved before there were levels is the Normal best', () => {
  assert.equal(bestKey('normal'), BEST_KEY);
  assert.equal(bestKey('easy'), 'dotgevo_v2_best_easy');
  assert.equal(bestKey('hard'), 'dotgevo_v2_best_hard');
  assert.equal(stampsKey('normal'), STAMPS_KEY);
  assert.equal(stampsKey('hard'), 'dotgevo_v2_stamps_hard');
  const st = memoryStorage({ dotgevo_v2_best: '78631' }); // what an older build left behind
  assert.equal(loadBest(st), 78631);
  assert.equal(loadBest(st, 'normal'), 78631);
  assert.equal(loadBest(st, 'easy'), 0);
  assert.equal(loadBest(st, 'hard'), 0);
  assert.deepEqual(loadRecords(st), {
    easy: { best: 0, stamps: [] }, normal: { best: 78631, stamps: [] }, hard: { best: 0, stamps: [] },
  });
  assert.equal(st.m.size, 1, 'reading moves nothing');
});

test('records: each level keeps its own best', () => {
  const st = memoryStorage({ dotgevo_v2_best: '5000' });
  assert.deepEqual(recordBest(st, 1200, { level: 'hard' }), { best: 1200, isNew: true });
  assert.deepEqual(recordBest(st, 900, { level: 'easy' }), { best: 900, isNew: true });
  assert.deepEqual(recordBest(st, 4000, { level: 'normal' }), { best: 5000, isNew: false });
  assert.deepEqual(recordBest(st, 4000), { best: 5000, isNew: false }, 'no level given means Normal');
  assert.deepEqual(recordBest(st, 6000.9, { level: 'normal' }), { best: 6000, isNew: true });
  assert.deepEqual(recordBest(st, 99999, { level: 'hard', assisted: true }), { best: 1200, isNew: false });
  assert.deepEqual([...st.m.entries()].sort(), [
    ['dotgevo_v2_best', '6000'], ['dotgevo_v2_best_easy', '900'], ['dotgevo_v2_best_hard', '1200'],
  ]);
  for (const junk of ['abc', '-5', '', 'NaN', '{}']) {
    assert.equal(loadBest(memoryStorage({ dotgevo_v2_best_hard: junk }), 'hard'), 0, junk);
  }
  assert.equal(loadBest(blocked, 'easy'), 0);
  assert.deepEqual(recordBest(blocked, 700, { level: 'easy' }), { best: 700, isNew: true });
});

test('records: stamps are added to the level they were earned on and never taken away', () => {
  const won = (level, stats) => {
    const g = new CoreGame(T, { seed: 1, difficulty: level });
    g.won = true;
    Object.assign(g.stats, { hits: 3, biggest: 0, closeCalls: 0 }, stats);
    return g;
  };
  const st = memoryStorage();
  assert.deepEqual(loadStamps(st, 'hard'), []);
  assert.deepEqual(recordStamps(st, won('hard', { biggest: 25 })), { kept: ['bigLoop'], fresh: ['bigLoop'] });
  assert.deepEqual(recordStamps(st, won('hard', { hits: 0 })), { kept: ['unerased', 'bigLoop'], fresh: ['unerased'] });
  assert.deepEqual(recordStamps(st, won('hard', {})), { kept: ['unerased', 'bigLoop'], fresh: [] }, 'a plain clear keeps them');
  assert.deepEqual(recordStamps(st, won('easy', { closeCalls: 9 })), { kept: ['closeShave'], fresh: ['closeShave'] });
  assert.deepEqual(loadStamps(st, 'normal'), []);
  assert.deepEqual(loadStamps(st, 'hard'), ['unerased', 'bigLoop']);
  assert.equal(st.m.get('dotgevo_v2_stamps_hard'), '["unerased","bigLoop"]');
  assert.equal(st.m.get('dotgevo_v2_stamps_easy'), '["closeShave"]');
  assert.equal(st.m.has(STAMPS_KEY), false);

  const lost = won('hard', { hits: 0, biggest: 30, closeCalls: 9 });
  lost.won = false;
  assert.deepEqual(recordStamps(memoryStorage(), lost), { kept: [], fresh: [] }, 'only a cleared run earns stamps');
  assert.deepEqual(recordStamps(memoryStorage(), won('normal', { hits: 0 }), { assisted: true }), { kept: [], fresh: [] });
  for (const junk of ['nope', '{"a":1}', '["unknown","bigLoop",7]', '']) {
    assert.deepEqual(loadStamps(memoryStorage({ [STAMPS_KEY]: junk })), junk.includes('bigLoop') ? ['bigLoop'] : [], junk);
  }
  assert.deepEqual(loadStamps(blocked, 'hard'), []);
  assert.deepEqual(recordStamps(blocked, won('normal', { hits: 0 })), { kept: ['unerased'], fresh: ['unerased'] });
});

test('records: the chosen level is remembered, and nonsense in storage is Normal', () => {
  const st = memoryStorage();
  assert.equal(loadLevel(st), 'normal');
  assert.equal(saveLevel(st, 'hard'), 'hard');
  assert.equal(st.m.get(LEVEL_KEY), 'hard');
  assert.equal(loadLevel(st), 'hard');
  assert.equal(loadLevel(memoryStorage({ [LEVEL_KEY]: 'godlike' })), 'normal');
  assert.equal(loadLevel(blocked), 'normal');
  assert.equal(saveLevel(blocked, 'easy'), 'easy');
  assert.equal(loadLevel(null), 'normal');
});

test('the title has one chip per level, side by side, below the start button', () => {
  const hit = [];
  for (let x = 100; x <= 500; x += 4) hit.push(levelAt(x, 648));
  assert.deepEqual([...new Set(hit.filter(i => i >= 0))], [0, 1, 2]);
  assert.equal(levelAt(150, 591), -1, 'the start button is not a chip');
  assert.equal(levelAt(150, 700), -1);
  assert.equal(levelAt(900, 648), -1);
  assert.match(COPY.result.level(COPY.difficulty.names.hard), /HARD/);
});
