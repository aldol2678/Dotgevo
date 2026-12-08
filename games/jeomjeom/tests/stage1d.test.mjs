import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Stage1D } from '../src/stage1d.js';

const balance = JSON.parse(fs.readFileSync(new URL('../balance.json', import.meta.url), 'utf8'));
const DT = 1 / 60;
const NO_INPUT = { mouseX: 0, mouseY: 0 };

/** The slice of the engine that the 1D stage talks to, recording what it is asked for. */
function makeGame() {
  const noop = () => {};
  const game = {
    balance,
    rand: () => 0.5,
    timeMs: 0,
    invulnTimer: 0,
    hitstopTimer: 0,
    selectedColor: 'ink',
    dropsByColor: { ink: 10 },
    totalDropsRemaining: 10,
    quills: 0,
    vertices: 0,
    completed: 0,
    notices: [],
    tracked: [],
    particles: { burst: noop, ring: noop, floatText: noop },
    audio: { playCut: noop, playShot: noop, playLunge: noop, playMagnet: noop, playRollBeat: noop },
    hud: {
      setFrame: noop,
      queueToast: noop,
      showNotice: (text, _now, _audio, tag = 'Note') => game.notices.push(`[${tag}]${text}`),
    },
    ensureValidSelectedColor: noop,
    triggerEvolution: noop,
    grantInvuln: noop,
    addEnemyScore: noop,
    recordLineStroke: noop,
    collectInkDrop: noop,
    addDropToInventory: noop,
    damageEye: noop,
    track: (name, detail) => game.tracked.push({ name, ...detail }),
    addQuills: (n) => { game.quills += n; },
    addVertex: () => { game.vertices += 1; },
    on1DComplete: () => { game.completed += 1; },
  };
  return game;
}

/** A stage with nothing on it but the player at (x, y). */
function makeStage(x = 640, y = 600) {
  const game = makeGame();
  const stage = new Stage1D(game);
  stage.enter(x, y);
  stage.enemies.length = 0;
  stage.x = x;
  stage.y = y;
  return { game, stage };
}

function run(stage, seconds, input = NO_INPUT) {
  for (let i = 0, n = Math.round(seconds / DT); i < n && !stage.done; i++) stage.update(DT, input);
}

/** Put a still gear on the line, off the eye, and let one frame cut it. */
function cutGear(stage) {
  stage._spawnGearAt(stage.x + 50, stage.y, 1);
  stage.enemies[stage.enemies.length - 1].speed = 0;
  stage.update(DT, NO_INPUT);
}

test('the 1D gauge: a cut adds 4, a returned drop adds 1, and it unlocks at 4 and 10', () => {
  const { stage } = makeStage();
  assert.equal(stage.stage, 1);
  cutGear(stage);
  assert.equal(stage.cutsCount, 1);
  assert.ok(Math.abs(stage.gauge - 4) < 0.01, `gauge ${stage.gauge}`);
  assert.equal(stage.stage, 2, 'one cut opens the elastic line');
  assert.equal(stage.circuit.state, 'off');

  run(stage, 1.5); // the two drops of the gear come back
  assert.equal(stage.dropsRecoveredIn1D, 2);
  cutGear(stage);
  assert.equal(stage.stage, 2, 'decay has eaten into the 10: not yet');
  run(stage, 1.5);
  assert.equal(stage.stage, 3, 'two cuts and their drops open the circuit');
  assert.equal(stage.circuit.state, 'idle');
  assert.deepEqual(stage.enemies.filter((e) => e.type === 'anchor').map((e) => e.side).sort(), ['minus', 'plus']);
});

test('the gauge decays but never below an unlock', () => {
  const { stage } = makeStage();
  stage._addGauge(5);
  run(stage, 10);
  assert.equal(stage.gauge, balance.d1.P1_EVOLVE_2);
  assert.equal(stage.stage, 2);
});

test('a shot kill adds nothing by itself', () => {
  const { stage } = makeStage();
  stage._spawnGearAt(200, 200, 1);
  stage._killEnemy(0, false);
  assert.equal(stage.gauge, 0);
  assert.equal(stage.cutsCount, 0);
});

