import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Stage0D } from '../src/stage0d.js';

test('a zero stain cap skips the spawn on an empty field and preserves other enemies', () => {
  const stage = new Stage0D({
    balance: { common: { WORLD_W: 1280, WORLD_H: 720 }, d0: { P0_STAIN_MAX: 0 } },
  });
  stage._spawnStain();
  assert.deepEqual(stage.enemies, []);

  const spitter = { type: 'spitter', x: 70, y: 220 };
  stage.enemies.push(spitter);
  stage._spawnStain();
  assert.deepEqual(stage.enemies, [spitter]);
});

test('both paths into 1D carry only the drops actually collected', () => {
  for (const end of ['_complete0D', 'completeByTimeCap']) {
    let transitions = 0;
    const game = {
      balance: { common: { WORLD_W: 1280, WORLD_H: 720 }, d0: {} },
      on0DComplete: () => transitions++,
      particles: { burst() {} },
      addDropToInventory() { assert.fail('uncollected ink was added'); },
    };
    const stage = new Stage0D(game);
    stage.drops = [{ x: 300, y: 200, color: 'cobalt' }];
    stage[end]();
    assert.equal(transitions, 1);
    assert.equal(stage.drops.length, 0);
  }
});

/** A dot at a given evolution stage on an empty field, with the engine reduced to what 0D calls. */
function makeDot(stageNo) {
  const balance = JSON.parse(fs.readFileSync(new URL('../balance.json', import.meta.url), 'utf8'));
  const noop = () => {};
  const game = {
    balance, rand: () => 0.5, timeMs: 0, invulnTimer: 0, traits: new Set(), dashMarks: [],
    particles: { burst: noop, ring: noop }, hud: { setFrame: noop, queueToast: noop },
    audio: { playDash: noop, playMagnet: noop },
    grantInvuln: noop, triggerEvolution: noop, collectInkDrop: noop, damageEye: noop, recordDotPath: noop,
  };
  const stage = new Stage0D(game);
  stage.enter(false);
  stage.drops.length = 0;
  stage.stage = stageNo;
  // Keep the field empty: no timed spawns, and no drops topping the field back up.
  stage.spitterSpawned = stage.stainSpawned = Infinity;
  stage.respawnTimers = Array(balance.d0.P0_DROP_FIELD_MIN).fill(Infinity);
  return { stage, balance };
}

test('0D: Space dashes and never charges the magnet; holding click or F charges the magnet and never dashes', () => {
  const DT = 1 / 60;
  const { stage, balance } = makeDot(3);
  // A held click used to dash on the press and charge the magnet as well.
  for (let t = 0; t < balance.d0.P0_MAGNET_CHARGE + 0.1; t += DT) {
    stage.update(DT, { mouseDown: true, mousePressed: t === 0 });
  }
  assert.deepEqual([stage.dashUses, stage.pullUses], [0, 1]);

  stage.update(DT, { spacePressed: true, spaceDown: true });
  assert.equal(stage.dashUses, 1);
  stage.magnetCd = 0;
  stage.magnetActive = 0;
  for (let t = 0; t < 1; t += DT) stage.update(DT, { spaceDown: true });
  assert.deepEqual([stage.dashUses, stage.pullUses, stage.magnetCharge], [1, 1, 0]);

  // F is the same ink action as the click.
  for (let t = 0; t < balance.d0.P0_MAGNET_CHARGE + 0.1; t += DT) stage.update(DT, { fDown: true });
  assert.equal(stage.pullUses, 2);
});

test('0D: the legend starts with movement only and adds one key per evolution', () => {
  const labels = (stage) => stage.getHudInfo().keys.map(k => `${k.keys.join('/')} ${k.label}${k.fresh ? '*' : ''}`);
  const first = makeDot(1).stage;
  assert.deepEqual(labels(first), ['WASD Move*']);
  first.update(1 / 60, { spacePressed: true, mouseDown: true });
  assert.deepEqual([first.dashUses, first.magnetCharge], [0, 0]);
  for (let i = 0; i < 30; i++) first.update(1 / 60, { right: true });
  assert.deepEqual(labels(first), ['WASD Move']);
  assert.deepEqual(labels(makeDot(2).stage), ['WASD Move*', 'Space Dash*']);
  const third = makeDot(3).stage;
  assert.deepEqual(labels(third), ['WASD Move*', 'Space Dash*', 'Click/F Hold: Magnet*']);
  assert.equal(third._freshTag().text, 'Hold to pull drops in');
  third.pullUses = 1;
  assert.equal(third._freshTag().text, 'Dash');
});
