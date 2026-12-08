import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Stage2D } from '../src/stage2d.js';

const balance = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8'));
const dt = 1 / 60;
const noop = () => {};
globalThis.document = { createElement: () => ({}) };

function makeStage(cards = [], style = 'ward', enabled = true) {
  const legacy = {
    L2_SPIKE_LUNGE_SPEED: 840, L2_SPIKE_LUNGE_PIERCE: 2, L2_SPIKE_LUNGE_CD: 1.1,
    L2_WARD_S: 4, L2_WARD_ABSORB: 5, L2_WARD_ABSORB_COBALT: 8, L2_WARD_HIT_COMPLETE: -7,
    ...balance.legacy, LEGACY_ENABLED: enabled,
  };
  const game = {
    balance: { ...balance, legacy }, style1D: style,
    hasAugment: (id) => cards.includes(id), rand: () => 0.5,
    timeMs: 0, firstFaceCloseMs: null,
    dropsByColor: { ink: 0, ochre: 0, cobalt: 0, vermilion: 0 },
    get totalDropsRemaining() { return Object.values(this.dropsByColor).reduce((a, b) => a + b, 0); },
    selectedColor: 'ink', ink: 3, quills: 4, multiplier: 1, score: 0,
    facesTotal: 0, facesByColor: {}, collectedFaces: [], traits: new Set(),
    scoreBreakdown: { faces: 0, purified: 0 },
    collected: [], bonus: [], tracked: [], direct: 0,
    ensureValidSelectedColor: noop,
    collectInkDrop(color, x, y) { this.collected.push([color, x, y]); this.dropsByColor[color]++; },
    stockBonusDrop(color) { this.bonus.push(color); this.dropsByColor[color]++; return true; },
    track(type, event) { this.tracked.push({ type, ...event }); },
    recordFirstDirectFace() { this.direct++; },
    damageEye(_x, _y, onHit) { onHit(); },
    spendQuills(amount) { this.quills -= amount; return true; },
    addDropToInventory: noop, tips: [], showTip(text) { this.tips.push(text); },
    addCombo: noop, addQuills: noop, addEnemyScore: noop, addVertex: noop, triggerEvolution: noop,
    particles: { burst: noop, floatText: noop, ring: noop },
    audio: { playCut: noop, playLunge: noop, playRollBeat: noop, playFaceClose: noop },
    hud: { setFrame: noop, queueToast: noop },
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

function approx(value, expected) {
  assert.ok(Math.abs(value - expected) < 1e-7, `${value} should be ${expected}`);
}

test('Echo Line modifies the style-specific lunge; Velocity boosts rolling without speeding the lunge or its cooldown', () => {
  for (const [style, base, cap, cooldown] of [['ward', 760, 1, 1.4], ['spike', 840, 2, 1.1]]) {
    for (const [cards, speed, lungeSpeed] of [
      [[], 320, base], [['velocity'], 345.6, base], [['double_stroke'], 320, Math.min(924, base * 1.1)],
    ]) {
      const { game, stage } = makeStage(cards, style);
      stage.update(dt, { right: true, spacePressed: true });
      approx(stage.vx, speed); // the lunge is not unlocked before the first face
      game.facesTotal = 1;
      stage.update(dt, { right: true, spacePressed: true });
      approx(stage.vx, lungeSpeed);
      assert.equal(stage.lungePierceLeft, cap);
      assert.equal(stage.lungeCd, cooldown);
      assert.deepEqual(game.tracked.filter(e => e.type === 'augment_effect').map(e => e.id), cards);
    }
  }
});

test('Spike blocks the ward; defensive legacy extends it and mitigates hits; legacy-off retains base values', () => {
  for (const [style, enabled, life, absorb, loss] of [
    ['spike', true, 0, 0, -10], ['ward', true, 4, 8, -7], ['spike', false, 3, 6, -10],
  ]) {
    const { game, stage } = makeStage([], style, enabled);
    game.selectedColor = 'cobalt';
    // No shot nearby: the ward stays down and nothing is spent.
    stage.update(dt, {});
    assert.equal(stage.ward, null);
    assert.equal(game.quills, 4);
    // A shot inside its reach raises it by itself, and it soaks that shot up on the same tick.
    stage.bullets.push({ x: stage.x + 40, y: stage.y, vx: 0, vy: 0, life: 1, r: 2 });
    stage.update(dt, {});
    assert.equal(stage.ward?.absorbLeft ?? 0, life ? absorb - 1 : 0);
    if (life) approx(stage.ward.life, life - dt);
    assert.equal(game.quills, life ? 3 : 4);
    assert.equal(stage.bullets.length, life ? 0 : 1);
    // It does not raise a second one while the first stands.
    stage.bullets.push({ x: stage.x + 30, y: stage.y, vx: 0, vy: 0, life: 1, r: 2 });
    stage.update(dt, {});
    assert.equal(game.quills, life ? 3 : 4);
    stage.bullets.length = 0;
    stage.ward = null;
    game.completeness = 40;
    stage.bullets.push({ x: stage.x, y: stage.y, vx: 0, vy: 0, life: 1, r: 2 });
    stage._updateBullets(dt);
    assert.equal(game.completeness, 40 + loss);
  }
});

test('2D moves unlock one at a time: roll, then the lunge, then the slash on click or F', () => {
  const { game, stage } = makeStage();
  const labels = () => stage.getHudInfo().keys.map(k => `${k.keys.join('/')} ${k.label}${k.fresh ? '*' : ''}${k.off ? ' (off)' : ''}`);
  stage.update(dt, { spacePressed: true, fPressed: true, mousePressed: true, mouseX: 0, mouseY: 0 });
  assert.deepEqual(labels(), ['WASD Roll']);
  assert.deepEqual([stage.lunges, stage.slashUses, game.quills], [0, 0, 4]);

  // The lunge arrives with the first face, or by itself after P2_LUNGE_UNLOCK_S.
  const late = makeStage().stage;
  late.elapsed = balance.d2.P2_LUNGE_UNLOCK_S;
  late.update(dt, {});
  assert.equal(late.lungeUnlocked, true);
  game.facesTotal = 1;
  stage.update(dt, {});
  assert.deepEqual(labels(), ['WASD Roll', 'Space Lunge*']);
  // A click is not a lunge any more, and it is not a slash yet.
  stage.update(dt, { mousePressed: true, mouseX: 0, mouseY: 0 });
  assert.deepEqual([stage.lunges, stage.slashUses, stage.lungeTimer], [0, 0, 0]);
  stage.update(dt, { spacePressed: true });
  assert.equal(stage.lunges, 1);

  // The slash arrives with the second face. A click slashes towards the pointer, F the way the triangle faces.
  game.facesTotal = balance.d2.P2_SLASH_UNLOCK_FACES;
  stage.update(dt, {});
  assert.deepEqual(labels(), ['WASD Roll', 'Space Lunge', 'Click/F Slash ╱2*']);
  stage.lungeTimer = 0;
  stage.update(dt, { mousePressed: true, mouseX: stage.x, mouseY: stage.y - 200 });
  assert.equal(stage.slashUses, 1);
  assert.equal(game.quills, 2);
  const up = stage.slashes[0];
  assert.ok(Math.abs(up.x2 - up.x1) < 1e-6 && up.y2 < up.y1);
  stage.slashCd = 0;
  stage.facingX = -1; stage.facingY = 0;
  stage.update(dt, { fPressed: true });
  assert.equal(game.quills, 0);
  assert.ok(stage.slashes[1].x2 < stage.slashes[1].x1);
  // Out of fragments: the legend greys the slash and one tip says what it costs.
  stage.slashCd = 0;
  stage.update(dt, { fPressed: true });
  stage.update(dt, { fPressed: true });
  assert.deepEqual(labels(), ['WASD Roll', 'Space Lunge', 'Click/F Slash ╱2 (off)']);
  assert.deepEqual(game.tips, ['Slash needs 2 line fragments ╱']);
  assert.equal(stage.slashUses, 2);
  // The far-close and its input are gone.
  assert.equal(stage._tryFarClose, undefined);
});

test('Long Memory keeps points between 7 and 8 seconds but still trims to the same 2400 px cap', () => {
  for (const cards of [[], ['long_memory']]) {
    const { stage } = makeStage(cards);
    const oldest = { x: 100, y: 200, age: 7.2 };
    stage.trail = [oldest, { x: 180, y: 200, age: 0.4 }, { x: 260, y: 200, age: 0 }, { x: 340, y: 200, age: 0 }];
    stage.trailLen = 240;
    stage.x = 340; stage.y = 200;
    stage._updateTrailAndClose(dt);
    assert.equal(stage.trail.includes(oldest), cards.length === 1);
    stage._updateTrailAndClose(0.85);
    assert.equal(stage.trail.includes(oldest), false);
    stage.trailLen = 2400;
    stage.x += 20;
    stage._updateTrailAndClose(dt);
    assert.ok(stage.trailLen <= 2400);
  }
});

test('Precision closes a real 46 px endpoint gap and leaves minimum area and overlap rejections in force', () => {
  for (const cards of [[], ['precision']]) {
    const { stage, game } = makeStage(cards);
    stage.trail = [[400,320],[470,320],[540,320],[540,400],[540,460],[460,460],[400,460],[400,410]]
      .map(([x,y]) => ({ x, y, age: 0 }));
    stage.x = 400; stage.y = 366;
    stage._updateTrailAndClose(dt);
    assert.equal(game.facesTotal, cards.length);
    assert.equal(game.direct, cards.length);
    if (cards.length) {
      assert.equal(game.collectedFaces[0].closedBy, 'snap');
      assert.equal(game.tracked.find(e => e.type === 'augment_effect').id, 'precision');
      assert.equal(stage._tryCommitFace(rectangle(440, 350, 64, 64), { closedBy: 'cross' }), 'rejected');
    }
    assert.equal(stage._tryCommitFace(rectangle(10, 10, 30, 30), { closedBy: 'cross' }), false);
  }
});

test('Magnetism collects at most two outside drops by outline distance after normal and ochre absorption', () => {
  const { stage, game } = makeStage(['magnetism']);
  game.generation = 3;
  game.dropsByColor.ochre = 4;
  game.selectedColor = 'ochre';
  const coords = [[300,250],[450,155],[748,250],[749,250],[710,230],[735,260]];
  stage.drops = coords.map(([x,y]) => ({ x, y, color: 'ink' }));
  const loop = rectangle(200, 200, 500, 100);
  assert.equal(stage._tryCommitFace(loop, { closedBy: 'quill' }), true);
  // Ochre's normal 120px outline reaches beyond Magnetism's 48px. Each drop is collected once.
  assert.deepEqual(game.collected.map(([,x,y]) => [x,y]).sort(), [...coords].sort());
  assert.equal(stage.drops.length, 0);
  assert.equal(game.tracked.some(e => e.type === 'augment_effect'), false);
  assert.equal(stage._tryCommitFace(loop, { closedBy: 'cross' }), 'rejected');
  assert.equal(game.collected.length, coords.length);

  const plain = makeStage(['magnetism']);
  plain.stage.drops = coords.map(([x,y]) => ({ x, y, color: 'ink' }));
  assert.equal(plain.stage._tryCommitFace(loop, { closedBy: 'quill' }), true);
  assert.deepEqual(plain.game.collected.map(([,x,y]) => [x,y]).sort(), [[300,250],[710,230],[735,260]].sort());
  assert.equal(plain.game.tracked.find(e => e.type === 'augment_effect').count, 2);
  const other = makeStage(['magnetism']);
  other.stage.drops.push({ x: 748, y: 250, color: 'ink' }, { x: 749, y: 250, color: 'ink' });
  other.stage._tryCommitFace(loop);
  assert.deepEqual(other.game.collected, [], 'test injection does not trigger the card');
});

test('Cleanse grants stock only once, matching the face color; on an empty sheet only a drawn face qualifies', () => {
  const { game, stage } = makeStage(['purification']);
  stage._tryCommitFace(rectangle(50,100));
  stage._tryCommitFace(rectangle(200,100), { closedBy: 'quill' });
  assert.deepEqual(game.bonus, []);
  stage._tryCommitFace(rectangle(350,100), { closedBy: 'snap' });
  stage._tryCommitFace(rectangle(500,100), { closedBy: 'cross' });
  assert.deepEqual(game.bonus, ['ink']);
  assert.deepEqual(game.collected, []);
  const marked = makeStage(['purification']);
  marked.stage.legacyMarks = [{ x: 700, y: 400, kind: 'pin' }];
  marked.stage._tryCommitFace(rectangle(100,100), { closedBy: 'cross' });
  assert.deepEqual(marked.game.bonus, []);
  const cleansed = { id: 'f2', elementColor: 'cobalt', closedBy: 'quill', purified: true };
  marked.stage._applyFaceAugments(rectangle(650,350), cleansed);
  marked.stage._applyFaceAugments(rectangle(650,350), cleansed);
  assert.deepEqual(marked.game.bonus, ['cobalt']);
  assert.deepEqual(marked.game.collected, []);
});

test('Reverberate stuns up to two ordinary enemies, preserves longer stuns, and observes the three-second cooldown', () => {
  const { stage, game } = makeStage(['reverberation']);
  const enemy = (type, x) => ({ type, x, y: 245, r: 10, stuck: false });
  const first = enemy('gray', 705), second = enemy('gray', 710), third = enemy('gray', 725);
  const boss = enemy('eraser', 702);
  second.stunLeft = 0.9;
  stage.enemies = [boss, third, second, first];
  stage._tryCommitFace(rectangle(200,200,500,100), { closedBy: 'cross' });
  assert.equal(first.stunLeft, 0.65);
  assert.equal(second.stunLeft, 0.9);
  assert.equal(third.stunLeft, undefined);
  assert.equal(boss.stunLeft, undefined);
  stage._updateEnemies(0.4);
  assert.equal(first.x, 705);
  assert.equal(second.x, 710);
  assert.notEqual(third.x, 725);
  approx(first.stunLeft, 0.25);
  stage._updateEnemies(0.25);
  stage._updateEnemies(dt);
  assert.notEqual(first.x, 705);
  const next = rectangle(500,310,200,100);
  first.x = 705; first.y = 310;
  second.x = 764; second.y = 360;
  third.x = 765; third.y = 355;
  stage.elapsed = 2.99;
  stage._applyFaceAugments(next, { id: 'f2', closedBy: 'cross' });
  assert.equal(first.stunLeft, 0);
  stage.elapsed = 3;
  stage._applyFaceAugments(next, { id: 'f3', closedBy: 'quill' });
  assert.equal(first.stunLeft, 0);
  stage._applyFaceAugments(next, { id: 'f4', closedBy: 'snap' });
  approx(first.stunLeft, 0.65);
  approx(second.stunLeft, 0.65);
  assert.equal(third.stunLeft, undefined);
  assert.deepEqual(game.tracked.filter(e => e.type === 'augment_effect').map(e => e.count), [2,2]);
});
