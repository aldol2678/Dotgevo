import test from 'node:test';
import assert from 'node:assert/strict';
import { AUGMENT, AUGMENT_SCHEMA, AugmentArchive, createAugmentState, handoffAugments, offerAugments, pickAugment, readHandoffAugments } from '../src/augments.js';
import { GameEngine } from '../src/engine.js';

test('seed 42 returns the fixed three offers without drawing from gameplay randomness', () => {
  const s = createAugmentState();
  const expected = [
    ['double_stroke', 'margin', 'magnetism'],
    ['precision', 'purification', 'long_memory'],
    ['paper_wings', 'fortress', 'architect'],
  ];
  for (const stage of [3, 1, 2]) {
    const offer = offerAugments(s, 42, stage);
    assert.deepEqual(offer.ids, expected[stage - 1]);
    assert.equal(offer.defaultId, offer.ids[1]);
    assert.equal(offerAugments(s, 42, stage), offer);
    assert.equal(pickAugment(s, stage, 'unknown', 'manual', 200, 150), false);
    assert.ok(pickAugment(s, stage, offer.ids[1], 'auto', 240.1, 3000));
    assert.equal(pickAugment(s, stage, offer.ids[0], 'manual', 240, 1), false);
  }
  assert.equal(s.choiceMs, 9000);
  assert.deepEqual(handoffAugments(s).picks, ['margin', 'purification', 'fortress']);
  assert.deepEqual(s.charges, { margin: 1, fortress: 1, restore: 0 });
});

test('all 64 valid combinations survive the handoff and own independent 3D charges', () => {
  const stages = [1, 2, 3].map(stage => Object.keys(AUGMENT).filter(id => AUGMENT[id].stage === stage));
  let runs = 0;
  for (const a of stages[0]) for (const b of stages[1]) for (const c of stages[2]) {
    const state = createAugmentState();
    for (const [index, id] of [a, b, c].entries()) {
      const stage = index + 1;
      for (let seed = 1; ; seed++) {
        const candidate = offerAugments(createAugmentState(), seed, stage);
        if (candidate.ids.includes(id)) { state.offered.push(candidate); break; }
      }
      assert.ok(pickAugment(state, stage, id, 'manual', stage * 4000, 250));
    }
    const payload = handoffAugments(state);
    const stage3d = readHandoffAugments(payload);
    assert.deepEqual(stage3d.picks, [a, b, c]);
    assert.deepEqual(stage3d.charges, { margin: Number(a === 'margin'), fortress: Number(c === 'fortress'), restore: Number(c === 'restore') });
    stage3d.charges.restore = 0;
    assert.equal(payload.charges.restore, Number(c === 'restore'));
    runs++;
  }
  assert.equal(runs, 64);
});

test('old, malformed and cross-stage handoffs can only enable known picks with valid charges', () => {
  for (const ext of [null, {}, {schema: 'wrong', picks: ['margin']}]) {
    assert.deepEqual(readHandoffAugments(ext), { picks: [null, null, null], charges: { margin: 0, fortress: 0, restore: 0 } });
  }
  assert.deepEqual(readHandoffAugments({
    schema: AUGMENT_SCHEMA, picks: ['fortress', { toString: 0 }, 'restore'], charges: {margin: 1, fortress: 1, restore: 1.5},
  }), { picks: [null, null, 'restore'], charges: { margin: 0, fortress: 0, restore: 0 } });
});

test('damage checks invulnerability, Margin, Fortress, then ink; Restore cannot revive', () => {
  const game = Object.create(GameEngine.prototype);
  const no = () => {};
  Object.assign(game, {
    mode: '3d', choice: {active: false}, augment3D: { picks: [], charges: {margin: 1, fortress: 1, restore: 0} },
    particles: {ring: no, burst: no}, audio: {playHit: no}, updateAugmentStamps: no, track: no,
    balance: {common: {INK_MAX: 3, INVULN_S: 1, HITSTOP_MS: 50}}, ink: 3, combo: 4, hitCount: 0,
  });
  const hit = () => game.damageEye(20, 20);
  game.invulnTimer = 1;
  assert.equal(hit(), false);
  assert.equal(game.augmentCharges.margin, 1);
  game.invulnTimer = 0; hit();
  assert.deepEqual([game.ink, game.combo, game.hitCount, game.augmentCharges.margin, game.augmentCharges.fortress], [3,4,0,0,1]);
  game.invulnTimer = 0; hit();
  assert.equal(game.augmentCharges.fortress, 0);
  game.augmentCharges.restore = 1;
  game.restoreInk(); // full
  assert.equal(game.augmentCharges.restore, 1);
  game.invulnTimer = 0; hit();
  assert.deepEqual([game.ink, game.hitCount, game.augmentCharges.restore], [3,1,0]);
  let lost = false;
  globalThis.window = {JeomJeom: {complete3D: result => { lost = !result.ok; }}};
  try {
    game.augmentCharges.restore = 1; game.ink = 1; game.invulnTimer = 0; hit();
    assert.equal(lost, true); assert.equal(game.ink, 0); assert.equal(game.augmentCharges.restore, 1);
  } finally { delete globalThis.window; }
});

test('discovery records once, preserves three recent runs and survives blocked storage', () => {
  globalThis.window = {get localStorage() { throw Error('blocked'); }};
  try {
    const archive = new AugmentArchive();
    const run = {runId:'a', picks:['margin'], success:false, lineageKey:null};
    assert.deepEqual(archive.record(run), ['margin']);
    assert.deepEqual(archive.record(run), []);
    for (const id of ['b','c','d']) archive.record({...run, runId:id, success:true, lineageKey:'one'});
    assert.deepEqual(archive.data.recentRuns.map(r => r.runId), ['d','c','b']);
    assert.deepEqual(archive.data.seenLineageKeys, ['one']);
    assert.deepEqual([archive.data.completedRuns, archive.data.failedRuns], [3,1]);
  } finally { delete globalThis.window; }
});
