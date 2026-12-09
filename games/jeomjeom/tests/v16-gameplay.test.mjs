// GDD v1.6 group A: rubbed-out marks, face chains, ERASER.EXE reactions, challenge stamps, title codex.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Stage2D } from '../src/stage2d.js';
import { Eraser } from '../src/eraser.js';
import { BossFight } from '../src/boss.js';
import { CHALLENGE_STAMPS, ERASER_EXE, allEpithets, eraserLine, lineageEpithet } from '../src/copy.js';
import { earnedStamps } from '../src/stamps.js';
import { TITLES_KEY, readTitles, recordTitle } from '../src/progress.js';

const balance = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8'));
const dt = 1 / 60;
const noop = () => {};
globalThis.document = { createElement: () => ({}) };

function makeStage() {
  const game = {
    balance, style1D: 'ward',
    hasAugment: () => false, rand: () => 0.5,
    timeMs: 0, firstFaceCloseMs: null, hitCount: 0,
    dropsByColor: { ink: 0, ochre: 0, cobalt: 0, vermilion: 0 },
    get totalDropsRemaining() { return Object.values(this.dropsByColor).reduce((a, b) => a + b, 0); },
    selectedColor: 'ink', ink: 3, quills: 0, multiplier: 1, score: 0,
    facesTotal: 0, facesByColor: {}, collectedFaces: [], traits: new Set(),
    scoreBreakdown: { faces: 0, purified: 0 },
    tracked: [], said: [], closes: [],
    eraserExe: { said: [], say(key) { this.said.push(key); }, dock: noop },
    ensureValidSelectedColor: noop,
    collectInkDrop: noop, stockBonusDrop: () => true,
    track(type, event) { this.tracked.push({ type, ...event }); },
    recordFirstDirectFace: noop,
    damageEye(_x, _y, onHit) { onHit(); this.ink -= 1; return true; },
    spendQuills: () => true,
    addDropToInventory: noop, showTip: noop,
    addCombo: noop, addQuills(n) { this.quills += n; }, addEnemyScore: noop, addVertex: noop, triggerEvolution: noop,
    particles: { burst: noop, floatText: noop, ring: noop },
    audio: {
      playCut: noop, playLunge: noop, playRollBeat: noop, playDash: noop, playToast: noop, playFold: noop,
      playFaceClose(big, semitones) { game.closes.push(semitones); },
    },
    hud: { setFrame: noop, queueToast: noop },
    shakeTimer: 0, shakeMag: 0,
  };
  const stage = new Stage2D(game);
  stage.enter(650, 540);
  stage.enemies.length = 0;
  stage.drops.length = 0;
  stage.legacyMarks = [];
  return { game, stage };
}

function rectangle(x, y, width = 90, height = 90) {
  return [{ x, y }, { x: x + width, y }, { x: x + width, y: y + height }, { x, y: y + height }];
}

/** A horizontal line of trail-like points, 12 px apart. */
function strip(x0, y, length) {
  const pts = [];
  for (let x = x0; x <= x0 + length; x += 12) pts.push({ x, y, age: 0 });
  return pts;
}

test('2D entry on an unhit run: ERASER.EXE notices the clean page', () => {
  const { game } = makeStage();
  assert.deepEqual(game.eraserExe.said, ['clean']);
});

