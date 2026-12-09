import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../src/engine.js';
import { EraserExe } from '../src/eraser-exe.js';
import { ERASER_EXE, STAGES, STAGE_COPY, TIMELAPSE_STEPS, eraserLine, lineageEpithet, lineageSteps } from '../src/copy.js';
import { PROGRESS_KEY, isStageUnlocked, readProgress, recordStageClear } from '../src/progress.js';
import { planTimelapse, timelapseAt } from '../src/result.js';
import { CRUMPLE_SECONDS, drawCrumple } from '../src/paper-motion.js';

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    data,
  };
}

test('every lineage earns one title; an unhit run is Unerased', () => {
  const seen = new Set();
  for (const style0D of ['blade', 'whip']) {
    for (const style1D of ['spike', 'ward']) {
      for (const dominantShape of ['triangle', 'square', 'poly']) {
        const title = lineageEpithet({ style0D, style1D, dominantShape });
        assert.match(title, /^[A-Z][a-z]+ [A-Z][a-z]+$/);
        seen.add(title);
      }
    }
  }
  assert.equal(seen.size, 12);
  assert.equal(lineageEpithet({ style0D: 'blade', style1D: 'spike', dominantShape: 'triangle' }), 'Razor Glider');
  assert.equal(lineageEpithet({ style0D: 'whip', style1D: 'ward', dominantShape: 'poly' }, { unerased: true }),
    'Unerased Woven Crane');
  assert.equal(lineageEpithet(null), '');
  assert.equal(lineageEpithet({ style0D: 'blade', style1D: 'spike', dominantShape: 'circle' }), '');
});

test('a lineage title splits into the three dimensions that decided it', () => {
  assert.deepEqual(lineageSteps('Swift Blade → Thorn Hunter → Air Wing'), [
    { dimension: '0D', name: 'Swift Blade' },
    { dimension: '1D', name: 'Thorn Hunter' },
    { dimension: '2D', name: 'Air Wing' },
  ]);
  assert.deepEqual(lineageSteps('Something else'), []);
  assert.deepEqual(lineageSteps(undefined), []);
});

test('stage and ERASER.EXE copy is short, English and complete', () => {
  assert.deepEqual(STAGES.map(s => s.name), ['THE ERASER', 'THE SCISSORS']);
  assert.equal(STAGE_COPY.unlockBanner, 'STAGE 2 : THE SCISSORS UNLOCKED');
  assert.equal(STAGE_COPY.slot(STAGES[1]), 'STAGE 2 · THE SCISSORS');
  assert.equal(TIMELAPSE_STEPS.length, 4);
  assert.equal(eraserLine('hit', 1), '1 mark erased.');
  assert.equal(eraserLine('hit', 3), '3 marks erased.');
  assert.equal(eraserLine('struck', 2, 3), 'Error: heart 2 of 3 lost.');
  // The window never tells the player the opposite of the bottom hint ("Close a loop around it").
  assert.equal(eraserLine('heart'), 'Warning: heart exposed.');
  assert.equal(eraserLine('no-such-line'), '');
  for (const key of Object.keys(ERASER_EXE.lines)) {
    const line = eraserLine(key, 2, 3);
    assert.ok(line.length > 0 && line.length <= 33, `${key}: "${line}" must fit the window`);
    assert.match(line, /^[\x20-\x7E…]+$/, `${key} is plain English`);
  }
});

test('the first Stage 1 clear unlocks Stage 2 once and is remembered', () => {
  const storage = memoryStorage();
  assert.deepEqual(readProgress(storage), { unlocked: 1, clears: {} });
  assert.equal(isStageUnlocked(2, storage), false);

  const first = recordStageClear(1, storage);
  assert.equal(first.unlockedNow, 2);
  assert.deepEqual(first.progress, { unlocked: 2, clears: { 1: 1 } });
  assert.equal(isStageUnlocked(2, storage), true);

  const again = recordStageClear(1, storage);
  assert.equal(again.unlockedNow, 0);
  assert.deepEqual(JSON.parse(storage.data.get(PROGRESS_KEY)), { unlocked: 2, clears: { 1: 2 } });
});

test('damaged or missing progress reads as a fresh save and never throws', () => {
  assert.deepEqual(readProgress(memoryStorage({ [PROGRESS_KEY]: '{oops' })), { unlocked: 1, clears: {} });
  assert.deepEqual(readProgress(memoryStorage({ [PROGRESS_KEY]: '{"unlocked":99,"clears":{"1":-4,"2":"x"}}' })),
    { unlocked: 2, clears: {} });
  assert.deepEqual(readProgress(null), { unlocked: 1, clears: {} });
  const blocked = { getItem: () => null, setItem: () => { throw new Error('quota'); } };
  assert.equal(recordStageClear(1, blocked).unlockedNow, 2);
});

