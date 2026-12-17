import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { og } from '../src/v2/og-sdk.js';
import { platformEvents } from '../src/v2/opengame-platform.js';

test('OpenGame ships nine matching achievements and the score board, but assisted runs report nothing', () => {
  const unlocks = [], submissions = [];
  const original = { achievements: og.achievements, leaderboard: og.leaderboard };
  og.achievements = { async unlock(id) { unlocks.push(id); } };
  og.leaderboard = key => ({ async submitRun(data) { submissions.push({ key, data }); } });
  const events = [
    { type: 'cut', n: 4, combo: 4 },
    { type: 'cut', n: 4, combo: 4 },
    { type: 'window', name: 'paint' },
    { type: 'window', name: 'viewport' },
    { type: 'bossDown' },
    { type: 'clear' },
  ];
  const game = { score: 4200, difficulty: 'hard', time: 98.31, stats: { hits: 0, loops: 11, maxCombo: 4 } };
  try {
    platformEvents(events, game, true);
    assert.deepEqual([unlocks, submissions], [[], []]);
    platformEvents(events, game, false);
    const manifest = JSON.parse(readFileSync(new URL('../opengame.json', import.meta.url), 'utf8'));
    assert.equal(new Set(unlocks).size, 9);
    assert.equal(unlocks.length, 9);
    assert.deepEqual([...unlocks].sort(), manifest.achievements.map(x => x.id).sort());
    assert.equal(submissions.length, 1);
    const { key, data } = submissions[0];
    const board = manifest.leaderboards.find(x => x.key === key);
    assert.equal(key, 'score');
    assert.equal(board.keep, 'best');
    assert.deepEqual(board.columns.map(x => x.key), Object.keys(data.stats));
    assert.ok(board.variants[0].values.some(x => x.key === data.tags.difficulty));
    assert.deepEqual(data, {
      value: 4200, stats: { cuts: 11, max_combo: 4, time: 98 },
      tags: { difficulty: 'hard' }, meta: { mode: 'hard', duration_ms: 98310, combo: 4 },
    });
  } finally {
    Object.assign(og, original);
  }
});