test('a rubbed-out line stays as a mark, and rolling over most of it restores it once', () => {
  const { game, stage } = makeStage();
  stage.rubOut(strip(200, 300, 240));
  assert.equal(game.linesErased, 1);
  assert.equal(stage.residues.length, 1);
  const before = { score: game.score, quills: game.quills, completeness: game.completeness };

  // Roll along it at the trail's speed: the first two thirds are not yet enough.
  stage.x = 200; stage.y = 300;
  while (stage.x < 200 + 240 * 0.6) { stage.x += 4; stage._updateResidues(dt); }
  assert.equal(stage.residues[0].restored, false);
  while (stage.x < 440) { stage.x += 4; stage._updateResidues(dt); }
  assert.equal(stage.residues[0].restored, true);
  assert.equal(game.residuesRestored, 1);
  assert.equal(game.score - before.score, balance.d2.P2_RESIDUE_SCORE);
  assert.equal(game.quills - before.quills, balance.d2.P2_RESIDUE_QUILLS);
  assert.equal(game.completeness - before.completeness, balance.d2.P2_RESIDUE_COMPLETE);
  assert.equal(game.eraserExe.said.at(-1), 'restored');

  // Rolling over it again pays nothing more, and the restored line stays on the page.
  for (let i = 0; i < 60; i++) { stage.x = 200 + i * 4; stage._updateResidues(dt); }
  assert.equal(game.residuesRestored, 1);
  stage._updateResidues(balance.d2.P2_RESIDUE_LIFE_S + 1);
  assert.equal(stage.residues.length, 1);
});

test('rubbed-out marks fade away when left alone; a speck cannot be restored', () => {
  const { game, stage } = makeStage();
  stage.rubOut(strip(200, 300, 36)); // shorter than P2_RESIDUE_MIN_LEN
  stage.x = 200; stage.y = 300;
  for (let i = 0; i < 20; i++) { stage.x = 200 + i * 2; stage._updateResidues(dt); }
  assert.equal(stage.residues[0].restored, false);
  stage._updateResidues(balance.d2.P2_RESIDUE_LIFE_S);
  assert.equal(stage.residues.length, 0);
  assert.equal(game.residuesRestored ?? 0, 0);
});

test('a sweep rubbed out frame by frame leaves one continuous mark; old marks give way', () => {
  const { stage } = makeStage();
  stage.rubOut(strip(200, 300, 120));
  stage._updateResidues(0.1);
  stage.rubOut(strip(332, 300, 120));
  assert.equal(stage.residues.length, 1);
  assert.ok(stage.residues[0].length > 230);
  for (let i = 0; i < balance.d2.P2_RESIDUE_MAX + 3; i++) {
    stage._updateResidues(1.1);
    stage.rubOut(strip(100, 100 + i * 40, 100));
  }
  assert.equal(stage.residues.length, balance.d2.P2_RESIDUE_MAX);
});

test("the eraser's sweep hands what it rubs out to the page", () => {
  const { game, stage } = makeStage();
  const rules = balance.boss.stages[0];
  const eraser = new Eraser(stage, rules);
  stage.trail = strip(300, 360, 300);
  eraser.body = { x: 430, y: 420 };
  eraser._sweep(stage, { x: 430, y: 300 });
  assert.equal(game.linesErased, 1);
  assert.equal(stage.residues.length, 1);
  // Everything up to the last point within the sweep's 34 px reach goes; the tail beyond it stays.
  assert.ok(stage.residues[0].pts.every(p => p.x < 430 + 34));
  assert.ok(stage.trail[0].x >= 430 + 34, 'the trail keeps its connected tail');
});

test('the boss that spares the last ink rubs the line into a mark instead', () => {
  const { game, stage } = makeStage();
  const fight = new BossFight(stage, 'completeness');
  stage.trail = strip(300, 360, 200);
  fight.onSpared(stage);
  assert.equal(stage.trail.length, 1);
  assert.equal(stage.residues.length, 1);
  assert.equal(game.linesErased, 1);
});