test('a vertex is pinned on every second cut, two at most', () => {
  const { game, stage } = makeStage();
  const pinned = [];
  for (let i = 0; i < 6; i++) {
    cutGear(stage);
    stage.looseDrops.length = 0;
    pinned.push(game.vertices);
  }
  assert.deepEqual(pinned, [0, 1, 1, 2, 2, 2]);
});

test('plus then minus opens 2D with 5 line pieces and one transition vertex', () => {
  const { game, stage } = makeStage();
  stage._addGauge(10);
  stage.enemies.length = 0;
  const { plus, minus } = stage.circuit;
  stage.x = plus.x; stage.y = plus.y;
  stage.update(DT, NO_INPUT);
  assert.equal(stage.circuit.state, 'armed');
  assert.match(stage.getHudInfo().gaugeText, /^3\.[45]s$/);
  assert.equal(game.completed, 0);
  stage.x = minus.x; stage.y = minus.y;
  stage.update(DT, NO_INPUT);
  assert.equal(game.completed, 1);
  assert.equal(game.quills, balance.d1.P1_QUILL_PER_CIRCUIT);
  assert.equal(game.vertices, 1);
  assert.deepEqual(game.tracked.filter((e) => e.name === 'circuit').map((e) => [e.by, e.attempts]), [['direct', 1]]);
});

test('left alone, the circuit closes itself after 12s for 3 line pieces and says so', () => {
  const { game, stage } = makeStage();
  stage._addGauge(10);
  stage.enemies.length = 0;
  run(stage, 11.9);
  assert.equal(game.completed, 0);
  run(stage, 0.3);
  assert.equal(game.completed, 1);
  assert.equal(game.quills, balance.d1.P1_CIRCUIT_AUTO_REWARD);
  assert.deepEqual(game.notices.slice(-1), ['[Assist]Circuit closed automatically']);
  assert.equal(game.tracked.find((e) => e.name === 'circuit').by, 'auto');
});

test('the time cap opens 2D without circuit line pieces', () => {
  const { game, stage } = makeStage();
  stage.completeByTimeCap();
  assert.equal(game.completed, 1);
  assert.equal(game.quills, 0);
  assert.equal(game.vertices, 1);
  assert.equal(stage.circuit.closedBy, null);
});

test('Space does nothing before the elastic line and launches after it', () => {
  const { stage } = makeStage(300, 360);
  const hold = { ...NO_INPUT, spaceDown: true };
  run(stage, 0.5, hold);
  run(stage, 0.5);
  assert.equal(stage.launches, 0);
  assert.equal(stage.x, 300);

  stage._addGauge(4);
  run(stage, 0.5, hold);
  assert.equal(stage.pull, balance.d1.P1_PULL_MAX_S);
  run(stage, 0.5);
  assert.equal(stage.launches, 1);
  const full = balance.d1.P1_LAUNCH_SPEED * balance.d1.P1_LAUNCH_S;
  assert.ok(stage.x - 300 > full && stage.x - 300 < full + 60, `flew ${stage.x - 300}px`);
});

test('an anchor holds the line and the circuit window; a twist or 1.2s frees it as a cut', () => {
  const { stage } = makeStage();
  stage._addGauge(10);
  const anchor = stage.enemies.find((e) => e.side === 'plus');
  stage.x = anchor.x; stage.y = anchor.y + 15;
  run(stage, 0.3);
  assert.equal(stage.latch, null, 'an anchor that is still landing does not grab');
  run(stage, 0.4);
  assert.equal(stage.latch.anchor, anchor);

  const at = [stage.x, stage.y];
  run(stage, 0.5, { ...NO_INPUT, right: true });
  assert.deepEqual([stage.x, stage.y], at, 'held in place');
  const cuts = stage.cutsCount;
  run(stage, 0.8);
  assert.equal(stage.latch, null);
  assert.equal(stage.cutsCount, cuts + 1);
  assert.equal(stage.enemies.includes(anchor), false);
});

