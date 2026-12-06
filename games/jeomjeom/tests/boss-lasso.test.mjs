import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MagneticLasso } from '../src/boss-lasso.js';

function fixture() {
  let damage = 0;
  return {
    x: 640, y: 360, W: 1280, H: 720, maskCell: 4, maskW: 320,
    closedMask: new Uint8Array(320 * 180), b: { P2_WALLS: [], P2_CLOSE_MIN: 4000 },
    game: { damageEye() { damage++; }, audio: { playToast() {} } },
    get damage() { return damage; },
  };
}
function warn(boss, stage) {
  boss.step(2, stage);
  assert.equal(boss.phase, 'warn');
}
function dodge(boss, stage) {
  stage.x += 104;
  boss.step(2.5, stage);
}
const box = ({x,y}) => [
  {x:x-50,y:y-50},{x:x+50,y:y-50},{x:x+50,y:y+50},{x:x-50,y:y+50},
];

test('staying inside costs one hit only when the warning expires', () => {
  const stage = fixture(), boss = new MagneticLasso();
  warn(boss, stage);
  boss.step(2, stage);
  assert.equal(stage.damage, 0);
  boss.step(.5, stage);
  assert.equal(stage.damage, 1);
  assert.equal(boss.phase, 'breath');
  assert.equal(boss.handle, null);
  boss.step(.1, stage);
  assert.equal(stage.damage, 1);
});

test('dodging opens the handle; two qualified faces around separate handles clear the boss', () => {
  const stage = fixture(), boss = new MagneticLasso();
  warn(boss, stage);
  dodge(boss, stage);
  const first = boss.handle;
  assert.equal(boss.phase, 'counter');
  assert.equal(boss.onFace(box({ x: 1, y: 1 })), false);
  assert.equal(boss.onFace(box(first)), true);
  assert.equal(boss.onFace(box(first)), false);
  warn(boss, stage);
  dodge(boss, stage);
  assert.notDeepEqual(boss.handle, first);
  assert.equal(boss.onFace(box(boss.handle)), true);
  assert.equal(boss.phase, 'clear');
  assert.equal(boss.hits, 2);
  assert.equal(stage.damage, 0);
});

test('fully covered paper retires the optional encounter instead of blocking the run', () => {
  const stage = fixture(), boss = new MagneticLasso();
  stage.closedMask.fill(1);
  warn(boss, stage);
  dodge(boss, stage);
  assert.equal(boss.phase, 'spent');
});

test('a missed counter window resets without damage or a hit', () => {
  const stage = fixture(), boss = new MagneticLasso();
  warn(boss, stage);
  dodge(boss, stage);
  const loop = box(boss.handle);
  boss.step(8.6, stage);
  assert.equal(boss.phase, 'breath');
  assert.equal(boss.onFace(loop), false);
  assert.equal(stage.damage, 0);
});

test('legal edges and corners still require movement before the outline closes', () => {
  const points = [
    [44, 360], [1236, 360], [640, 46], [640, 672],
    [44, 46], [1236, 46], [44, 672], [1236, 672],
  ];
  for (const [x, y] of points) {
    const stage = fixture(), boss = new MagneticLasso();
    Object.assign(stage, { x, y });
    warn(boss, stage);
    assert.ok(boss.outline.every(p => p.x >= 0 && p.x <= stage.W && p.y >= 0 && p.y <= stage.H));
    boss.step(2.5, stage);
    assert.equal(stage.damage, 1, `stationary at ${x},${y}`);
    assert.equal(boss.dodges, 0);
    assert.equal(boss.handle, null);
  }
  const stage = fixture(), boss = new MagneticLasso();
  Object.assign(stage, { x: 44, y: 46 });
  warn(boss, stage);
  stage.x = 230;
  boss.step(2.5, stage);
  assert.equal(stage.damage, 0);
  assert.equal(boss.phase, 'counter');
});

test('an exit cancels both a pending snap and an open handle without dealing damage', () => {
  for (const counter of [false, true]) {
    const stage = fixture(), boss = new MagneticLasso();
    warn(boss, stage);
    if (counter) dodge(boss, stage);
    const loop = box(boss.handle ?? stage);
    boss.retire();
    boss.step(9, stage);
    assert.equal(boss.phase, 'retired');
    assert.equal(boss.outline, null);
    assert.equal(boss.handle, null);
    assert.equal(stage.damage, 0);
    assert.equal(boss.onFace(loop), false);
  }
});

test('retiring after victory preserves the two recorded counters', () => {
  const boss = new MagneticLasso(), stage = fixture();
  for (let i = 0; i < 2; i++) {
    warn(boss, stage);
    dodge(boss, stage);
    assert.equal(boss.onFace(box(boss.handle)), true);
  }
  boss.retire();
  assert.equal(boss.phase, 'clear');
  assert.equal(boss.hits, 2);
});