test('faces drawn in quick succession chain: each adds completeness and climbs the scale', () => {
  const { game, stage } = makeStage();
  const steps = balance.d2.P2_CHAIN_PITCH_STEPS;
  const gains = [];
  for (let i = 0; i < 5; i++) {
    const before = game.completeness;
    stage.elapsed += 2;
    assert.equal(stage._tryCommitFace(rectangle(120 + i * 160, 300, 90, 90), { closedBy: i % 2 ? 'snap' : 'cross' }), true);
    gains.push(game.completeness - before);
  }
  const base = Math.floor(balance.completeness.COMPLETE_PER_CLOSE_BASE + 8100 / balance.completeness.COMPLETE_AREA_DIV);
  const cap = balance.d2.P2_CHAIN_COMPLETE_MAX;
  assert.deepEqual(gains, [0, 1, 2, 3, 3].map(bonus => base + Math.min(cap, bonus)));
  assert.equal(stage.chain, 5);
  assert.equal(game.faceChainMax, 5);
  assert.deepEqual(game.closes, [0, steps[1], steps[2], steps[3], steps[4]]);
  assert.equal(game.eraserExe.said.filter(k => k === 'chain').length, 1, 'said once, at the third face');
});

test('a chain breaks on a pause, on a hit, and never counts QA or assisted faces', () => {
  const { game, stage } = makeStage();
  stage.elapsed = 1;
  stage._tryCommitFace(rectangle(120, 300), { closedBy: 'cross' });
  stage.elapsed += balance.d2.P2_CHAIN_WINDOW_S + 0.1;
  stage._tryCommitFace(rectangle(300, 300), { closedBy: 'cross' });
  assert.equal(stage.chain, 1);
  stage.elapsed += 1;
  stage._tryCommitFace(rectangle(480, 300), { closedBy: 'cross' });
  assert.equal(stage.chain, 2);
  stage._damageEye();
  assert.equal(stage.chain, 0);
  stage.elapsed += 1;
  stage._tryCommitFace(rectangle(660, 300), { closedBy: 'direct' });
  assert.equal(stage.chain, 0);
  assert.equal(game.faceChainMax, 2);
});

function bossStage() {
  const { game, stage } = makeStage();
  const eraser = new Eraser(stage, balance.boss.stages[0]);
  eraser.begin(stage);
  game.eraserExe.said.length = 0;
  return { game, stage, eraser };
}

test('ERASER.EXE: a held heart says it is stuck open; a charge that misses says so', () => {
  const { game, stage, eraser } = bossStage();
  eraser.misses = balance.boss.stages[0].WEAK_HOLD_AFTER_MISSES;
  eraser.update(balance.boss.stages[0].WEAK_TELEGRAPH_S + 0.01, stage);
  assert.equal(eraser.turn, 'open');
  assert.deepEqual(game.eraserExe.said, ['stuck']);

  const fresh = bossStage();
  fresh.eraser.update(balance.boss.stages[0].WEAK_TELEGRAPH_S + 0.01, fresh.stage);
  assert.deepEqual(fresh.game.eraserExe.said, ['heart']);

  // A charge aimed at a spot the eye has left.
  const r = balance.boss.stages[0];
  const charge = bossStage();
  charge.eraser.attacks = 1;
  charge.eraser._beginAttack(charge.stage);
  assert.equal(charge.eraser.pattern, 'charge');
  charge.stage.x = 120; charge.stage.y = 640;
  charge.eraser.to = { x: 1100, y: 120 };
  for (let t = 0; t < r.CHARGE_WARN_S + r.CHARGE_S + 0.05; t += dt) charge.eraser.update(dt, charge.stage);
  assert.deepEqual(charge.game.eraserExe.said, ['charge', 'dodged']);

  // One that lands says nothing more.
  const hit = bossStage();
  hit.eraser.attacks = 1;
  hit.eraser._beginAttack(hit.stage);
  hit.eraser.from = { x: hit.stage.x + 200, y: hit.stage.y };
  hit.eraser.body = { ...hit.eraser.from };
  hit.eraser.to = { x: hit.stage.x - 200, y: hit.stage.y };
  for (let t = 0; t < r.CHARGE_WARN_S + r.CHARGE_S + 0.05; t += dt) hit.eraser.update(dt, hit.stage);
  assert.deepEqual(hit.game.eraserExe.said, ['charge']);
});