test('a fatal eye hit ends the stage before a direct, automatic or capped transition', () => {
  for (const route of ['direct', 'auto', 'cap']) {
    const { stage, game } = makeStage();
    stage._addGauge(10);
    stage.enemies.length = 0;
    if (route === 'direct') {
      Object.assign(stage, stage.circuit.plus);
      stage.update(DT, NO_INPUT);
      Object.assign(stage, stage.circuit.minus);
    } else if (route === 'auto') {
      stage.circuit.sinceOn = stage.b.P1_CIRCUIT_AUTO_S - DT;
    }
    game.damageEye = () => { game.mode = 'result'; };
    stage._spawnGearAt(stage.x, stage.y, 1);
    stage.update(DT, NO_INPUT);
    stage.completeByTimeCap();
    assert.equal(game.mode, 'result', route);
    assert.equal(stage.done, true, route);
    assert.deepEqual([game.completed, game.quills, game.vertices], [0, 0, 0], route);
    assert.equal(game.tracked.some(e => e.name === 'circuit'), false, route);
  }
});

test('the last flight step cuts and stops at the charged distance', () => {
  const { stage, game } = makeStage(300, 360);
  const flyRight = { ...NO_INPUT, right: true };
  stage.angle = Math.PI / 2;
  stage._addGauge(4);
  run(stage, 0.5, { ...NO_INPUT, spaceDown: true });
  const distance = stage.b.P1_LAUNCH_SPEED * stage.b.P1_LAUNCH_S;
  stage._spawnGearAt(stage.x + distance + 12, stage.y, 1);
  stage.enemies[0].speed = 0;
  game.damageEye = () => assert.fail('eye hit while flying');
  run(stage, stage.b.P1_LAUNCH_S - DT, flyRight);
  assert.equal(stage.cutsCount, 0);
  stage.update(DT, flyRight);
  assert.equal(stage.cutsCount, 1);
  assert.equal(stage.launchTimer, 0);
  assert.ok(Math.abs(stage.x - (300 + distance)) < 1e-8);

  // A last step shorter than a fixed tick moves only for its remaining time.
  const x = stage.x;
  stage.launchTimer = DT / 2;
  stage.update(DT, flyRight);
  assert.ok(Math.abs(stage.x - x - stage.b.P1_LAUNCH_SPEED * DT / 2) < 1e-8);
  assert.equal(stage.launchTimer, 0);
});

test('mouse aim preserves the anchored grip and one press of Space snaps the line free', () => {
  const { stage } = makeStage();
  stage._addGauge(10);
  const anchor = stage.enemies.find(e => e.side === 'plus');
  stage.x = anchor.x + 60;
  stage.y = anchor.y;
  stage.angle = 0;
  run(stage, 0.7);
  assert.equal(stage.latch.anchor, anchor);
  const before = stage.getEndpoints();
  stage.update(DT, { ...NO_INPUT, mouseDown: true, mouseX: before.x2, mouseY: before.y2 + 180 });
  assert.deepEqual(stage.getEndpoints(), before);
  assert.equal(stage.latch.anchor, anchor);
  assert.equal(stage.bullets[0].vx, 0);
  assert.ok(stage.bullets[0].vy > 0);
  assert.equal(stage.getHudInfo().hint, 'Caught! Press Space to snap free');
  // Holding still does nothing for the first frames; one press is enough, at any stage.
  stage.update(DT, NO_INPUT);
  assert.equal(stage.latch.anchor, anchor);
  stage.update(DT, { ...NO_INPUT, spacePressed: true });
  assert.equal(stage.latch, null);
  assert.equal(stage.cutsCount, 1);
});

