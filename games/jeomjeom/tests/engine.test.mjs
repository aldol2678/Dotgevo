import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../src/engine.js';

const noop = () => {};

/**
 * M2 X1 regression: in 2D, a lethal bullet hit and a red-dot touch can land
 * in the same tick. The bullet calls damageEye -> finishRun(false), then the
 * red-dot check (same update(), no mode guard) calls on2DComplete(), which
 * either calls finishRun(true) again (non-GL: double bonus + win flip) or
 * goes through executeHandoff -> handoff() (GL: ended run revives as 3D).
 * The guard at the head of finishRun blocks the first path; the guard at
 * the head of on2DComplete blocks the second. Both are tested here on a
 * minimal fake engine state (Object.create on the prototype), following the
 * stub style of the other tests.
 */
function makeFinishRunFake(t) {
  const showResultCalls = [];
  const narration = [];
  const fake = Object.create(GameEngine.prototype);
  const oldDocument = globalThis.document;
  globalThis.document = { getElementById: () => ({ replaceChildren: noop }) };
  t.after(() => {
    clearTimeout(fake.restartButtonTimeout);
    if (oldDocument === undefined) delete globalThis.document;
    else globalThis.document = oldDocument;
  });
  Object.assign(fake, {
    mode: '2d',
    won: undefined,
    firstImprint: null,
    previousImprint: undefined,
    timeMs: 60000,
    time2dEndMs: 60000,
    ink: 2,
    completeness: 95,
    collectedFaces: [{}, {}, {}],
    score: 1000,
    scoreBreakdown: { bonuses: 0 },
    playStartedAt: null,
    choice: { reset: noop },
    augmentState: { picks: [] },
    augmentsEnabled: false,
    audio: { setMusicLayer: noop, playNarration: (line) => narration.push(line) },
    balance: {
      common: { RUN_PAR_S: 150, RESTART_DELAY_S: 2 },
      d2: { P2_FACE_CAP: 16 },
    },
    stageFactories: {
      showResult: (_engine, won) => { showResultCalls.push(won); },
    },
  });
  return { fake, showResultCalls, narration };
}

test('finishRun: second call in the same tick is ignored (M2 X1)', (t) => {
  const { fake, showResultCalls, narration } = makeFinishRunFake(t);
  // First call: lost run (lethal hit). bonus = 0 + 800 + 1900 + 900 = 3600.
  GameEngine.prototype.finishRun.call(fake, false);
  // Second call: red-dot completion trying to flip it to a win.
  GameEngine.prototype.finishRun.call(fake, true);

  assert.equal(fake.mode, 'result');
  assert.equal(fake.won, false, 'a loss must not flip to a win');
  assert.equal(fake.score, 4600, 'end-of-run bonus must be added exactly once');
  assert.equal(fake.scoreBreakdown.bonuses, 3600);
  assert.deepEqual(showResultCalls, [false], 'result screen shown once');
  assert.deepEqual(narration, [], 'the ending line is for wins only');
});

test('finishRun: a single normal call still settles the run', (t) => {
  const { fake, showResultCalls, narration } = makeFinishRunFake(t);
  GameEngine.prototype.finishRun.call(fake, true);

  assert.equal(fake.mode, 'result');
  assert.equal(fake.won, true);
  assert.deepEqual(narration, ['n4'], 'a win speaks the ending line once');
  // clear 3600 + ink 800 + comp 1900 + handoff 900 = 7200
  assert.equal(fake.score, 8200);
  assert.deepEqual(showResultCalls, [true]);
});

function makeOn2DCompleteFake({ mode, glReady }) {
  const calls = { handoff: 0, finishRun: 0, narration: [] };
  const fake = Object.create(GameEngine.prototype);
  Object.assign(fake, {
    mode,
    timeMs: 60000,
    ink: 2,
    augmentsEnabled: false,
    choice: { active: false },
    audio: { playNarration: (line) => calls.narration.push(line) },
    balance: { common: { EVOLVE_INPUT_LOCK_S: 0.15 } },
    _render: noop,
    buildHandoffSnapshot: () => ({}),
    time2dEndMs: undefined,
    completeness: 95,
    generation: 4,
    stage3dGL: glReady ? {} : null,
    foldSnapshot: { getContext: () => ({ drawImage: noop }) },
    canvas: {},
    stageFactories: {},
    executeHandoff: () => { calls.handoff += 1; },
    finishRun: (_won) => { calls.finishRun += 1; },
  });
  return { fake, calls };
}