test('the timelapse redraws the layers in order and skips quickly past missing ones', () => {
  const full = planTimelapse({ dot: true, line: true, plane: true, solid: true });
  assert.deepEqual(full.phases.map(p => p.key), ['dot', 'line', 'plane', 'solid', 'sign']);
  assert.ok(full.total > 4 && full.total < 5.5, `a clear's timelapse is about five seconds (${full.total})`);

  const start = timelapseAt(full, 0);
  assert.deepEqual(start.reveal, { dot: 0, line: 0, plane: 0, solid: 0, sign: 0 });
  assert.equal(start.done, false);

  const midLine = timelapseAt(full, (full.phases[1].start + full.phases[1].end) / 2);
  assert.equal(midLine.reveal.dot, 1);
  assert.ok(Math.abs(midLine.reveal.line - 0.5) < 1e-9);
  assert.equal(midLine.reveal.plane, 0);
  assert.equal(midLine.step, 1);

  const end = timelapseAt(full, full.total);
  assert.deepEqual(end.reveal, { dot: 1, line: 1, plane: 1, solid: 1, sign: 1 });
  assert.equal(end.step, 3, 'the signature lands under the last dimension, 3D');
  assert.equal(end.done, true);

  const sparse = planTimelapse({ dot: true, line: false, plane: false, solid: true });
  assert.ok(sparse.total < full.total - 1.2);
});

test('ERASER.EXE shows a line, holds it, and stays open while docked', () => {
  const exe = new EraserExe();
  assert.equal(exe.visible, false);
  exe.say('no-such-line');
  assert.equal(exe.said, 0);

  exe.say('hit', 2);
  for (let i = 0; i < 12; i++) exe.update(1 / 60);
  assert.deepEqual(exe.state(), { visible: true, docked: false, key: 'hit', line: '2 marks erased.' });
  for (let i = 0; i < 180; i++) exe.update(1 / 60);
  assert.equal(exe.visible, false, 'a hit report closes by itself');

  exe.dock(true);
  exe.say('open');
  for (let i = 0; i < 600; i++) exe.update(1 / 60);
  assert.equal(exe.visible, true, 'the window stays while the eraser is on the page');
  exe.say('crash');
  exe.dock(false);
  for (let i = 0; i < 60; i++) exe.update(1 / 60);
  assert.equal(exe.visible, true, 'the crash line is readable before the window closes');
  for (let i = 0; i < 120; i++) exe.update(1 / 60);
  assert.equal(exe.visible, false);
  exe.reset();
  assert.equal(exe.line, '');
});

test('a hit crumples the page where it landed and ERASER.EXE reports what it took', () => {
  const no = () => {};
  const game = Object.create(GameEngine.prototype);
  Object.assign(game, {
    mode: '2d', choice: { active: false }, augment3D: null, augmentState: { picks: [] },
    particles: { ring: no, burst: no }, audio: { playHit: no }, updateAugmentStamps: no, track: no,
    balance: { common: { INK_MAX: 3, INVULN_S: 1, HITSTOP_MS: 50 }, d2: { PURIFY_SMUDGE_MAX: 8 } },
    ink: 3, combo: 0, hitCount: 0, invulnTimer: 0, legacyMarks: { smudges: [] },
    eraserExe: new EraserExe(), crumple: null, nextAugmentDefense: () => null,
  });
  assert.equal(game.damageEye(300, 200), true);
  assert.deepEqual(game.crumple, { x: 300, y: 200, age: 0, seed: 1 });
  assert.equal(game.eraserExe.line, '1 mark erased.');

  game.invulnTimer = 0;
  game.damageEye(310, 210);
  assert.equal(game.ink, 1);
  assert.equal(game.eraserExe.line, 'One ink left. Almost clean.');

  // The boss's first stage cannot take the last ink: it reports the line it erased instead.
  game.invulnTimer = 0;
  game.damageEye(320, 220, null, { spareLastInk: true });
  assert.equal(game.ink, 1);
  assert.equal(game.eraserExe.line, 'Erased your line instead.');
  assert.equal(game.crumple.seed, 3);
});

test('the crumple draws only inside its lifetime and never with an opaque fill', () => {
  const fills = [];
  let strokes = 0;
  const ctx = {
    save: no => no, restore: no => no, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() { fills.push(this.fillStyle); }, stroke() { strokes += 1; },
  };
  drawCrumple(ctx, { x: 100, y: 100, age: -0.1, seed: 1 }, 1280, 720);
  drawCrumple(ctx, { x: 100, y: 100, age: CRUMPLE_SECONDS, seed: 1 }, 1280, 720);
  assert.equal(fills.length + strokes, 0);

  drawCrumple(ctx, { x: 100, y: 100, age: CRUMPLE_SECONDS * 0.1, seed: 1 }, 1280, 720);
  assert.ok(fills.length >= 4 && strokes >= 18);
  for (const fill of fills) {
    const alpha = Number(/rgba\([^)]*,\s*([\d.]+)\)/.exec(fill)[1]);
    assert.ok(alpha <= 0.1 + 1e-9, `facet shade ${alpha}`);
  }
});

test('reduced motion keeps the sheet flat', () => {
  let drawn = 0;
  const ctx = {
    save() {}, restore() {}, beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
    fill() { drawn += 1; }, stroke() { drawn += 1; },
  };
  const game = Object.assign(Object.create(GameEngine.prototype), {
    W: 1280, H: 720, crumple: { x: 100, y: 100, age: CRUMPLE_SECONDS * 0.1, seed: 1 },
    reducedMotion: { matches: true },
  });
  game._renderCrumple(ctx);
  assert.equal(drawn, 0);
  game.reducedMotion = { matches: false };
  game._renderCrumple(ctx);
  assert.ok(drawn > 0);
});