test('the line aims itself: along the way it moves on the keyboard, at the pointer once the mouse is used', () => {
  const { stage } = makeStage(640, 360);
  stage.angle = 0;
  // Keyboard only: it turns towards the held direction at the aim rate and stops there.
  stage.update(DT, { ...NO_INPUT, down: true });
  const step = (balance.d1.P1_PIVOT_DPS * balance.d1.P1_AIM_TURN_MUL * Math.PI / 180) * DT;
  assert.ok(Math.abs(stage.angle - step) < 1e-9);
  run(stage, 0.5, { ...NO_INPUT, down: true });
  assert.ok(Math.abs(stage.angle - Math.PI / 2) < 1e-9);
  // Standing still keeps the angle.
  run(stage, 0.2);
  assert.ok(Math.abs(stage.angle - Math.PI / 2) < 1e-9);
  // The pointer takes over when it moves, and keeps the aim while the keys move the body.
  const pointer = { mouseX: -1e9, mouseY: stage.y };
  run(stage, 0.5, { ...NO_INPUT, ...pointer, mouseMoved: true });
  assert.ok(Math.cos(stage.angle) < -0.999999);
  assert.equal(stage.getDebug().aimBy, 'mouse');
  run(stage, 0.2, { ...NO_INPUT, ...pointer, up: true });
  assert.ok(Math.cos(stage.angle) < -0.999999);
  // Firing with F hands the aim back to the keys.
  stage.update(DT, { ...NO_INPUT, fPressed: true, fDown: true, right: true });
  assert.equal(stage.getDebug().aimBy, 'keys');
});

test('an empty colour hands over to the next loaded one; the muzzle warns only when every bottle is dry', () => {
  const { stage, game } = makeStage();
  game.selectedColor = 'vermilion';
  game.dropsByColor = { ink: 2, vermilion: 0, cobalt: 0, ochre: 1 };
  stage.update(DT, { ...NO_INPUT, fDown: true, fPressed: true });
  assert.equal(game.selectedColor, 'ochre');
  assert.equal(stage.bullets.length, 1);
  assert.equal(stage.bullets[0].color, 'ochre');
  assert.equal(game.dropsByColor.ochre, 0);
  game.dropsByColor.ink = 0;
  stage.shotCd = 0;
  stage.update(DT, { ...NO_INPUT, fDown: true });
  assert.equal(stage.bullets.length, 1);
  assert.ok(stage.muzzleWarnTimer > 0);
});

test('the 1D legend grows with the unlocks and never names a key that does nothing', () => {
  const { stage, game } = makeStage();
  const labels = () => stage.getHudInfo().keys.map(k => `${k.keys.join('/')} ${k.label}${k.fresh ? '*' : ''}`);
  assert.deepEqual(labels(), ['WASD Move', 'Click/F Shoot*']);
  stage.update(DT, { ...NO_INPUT, fDown: true, fPressed: true });
  assert.deepEqual(labels(), ['WASD Move', 'Click/F Shoot']);
  stage._addGauge(balance.d1.P1_EVOLVE_2);
  assert.deepEqual(labels(), ['WASD Move', 'Click/F Shoot', 'Space Hold: Launch*']);
  run(stage, 0.2, { ...NO_INPUT, spaceDown: true });
  stage.update(DT, NO_INPUT);
  assert.equal(stage.launches, 1);
  game.dropsByColor = { ink: 3, cobalt: 2 };
  assert.deepEqual(labels(), ['WASD Move', 'Click/F Shoot', 'Space Hold: Launch', 'Scroll/E Color']);
});

test('two cuts then any live transition grants exactly one extra vertex', () => {
  for (const [route, reward] of [['direct', 5], ['auto', 3], ['cap', 0]]) {
    const { stage, game } = makeStage();
    cutGear(stage);
    cutGear(stage);
    assert.equal(game.vertices, 1);
    const before = game.quills;
    stage._addGauge(10);
    stage.enemies.length = 0;
    stage.looseDrops.length = 0;
    stage.respawnQueue.length = 0;
    if (route === 'direct') {
      Object.assign(stage, stage.circuit.plus);
      stage.update(DT, NO_INPUT);
      Object.assign(stage, stage.circuit.minus);
      stage.update(DT, NO_INPUT);
    } else if (route === 'auto') {
      run(stage, stage.b.P1_CIRCUIT_AUTO_S);
    } else {
      stage.completeByTimeCap();
    }
    stage.completeByTimeCap();
    assert.deepEqual([game.completed, game.quills - before, game.vertices], [1, reward, 2], route);
  }
});

