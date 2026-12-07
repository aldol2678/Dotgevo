import test from 'node:test';
import assert from 'node:assert/strict';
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
