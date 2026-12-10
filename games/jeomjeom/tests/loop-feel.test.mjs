import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GameEngine } from '../src/engine.js';
import { Stage2D } from '../src/stage2d.js';
import {
  GUIDE_DELAY_S, GUIDE_DOT_GAP, GUIDE_DRAW_S, GUIDE_FADE_S, GUIDE_FRACTION, GUIDE_RADII, GUIDE_RADIUS, INK_SPREAD_S,
  PULSE_PERIOD_S, guideAt, guideDots, guideLoop, heartbeat, inkSpread, spreadReach,
} from '../src/loop-feel.js';

const balance = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8'));
const noop = () => {};
const W = 1280, H = 720;
const walls = balance.d2.P2_WALLS;

function distToSegment(px, py, w) {
  const dx = w.x2 - w.x1, dy = w.y2 - w.y1;
  const t = Math.max(0, Math.min(1, ((px - w.x1) * dx + (py - w.y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (w.x1 + t * dx), py - (w.y1 + t * dy));
}

function makeStage(start = { x: 650, y: 400 }) {
  globalThis.document = { createElement: () => ({}) };
  const beats = [];
  const game = {
    balance, style1D: 'ward', hasAugment: () => false, rand: () => 0.5,
    timeMs: 0, firstFaceCloseMs: null,
    dropsByColor: { ink: 0, ochre: 0, cobalt: 0, vermilion: 0 },
    get totalDropsRemaining() { return 0; },
    selectedColor: 'ink', ink: 3, quills: 4, multiplier: 1, score: 0, generation: 1, completeness: 0,
    facesTotal: 0, facesByColor: {}, collectedFaces: [], traits: new Set(),
    scoreBreakdown: { faces: 0, purified: 0 },
    ensureValidSelectedColor: noop, collectInkDrop: noop, stockBonusDrop: () => true, track: noop,
    recordFirstDirectFace: noop, damageEye: noop, spendQuills: () => true, addDropToInventory: noop, showTip: noop,
    addCombo: noop, addQuills: noop, addEnemyScore: noop, addVertex: noop, triggerEvolution: noop,
    particles: { burst: noop, floatText: noop, ring: noop },
    audio: { playCut: noop, playLunge: noop, playRollBeat: noop, playFaceClose: noop },
    hud: { setFrame: noop, queueToast: noop },
    beats, holdBeat(seconds) { beats.push(seconds); },
  };
  const stage = new Stage2D(game);
  stage.enter(start.x, start.y);
  stage.enemies.length = 0;
  stage.drops.length = 0;
  stage.legacyMarks = [];
  return { game, stage };
}

/** Roll the triangle along `points`, the way movement feeds the trail. */
function roll(stage, points) {
  for (const p of points) {
    const from = { x: stage.x, y: stage.y };
    const steps = Math.max(1, Math.ceil(Math.hypot(p.x - from.x, p.y - from.y) / 12));
    for (let i = 1; i <= steps; i++) {
      stage.x = from.x + ((p.x - from.x) * i) / steps;
      stage.y = from.y + ((p.y - from.y) * i) / steps;
      stage._updateTrailAndClose(1 / 60, stage.x, stage.y);
    }
  }
}

test('ink spreads out from the closing point and is dry when it has reached the far corner', () => {
  assert.deepEqual(inkSpread(0), { k: 0, reach: 0, wet: 1 });
  let last = -1;
  for (let age = 0; age <= INK_SPREAD_S; age += 0.02) {
    const { reach, wet } = inkSpread(age);
    assert.ok(reach >= last && reach <= 1 && wet >= 0 && wet <= 1);
    last = reach;
  }
  assert.deepEqual(inkSpread(INK_SPREAD_S), { k: 1, reach: 1, wet: 0 });
  assert.deepEqual(inkSpread(9), { k: 1, reach: 1, wet: 0 });
  assert.equal(spreadReach([{ x: 0, y: 0 }, { x: 30, y: 40 }, { x: 0, y: 40 }], 0, 0), 50);
  assert.ok(INK_SPREAD_S < 0.5, 'the wash must be over before it can read as a delay');
});

test('the start point beats twice and rests, once every period', () => {
  const samples = [];
  for (let t = 0; t < PULSE_PERIOD_S; t += PULSE_PERIOD_S / 200) samples.push(heartbeat(t));
  assert.ok(samples.every(v => v >= 0 && v <= 1));
  const strong = heartbeat(PULSE_PERIOD_S * 0.14);
  const soft = heartbeat(PULSE_PERIOD_S * 0.37);
  const rest = heartbeat(PULSE_PERIOD_S * 0.8);
  assert.ok(strong > 0.95 && soft > 0.45 && soft < strong && rest < 0.02, `${strong} ${soft} ${rest}`);
  assert.ok(Math.abs(heartbeat(0.3) - heartbeat(0.3 + PULSE_PERIOD_S * 3)) < 1e-9);
  assert.ok(Math.abs(heartbeat(-0.2) - heartbeat(PULSE_PERIOD_S - 0.2)) < 1e-9);
});

test('the guide loop starts where the plane opened and keeps off the walls, the edges and the HUD', () => {
  // Every entry point the plane can open at (the eye is clamped 120px inside the paper).
  let spots = 0, missing = 0;
  for (let x = 120; x <= W - 120; x += 40) {
    for (let y = 120; y <= H - 120; y += 40) {
      const guide = guideLoop({ x, y }, { W, H, walls });
      spots += 1;
      if (!guide) {
        // Only an entry point pressed against a wall goes without: the sentence over the triangle covers it.
        assert.ok(walls.some(wall => distToSegment(x, y, wall) <= 40), `no room for a guide at ${x},${y}`);
        missing += 1;
        continue;
      }
      assert.ok(Math.hypot(guide.points[0].x - x, guide.points[0].y - y) < 1e-6);
      assert.ok(Math.hypot(guide.points.at(-1).x - x, guide.points.at(-1).y - y) < 1e-6, 'the loop closes on its start');
      assert.ok(GUIDE_RADII.includes(guide.radius));
      assert.ok(Math.abs(Math.hypot(guide.cx - x, guide.cy - y) - guide.radius) < 1e-6);
      for (const p of guide.points) {
        assert.ok(p.x >= 34 - 1e-6 && p.x <= W - 34 + 1e-6 && p.y >= 52 - 1e-6 && p.y <= H - 64 + 1e-6, `guide off the paper at ${x},${y}`);
      }
      for (const wall of walls) {
        assert.ok(distToSegment(guide.cx, guide.cy, wall) - guide.radius >= 10, `guide on a wall at ${x},${y}`);
      }
    }
  }
  assert.ok(missing / spots < 0.02, `${missing} of ${spots} entry points have no guide`);
  // In the open the loop is the full size; only a tight corner shrinks it, and never below a face that counts.
  assert.equal(guideLoop({ x: 640, y: 400 }, { W, H, walls }).radius, GUIDE_RADIUS);
  assert.ok(guideLoop({ x: 320, y: 120 }, { W, H, walls }).radius < GUIDE_RADIUS);
  assert.ok(Math.PI * Math.min(...GUIDE_RADII) ** 2 > balance.d2.P2_CLOSE_MIN * 1.5, 'tracing the guide makes a face that counts');
  // Boxed in on every side: no guide at all, never one that runs through a wall.
  const box = [
    { x1: 560, y1: 320, x2: 720, y2: 320 }, { x1: 720, y1: 320, x2: 720, y2: 480 },
    { x1: 720, y1: 480, x2: 560, y2: 480 }, { x1: 560, y1: 480, x2: 560, y2: 320 },
  ];
  assert.equal(guideLoop({ x: 640, y: 400 }, { W, H, walls: box }), null);
});

test('the guide draws itself half way and stops; with reduced motion it is simply half drawn', () => {
  assert.equal(guideAt(0).drawn, 0);
  assert.equal(guideAt(GUIDE_DELAY_S).drawn, 0);
  const mid = guideAt(GUIDE_DELAY_S + GUIDE_DRAW_S / 2).drawn;
  assert.ok(mid > 0 && mid < GUIDE_FRACTION);
  assert.deepEqual(guideAt(GUIDE_DELAY_S + GUIDE_DRAW_S), { drawn: GUIDE_FRACTION, alpha: 1, settled: true });
  assert.equal(guideAt(60).drawn, GUIDE_FRACTION, 'it never completes the loop for the player');
  assert.equal(GUIDE_FRACTION, 0.5);
  assert.deepEqual(guideAt(0, { still: true }), { drawn: GUIDE_FRACTION, alpha: 1, settled: true });
  // Once it is no longer needed it fades; with reduced motion it goes at once.
  assert.equal(guideAt(5, { endedFor: 0 }).alpha, 1);
  assert.ok(guideAt(5, { endedFor: GUIDE_FADE_S / 2 }).alpha > 0.4);
  assert.equal(guideAt(5, { endedFor: GUIDE_FADE_S }).alpha, 0);
  assert.equal(guideAt(5, { still: true, endedFor: 0 }).alpha, 0);
});

test('guide dots are evenly spaced and end at an arrow tip that points along the loop', () => {
  const guide = guideLoop({ x: 640, y: 400 }, { W, H, walls });
  assert.deepEqual(guideDots(guide, 0).dots, []);
  const { dots, tip } = guideDots(guide, GUIDE_FRACTION);
  assert.equal(dots.length, Math.floor((guide.length * GUIDE_FRACTION) / GUIDE_DOT_GAP));
  for (const dot of dots) assert.ok(Math.abs(Math.hypot(dot.x - guide.cx, dot.y - guide.cy) - guide.radius) < 1);
  // Half way round, the tip is opposite the start and still moving along the circle.
  assert.ok(Math.hypot(tip.x - (2 * guide.cx - 640), tip.y - (2 * guide.cy - 400)) < 2);
  const radial = Math.atan2(tip.y - guide.cy, tip.x - guide.cx);
  assert.ok(Math.abs(Math.cos(tip.angle - radial)) < 0.1, 'the arrow is tangent to the loop');
});

test('the half-drawn loop replaces the sentence over the triangle, and leaves when it would mislead', () => {
  const { stage, game } = makeStage();
  assert.ok(stage.guideShowing);
  assert.equal(stage._freshTag(), null, 'the guide is the only first-loop cue on the paper');
  assert.equal(stage.getDebug().guide.showing, true);

  // A plane with no room for the guide keeps the old sentence.
  stage.guide = null;
  assert.equal(stage._freshTag().text, 'Roll a loop back onto your trail');

  // Closing the first face ends the guide.
  const second = makeStage();
  roll(second.stage, [{ x: 800, y: 400 }, { x: 800, y: 520 }, { x: 650, y: 520 }, { x: 650, y: 400 }]);
  assert.equal(second.game.facesTotal, 1);
  second.stage._updateLoopCues(0.2);
  assert.equal(second.stage.guideShowing, false);

  // So does a trail whose tail has aged off the guide's start: the loop no longer closes there.
  const third = makeStage();
  third.stage.trail = [{ x: 900, y: 300, age: 0 }, { x: 912, y: 300, age: 0 }];
  third.stage._updateLoopCues(0.2);
  assert.equal(third.stage.guideShowing, false);
  assert.equal(game.facesTotal, 0);
});

test('the start point pulses only while rolling back onto it would close a face that counts', () => {
  const { stage, game } = makeStage();
  assert.equal(stage._closableStart(), null, 'nothing to close before the triangle has rolled');

  // A straight line encloses nothing.
  roll(stage, [{ x: 850, y: 400 }]);
  assert.equal(stage._closableStart(), null);

  // Three sides of a 200×120 loop: rolling back to the start would close 24,000px².
  roll(stage, [{ x: 850, y: 520 }, { x: 650, y: 520 }]);
  assert.equal(game.facesTotal, 0);
  const tail = stage._closableStart();
  assert.equal(tail, stage.trail[0]);
  assert.deepEqual([tail.x, tail.y], [650, 400]);
  stage._updateLoopCues(0.2);
  assert.deepEqual(stage.getDebug().closable, { x: 650, y: 400 });

  // The face closes at that point, and the pulse goes with the old trail.
  roll(stage, [{ x: 650, y: 425 }]);
  assert.equal(game.facesTotal, 1);
  assert.equal(stage.getDebug().closable, null);

  // A loop over paper that is already filled would be refused, so its start does not pulse.
  roll(stage, [{ x: 850, y: 425 }, { x: 850, y: 515 }, { x: 665, y: 515 }]);
  assert.equal(stage._closableStart(), null);
});

test('closing a loop holds the page for a beat and the ink spreads from where it was shut', () => {
  const { stage, game } = makeStage();
  roll(stage, [{ x: 850, y: 400 }, { x: 850, y: 520 }, { x: 650, y: 520 }, { x: 650, y: 400 }]);
  assert.equal(game.facesTotal, 1);
  assert.deepEqual(game.beats, [balance.d2.P2_CLOSE_HITSTOP_MS / 1000]);
  assert.equal(balance.d2.P2_CLOSE_HITSTOP_MS, 100);
  const face = stage.closedPolys[0];
  // The loop snapped shut on the way back up to its start, and the wash starts there.
  assert.ok(face.ox === 650 && face.oy > 400 && face.oy <= 400 + balance.d2.P2_CLOSE_SNAP, `closed at ${face.ox},${face.oy}`);
  assert.ok(face.reach > 150 && face.reach < 260, `reach ${face.reach}`);

  // A ready-made QA polygon is not a move the player made: no beat, and it fills from its middle.
  const qa = makeStage();
  assert.equal(qa.stage._tryCommitFace([{ x: 200, y: 300 }, { x: 320, y: 300 }, { x: 320, y: 400 }, { x: 200, y: 400 }]), true);
  assert.deepEqual(qa.game.beats, []);
  assert.deepEqual([qa.stage.closedPolys[0].ox, qa.stage.closedPolys[0].oy], [260, 350]);
});

test('a beat the player earned keeps the keys pressed during it; a hit still swallows them', () => {
  const cleared = [];
  const engine = Object.create(GameEngine.prototype);
  Object.assign(engine, {
    mode: '2d', paused: false, choice: { active: false, update: noop }, timeMs: 0, flashTimer: 0, shakeTimer: 0,
    hitstopTimer: 0, hitstopKeepsInput: false, tip: { left: 0 }, crumple: null,
    audio: { update: noop }, hud: { updateToasts: noop }, eraserExe: { update: noop }, particles: { update: noop },
    _clearOneShotInputs() { cleared.push(this.hitstopTimer); },
  });
  engine.holdBeat(0.1);
  assert.equal(engine.hitstopTimer, 0.1);
  assert.equal(engine.hitstopKeepsInput, true);
  engine.holdBeat(0.05);
  assert.equal(engine.hitstopTimer, 0.1, 'a shorter beat never cuts a longer one');
  engine.holdBeat(0);
  assert.equal(engine.hitstopTimer, 0.1);

  // A hit that is already stopping the page keeps swallowing keys even if a loop closes during it.
  const hit = Object.create(GameEngine.prototype);
  Object.assign(hit, { hitstopTimer: 0.09, hitstopKeepsInput: false });
  hit.holdBeat(0.1);
  assert.equal(hit.hitstopKeepsInput, false);
  assert.equal(hit.hitstopTimer, 0.1);
});

test('a lost run can be retried in under a second; a cleared run keeps its lock', (t) => {
  const common = balance.common;
  assert.ok(common.RESTART_DELAY_FAIL_S > 0 && common.RESTART_DELAY_FAIL_S < 1);
  assert.equal(common.RESTART_DELAY_S, 2);
  const oldDocument = globalThis.document;
  globalThis.document = { getElementById: () => ({ replaceChildren: noop }) };
  const made = [];
  t.after(() => {
    for (const fake of made) clearTimeout(fake.restartButtonTimeout);
    globalThis.document = oldDocument;
  });
  const lockAfter = (won, overrides = {}) => {
    const fake = Object.create(GameEngine.prototype);
    made.push(fake);
    Object.assign(fake, {
      mode: '2d', firstImprint: null, timeMs: 60000, time2dEndMs: 60000, ink: 0, completeness: 40,
      collectedFaces: [], score: 0, scoreBreakdown: { bonuses: 0 }, choice: { reset: noop },
      augmentState: { picks: [] }, augmentsEnabled: false,
      audio: { setMusicLayer: noop, playNarration: noop },
      balance: { common: { ...common, ...overrides }, d2: { P2_FACE_CAP: 16 } },
      stageFactories: { showResult: noop },
    });
    const before = performance.now();
    fake.finishRun(won);
    return (fake.restartReadyAt - before) / 1000;
  };
  const lost = lockAfter(false);
  assert.ok(lost >= common.RESTART_DELAY_FAIL_S && lost < 1, `lost run locked for ${lost}s`);
  const cleared = lockAfter(true);
  assert.ok(cleared >= 2 && cleared < 2.2, `cleared run locked for ${cleared}s`);
  // An older balance file without the new value keeps the old lock.
  const legacy = lockAfter(false, { RESTART_DELAY_FAIL_S: undefined });
  assert.ok(legacy >= 2 && legacy < 2.2);
});

test('standing at the first point of a stroke does not use up the trail before the loop begins', () => {
  const { stage, game } = makeStage();
  // Ten seconds of reading the guide: longer than the trail lives.
  for (let i = 0; i < 600; i++) stage._updateTrailAndClose(1 / 60, stage.x, stage.y);
  assert.ok(balance.d2.P2_TRAIL_LIFE < 10);
  assert.equal(stage.trail.length, 1);
  assert.equal(stage.trail[0].age, 0);
  // The loop drawn afterwards still closes on the point where the guide starts.
  roll(stage, [{ x: 850, y: 400 }, { x: 850, y: 520 }, { x: 650, y: 520 }]);
  assert.deepEqual([stage.trail[0].x, stage.trail[0].y], [650, 400]);
  stage._updateLoopCues(0.2);
  assert.ok(stage.guideShowing);
  roll(stage, [{ x: 650, y: 400 }]);
  assert.equal(game.facesTotal, 1);
  // Once drawn, a stroke ages as before.
  roll(stage, [{ x: 700, y: 300 }, { x: 760, y: 300 }]);
  for (let i = 0; i < 60; i++) stage._updateTrailAndClose(1 / 60, stage.x, stage.y);
  assert.ok(stage.trail[0].age > 0.9);
});