test('on2DComplete: ignored once the run already ended (GL branch, M2 X1)', () => {
  const { fake, calls } = makeOn2DCompleteFake({ mode: 'result', glReady: true });
  GameEngine.prototype.on2DComplete.call(fake);

  assert.equal(calls.handoff, 0, 'ended run must not revive into 3D');
  assert.deepEqual(calls.narration, [], 'an ended run stays silent');
  assert.equal(fake.mode, 'result');
  assert.equal(fake.generation, 4, '2D completion must not advance generation');
});

test('on2DComplete: ignored once the run already ended (non-GL branch, M2 X1)', () => {
  const { fake, calls } = makeOn2DCompleteFake({ mode: 'result', glReady: false });
  GameEngine.prototype.on2DComplete.call(fake);

  assert.equal(calls.finishRun, 0, 'finishRun must not run a second time');
  assert.equal(fake.mode, 'result');
});

test('on2DComplete: live 2D run still completes normally', () => {
  const { fake, calls } = makeOn2DCompleteFake({ mode: '2d', glReady: false });
  GameEngine.prototype.on2DComplete.call(fake);

  assert.equal(calls.finishRun, 1, 'live completion reaches finishRun once');
  assert.deepEqual(calls.narration, ['n3'], 'the fold line plays once as the fold begins');
  assert.equal(fake.time2dEndMs, 60000);
  assert.equal(fake.generation, 5);
});

test('a delayed public handoff cannot reopen a result or credit the 3D bonus twice', (t) => {
  const originalWindow = globalThis.window;
  globalThis.window = { location: { search: '' } };
  t.after(() => {
    if (originalWindow === undefined) delete globalThis.window;
    else globalThis.window = originalWindow;
  });
  const { fake, showResultCalls } = makeFinishRunFake(t);
  const snapshot = { schema: 'jeomjeom.handoff/v2', run: { runId: 'finished-run' } };
  fake.mode = '3d';
  fake.lastHandoffState = snapshot;
  fake._exposeContract();
  const api = window.JeomJeom;
  const finish = { ok: true, scoreBonus: 123 };
  assert.deepEqual(api.complete3D(finish), { ok: true });
  const settledScore = fake.score;
  assert.deepEqual(api.handoff(structuredClone(snapshot)), { ok: true });
  assert.deepEqual(api.handoff({ ...snapshot, run: { runId: 'other' } }), { ok: false, reason: 'run_finished' });
  assert.deepEqual(api.complete3D(finish), { ok: false, reason: 'not_in_3d' });
  assert.equal(fake.mode, 'result');
  assert.equal(fake.score, settledScore);
  assert.deepEqual(showResultCalls, [true]);
});

test('colour keys: 1–4 pick only a loaded colour, Scroll/E steps over empty bottles, and only on the line and plane', () => {
  const shaken = [];
  const fake = Object.create(GameEngine.prototype);
  Object.assign(fake, {
    mode: '1d', selectedColor: 'ink', tip: { text: '', left: 0 },
    dropsByColor: { ink: 2, vermilion: 0, cobalt: 3, ochre: 0 },
    hud: { shakeSwatch: (c) => shaken.push(c) },
  });
  assert.equal(fake.cycleColor(1), true);
  assert.equal(fake.selectedColor, 'cobalt');
  assert.equal(fake.cycleColor(1), true);
  assert.equal(fake.selectedColor, 'ink');
  assert.equal(fake.cycleColor(-1), true);
  assert.equal(fake.selectedColor, 'cobalt');
  fake.dropsByColor.ink = 0;
  assert.equal(fake.cycleColor(1), false); // nothing else is loaded
  assert.equal(fake.selectedColor, 'cobalt');

  assert.equal(fake.pickColor('ochre'), false);
  assert.deepEqual(shaken, ['ochre']);
  assert.equal(fake.tip.text, 'No Ochre drops yet');
  assert.equal(fake.selectedColor, 'cobalt');
  fake.dropsByColor.ochre = 1;
  assert.equal(fake.pickColor('ochre'), true);
  assert.equal(fake.selectedColor, 'ochre');

  fake.mode = '3d';
  assert.equal(fake.cycleColor(1), false);
  assert.equal(fake.selectedColor, 'ochre');
});
