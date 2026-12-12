import assert from 'node:assert/strict';
import test from 'node:test';
import { POOLS } from '../src/v2/augments.js';
import { cardAt, toolSlots } from '../src/v2/build-ui.js';
import { COPY } from '../src/v2/copy.js';

const base = { windowIndex: 2, picks: [], refill: 0, reserve: 0, reverbCd: 0,
  T: { VITALS: { HEAL_EVERY: 3 }, AUGMENT: { FREEZE_CD: 3 } } };

test('tools have one named slot per window and never shift out of order', () => {
  assert.deepEqual(toolSlots({ ...base, picks: [{ stage: 2, id: 'architect' }] }).map(s => s.id), [null, null, 'architect']);
  assert.deepEqual(toolSlots(base).map(s => s.id), [null, null, null]);
  for (const [stage, pool] of POOLS.entries()) {
    for (const id of pool) {
      assert.ok(COPY.build.cards[id][0]);
      assert.equal(toolSlots({ ...base, picks: [{ stage, id }] })[stage].id, id);
    }
  }
});

test('slot indicators read real recovery, freeze, and reserve values', () => {
  const pick = (id, stage, extra) => toolSlots({ ...base, ...extra, picks: [{ id, stage }] })[stage];
  assert.deepEqual(pick('purification', 1, { refill: 2 }).meter, { kind: 'pips', value: 2, max: 3 });
  assert.deepEqual(pick('reverberation', 1, { reverbCd: 1.5 }).meter, { kind: 'bar', value: 0.5, max: 1 });
  assert.equal(pick('restore', 2, { reserve: 30 }).spent, false);
  assert.equal(pick('restore', 2, {}).spent, true);
  assert.equal(pick('long_memory', 0, {}).meter, null);
});

test('equip keeps the same three pointer targets and tool language', () => {
  assert.deepEqual([285, 639, 993].map(x => cardAt(x, 400)), [0, 1, 2]);
  assert.equal(cardAt(700, 570), -1);
  assert.equal(COPY.build.title, 'Equip a Tool');
  assert.equal(COPY.build.installed, 'Installed Tools');
});
