// GDD v2.0 §9: what the result screen says about a run.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
import { COPY } from '../src/v2/copy.js';
import { BEST_KEY, loadBest, recordBest, stampsFor, tipWindow, windowTimes } from '../src/v2/summary.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const DT = 1 / 60;

function memoryStorage(seed = {}) {
  const m = new Map(Object.entries(seed));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, m };
}
const blocked = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };

function botRun(seed, opts = {}) {
  const g = new CoreGame(T, { seed, god: true, ...opts });
  const bot = new LassoBot();
  g.start();
  for (let i = 0; i < 400 / DT && g.mode !== 'result'; i++) g.step(DT, bot.input(g, DT));
  return g;
}

test('best score: kept when beaten, left alone when not', () => {
  const st = memoryStorage();
  assert.equal(loadBest(st), 0);
  assert.deepEqual(recordBest(st, 1200), { best: 1200, isNew: true });
  assert.equal(st.m.get(BEST_KEY), '1200');
  assert.deepEqual(recordBest(st, 900), { best: 1200, isNew: false });
  assert.deepEqual(recordBest(st, 1200), { best: 1200, isNew: false }, 'a tie is not a new best');
  assert.deepEqual(recordBest(st, 3400.7), { best: 3400, isNew: true });
  assert.equal(loadBest(st), 3400);
});

test('best score: a run with QA help is never recorded', () => {
  const st = memoryStorage({ [BEST_KEY]: '500' });
  assert.deepEqual(recordBest(st, 99999, { assisted: true }), { best: 500, isNew: false });
  assert.equal(st.m.get(BEST_KEY), '500');
});

test('best score: blocked or broken storage never throws and the screen still has a number', () => {
  assert.equal(loadBest(blocked), 0);
  assert.equal(loadBest(null), 0);
  assert.equal(loadBest(memoryStorage({ [BEST_KEY]: 'not a number' })), 0);
  assert.equal(loadBest(memoryStorage({ [BEST_KEY]: '-5' })), 0);
  assert.deepEqual(recordBest(blocked, 700), { best: 700, isNew: true });
  assert.deepEqual(recordBest(null, 700), { best: 700, isNew: true });
});

test('stamps: earned by the run, and only by a cleared run', () => {
  const S = T.STAMPS;
  const run = (won, stats) => ({ won, T, stats: { hits: 0, biggest: 0, closeCalls: 0, ...stats } });
  const earned = g => stampsFor(g).filter(s => s.earned).map(s => s.key);
  assert.deepEqual(earned(run(true, {})), ['unerased']);
  assert.deepEqual(earned(run(true, { hits: 1 })), []);
  assert.deepEqual(earned(run(true, { hits: 2, biggest: S.BIG_LOOP_N - 1, closeCalls: S.CLOSE_SHAVE_N - 1 })), []);
  assert.deepEqual(earned(run(true, { hits: 2, biggest: S.BIG_LOOP_N, closeCalls: S.CLOSE_SHAVE_N })), ['bigLoop', 'closeShave']);
  assert.deepEqual(earned(run(false, { biggest: 99, closeCalls: 99 })), [], 'a failed run earns nothing');
  for (const s of stampsFor(run(true, {}))) {
    const c = COPY.result.stamps[s.key];
    assert.equal(typeof c.name, 'string');
    assert.equal(typeof (typeof c.how === 'function' ? c.how(s.need) : c.how), 'string');
  }
});

test('a cleared run: three window times that add up, no tip', () => {
  const g = botRun(3);
  assert.ok(g.won, 'the god-mode bot clears seed 3');
  const wt = windowTimes(g);
  assert.deepEqual(wt.map(w => w.name), ['txt', 'paint', 'viewport']);
  assert.deepEqual(wt.map(w => w.state), ['done', 'done', 'done']);
  const sum = wt.reduce((a, w) => a + w.time, 0);
  assert.ok(sum > 20 && sum <= g.time, `window times ${sum.toFixed(1)}s within the run's ${g.time.toFixed(1)}s`);
  assert.equal(tipWindow(g), null);
});

test('a failed run: the window it ended in is marked and gets that window\'s tip', () => {
  const g = new CoreGame(T, { seed: 5, startWindow: 1 });
  g.start();
  for (let i = 0; i < 2 / DT; i++) g.step(DT, {});
  const stood = g.windowTime;
  g.player.ink = 1;
  g.player.invuln = 0;
  g.spawn('pixel', g.player.x, g.player.y);
  for (let i = 0; i < 3 / DT && g.mode !== 'result'; i++) g.step(DT, {});
  assert.equal(g.mode, 'result');
  assert.equal(g.won, false);
  const wt = windowTimes(g);
  assert.deepEqual(wt.map(w => w.state), ['unseen', 'ended', 'unseen']);
  assert.ok(stood > 1.9 && wt[1].time >= stood);
  assert.equal(tipWindow(g), 'paint');
  assert.match(COPY.result.tips[tipWindow(g)], /^Tip: /);
});

test('a run that fails in the second window keeps the first window\'s time', () => {
  const g = new CoreGame(T, { seed: 5 });
  g.start();
  g.stats.windowTimes.push(31.25);
  g._enterWindow(1);
  g.windowTime = 12.345;
  g._finish(false);
  assert.deepEqual(windowTimes(g), [
    { name: 'txt', state: 'done', time: 31.25 },
    { name: 'paint', state: 'ended', time: 12.35 },
    { name: 'viewport', state: 'unseen', time: null },
  ]);
});

test('result advice follows the current window and keeps an opened exit first', () => {
  const g = new CoreGame(T, { seed: 3 });
  g.stats.trailFades = 3;
  assert.equal(tipWindow(g), 'fade');
  g.stats.trailCuts = 4;
  assert.equal(tipWindow(g), 'cut');
  g.stats.hits = 5;
  assert.equal(tipWindow(g), 'dodge');
  g.exitSpawned = true;
  assert.equal(tipWindow(g), 'find');
  g._enterWindow(1);
  g.windowTime = 12;
  assert.equal(tipWindow(g), 'fold');
  g.stats.emptyLoops = 2;
  assert.equal(tipWindow(g), 'empty');
  g.exitSpawned = true;
  assert.equal(tipWindow(g), 'layer');
  g.won = true;
  assert.equal(tipWindow(g), null);
});

test('small PAINT cuts suggest grouping until a blast has been achieved', () => {
  const g = new CoreGame(T, { seed: 9, startWindow: 1 });
  g.start();
  g.entities = [];
  const cut = n => {
    for (let i=0; i<n; i++) g.spawn('pixel', 500+i, 350);
    g._resolveLoop({ loop:[{x:400,y:250},{x:600,y:250},{x:600,y:450},{x:400,y:450}],
      centroid:{x:500,y:350}, closedBy:'cross' });
  };
  cut(1);
  cut(1);
  g.stats.hits = 3;
  assert.equal(tipWindow(g), 'paint');
  cut(g.T.BUCKET_MIN);
  assert.equal(tipWindow(g), 'dodge');
});