test('the inherited body sets length, contact radius and direct reward without changing assistance', () => {
  for (const [style, length, radius, window, quills] of [
    ['blade', 96, 8, 3.5, 5],
    ['whip', 200, 44, 4.5, 6],
  ]) {
    const game = makeGame();
    game.style0D = style;
    const stage = new Stage1D(game);
    stage.enter(400, 300);
    assert.equal(2 * stage.halfLen, length);
    assert.equal(stage.circuit.touchR, radius);
    assert.equal(stage.circuit.seqS, window);
    assert.equal(stage.circuit.autoS, 12);
    stage._closeCircuit(false);
    assert.equal(game.quills, quills);
  }
});

test('the whip tail bends in motion and only its two drawn segments count for a terminal', () => {
  const game = makeGame();
  game.style0D = 'whip';
  const stage = new Stage1D(game);
  stage.enter(400, 300);
  stage.enemies.length = 0;
  // The pointer holds the aim to the right while the keys carry the body down.
  run(stage, 0.5, { ...NO_INPUT, down: true, mouseMoved: true, mouseX: 1e9, mouseY: 300 });
  const [tail, tip] = stage.getSegments();
  assert.ok(tail.y1 < stage.y - 30);
  assert.ok(Math.abs(tip.y2 - stage.y) < 0.01);
  stage.circuit.plus = { x: tail.x1, y: tail.y1 };
  stage.circuit.touchR = 1;
  stage.circuit.activate();
  assert.equal(stage.circuit.update(DT, stage.getSegments()), 'armed');
});

test('only six recent dash positions become pads and a missing legacy keeps the base circuit', () => {
  const game = makeGame();
  game.style0D = 'blade';
  game.dashMarks = Array.from({ length: 8 }, (_, i) => ({ x: 200 + 70 * i, y: 300 }));
  game.legacyMarks = { smudges: [{ x: 950, y: 180 }] };
  const stage = new Stage1D(game);
  stage.enter(340, 300);
  assert.equal(stage.pads.length, 6);
  assert.equal(stage._terrainSpeed(DT), 1.6);
  stage.x = 950;
  stage.y = 180;
  assert.equal(stage._terrainSpeed(0.4), 0.85);
  stage.x = 340;
  stage.y = 300;
  assert.equal(stage._terrainSpeed(0.5), 1);
  assert.equal(stage._terrainSpeed(2.5), 1.6);
  game.balance = { ...balance, legacy: { ...balance.legacy, LEGACY_ENABLED: false } };
  const classic = new Stage1D(game);
  assert.equal(classic.getSegments().length, 1);
  assert.equal(classic.pads.length, 0);
  assert.equal(classic.b.P1_LENGTH, balance.d1.P1_LENGTH);
});

test('1D augments change walking and direct pickup while the echo cannot earn a second cut', () => {
  const first = makeStage(), fast = makeStage();
  fast.game.hasAugment = id => id === 'velocity';
  for (const { stage } of [first, fast]) run(stage, 0.25, { ...NO_INPUT, right: true });
  assert.ok(Math.abs((fast.stage.x - 640) / (first.stage.x - 640) - 1.12) < 1e-9);
  const { game, stage } = makeStage();
  game.hasAugment = id => id === 'magnetism' || id === 'double_stroke';
  stage.looseDrops.push({ x:stage.x + 45,y:stage.y,vx:0,vy:0,age:0,color:'ink' });
  stage._updateLooseDrops(0);
  assert.equal(stage.dropsRecoveredIn1D, 1);
  cutGear(stage);
  const echo = stage.echo;
  assert.ok(echo);
  stage._spawnGearAt(echo.x2, echo.y2, 1);
  stage._spawnGearAt(echo.x1, echo.y1, 1);
  stage.enemies.forEach(e => { e.hp = 1; });
  stage._updateEcho(DT);
  stage._updateEcho(DT);
  assert.equal(stage.enemies.length, 1);
  assert.equal(stage.cutsCount, 1);
  assert.equal(game.tracked.filter(e => e.id === 'double_stroke').length, 1);
});