test('ERASER.EXE: a loop closed during the warning is buffered; one closed far too early is eager', () => {
  const { game, stage } = makeStage();
  const fight = new BossFight(stage, 'completeness');
  fight.phase = 'fight';
  fight.actor.begin(stage);
  assert.equal(fight.actor.opening, true);
  assert.equal(fight.strike(stage), true);
  assert.equal(game.eraserExe.said.at(-1), 'buffered');
  fight.actor._setTurn('attack');
  fight.actor.pattern = 'crumbs';
  assert.equal(fight.strike(stage), false);
  assert.equal(game.eraserExe.said.at(-1), 'eager');
});

test('every v1.6 ERASER.EXE line fits the window and gives no order', () => {
  for (const key of ['clean', 'eager', 'buffered', 'stuck', 'dodged', 'restored', 'chain']) {
    const line = eraserLine(key);
    assert.ok(ERASER_EXE.lines[key], key);
    assert.ok(line.length > 0 && line.length <= 33, `${key}: "${line}"`);
    assert.doesNotMatch(line, /\b(do not|don't|stop|avoid|circle)\b/i, `${key} must not order the player`);
  }
});

test('challenge stamps: four conditions, cleared runs only', () => {
  const run = {
    faceChainMax: 3, linesErased: 0, bossEnteredBy: 'completeness',
    facesByColor: { none: 2, cobalt: 3, ink: 0 },
  };
  assert.deepEqual(earnedStamps(run), ['one_stroke', 'clean_sheet', 'monochrome', 'speed_fold']);
  assert.deepEqual(earnedStamps(run, { cleared: false }), []);
  assert.deepEqual(earnedStamps({ ...run, faceChainMax: 2, linesErased: 1, bossEnteredBy: 'time',
    facesByColor: { cobalt: 3, ochre: 1 } }), []);
  assert.deepEqual(earnedStamps({ ...run, bossEnteredBy: null }), ['one_stroke', 'monochrome'],
    'no eraser fought, no Clean Sheet');
  assert.deepEqual(earnedStamps({ ...run, facesByColor: { cobalt: 2 } }), ['one_stroke', 'clean_sheet', 'speed_fold']);
  assert.equal(CHALLENGE_STAMPS.length, 4);
  for (const stamp of CHALLENGE_STAMPS) assert.match(stamp.name, /^[A-Z ]{4,12}$/);
});

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return { getItem: k => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)), data };
}

test('the title codex holds 24 titles and remembers each one once', () => {
  const known = allEpithets();
  assert.equal(known.length, 24);
  assert.equal(new Set(known).size, 24);
  assert.ok(known.includes(lineageEpithet({ style0D: 'blade', style1D: 'spike', dominantShape: 'triangle' })));
  assert.ok(known.includes(lineageEpithet({ style0D: 'whip', style1D: 'ward', dominantShape: 'poly' }, { unerased: true })));

  const storage = memoryStorage();
  assert.deepEqual(readTitles(known, storage), []);
  assert.deepEqual(recordTitle('Woven Crane', known, storage), { titles: ['Woven Crane'], fresh: true });
  assert.deepEqual(recordTitle('Razor Glider', known, storage).titles, ['Razor Glider', 'Woven Crane']);
  assert.equal(recordTitle('Woven Crane', known, storage).fresh, false);
  assert.equal(recordTitle('Paper Tiger', known, storage).fresh, false);
  assert.deepEqual(JSON.parse(storage.data.get(TITLES_KEY)), ['Razor Glider', 'Woven Crane']);

  // Broken or blocked storage is ignored.
  assert.deepEqual(readTitles(known, memoryStorage({ [TITLES_KEY]: '{bad' })), []);
  const blocked = { getItem: () => { throw new Error('blocked'); }, setItem: () => { throw new Error('blocked'); } };
  assert.deepEqual(recordTitle('Woven Crane', known, blocked), { titles: ['Woven Crane'], fresh: true });
});
