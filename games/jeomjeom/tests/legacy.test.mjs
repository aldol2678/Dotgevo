import assert from 'node:assert/strict';
import test from 'node:test';
import {
  makeFaceHistory, recordFace, readLegacy, readResultLegacy, validLegacy, terrainFaces, placePlatform
} from '../src/legacy.js';

function face(n, vertices = 4, purified = false) {
  return { id: 'f' + n, vertices, purified, areaPx2: 4000 + n, closedAtMs: n,
    pos: { x: 240, y: 440 }, outline: [[200, 400], [280, 400], [240, 480]], elementColor: 'cobalt' };
}

function run() {
  return { balance: {}, style0D: 'whip', style1D: 'ward', purifiedCount: 0, faceHistory: makeFaceHistory() };
}

test('shape ratios count every face; the four largest cleansed faces survive the part-inventory cutoff', () => {
  const game = run();
  for (let i = 1; i <= 7; i++) recordFace(game.faceHistory, face(i, 3, true));
  for (let i = 8; i < 25; i++) recordFace(game.faceHistory, face(i, 3));
  for (let i = 25; i < 38; i++) recordFace(game.faceHistory, face(i, 4));
  game.purifiedCount = 8;
  const legacy = readLegacy(game);
  const state = { collectedFaces: Array.from({ length: 12 }, (_, i) => face(26+i)), legacy };
  assert.deepEqual(terrainFaces(state).map(f => f.id), ['f7', 'f6', 'f5', 'f4']);
  assert.deepEqual(game.faceHistory.purifiedFaces.map(f => f.id), ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7']);
  assert.equal(legacy.dominantShape, 'triangle');
  assert.equal(legacy.purifiedCount, 8);
  legacy.purifiedFaces[0].outline[0][0] = 0;
  assert.equal(game.faceHistory.purifiedFaces[0].outline[0][0], 200);
});

test('24 compact lineage titles use the same text in the handoff and result', () => {
  const titles = new Set();
  for (const style0D of ['whip', 'blade']) for (const style1D of ['ward', 'spike']) {
    for (const purifiedCount of [0, 1]) for (const vertices of [3, 4, 5]) {
      const game = { ...run(), style0D, style1D, purifiedCount };
      recordFace(game.faceHistory, face(1, vertices, !!purifiedCount));
      const legacy = readLegacy(game);
      assert.ok(validLegacy(legacy));
      game.lastHandoffState = { legacy };
      assert.equal(readResultLegacy(game).lineageTitle, legacy.lineageTitle);
      titles.add(legacy.lineageTitle);
    }
  }
  assert.equal(titles.size, 24);
});

test('old, incomplete, or disabled legacy stays outside the terrain and archive path', () => {
  const game = run();
  game.balance.legacy = { LEGACY_ENABLED: false };
  assert.equal(readLegacy(game), null);
  for (const legacy of [undefined, {}, { style0D: 'whip' }]) {
    const state = { legacy, collectedFaces: [face(2, 4, true)] };
    assert.deepEqual(terrainFaces(state), []);
    assert.equal(readResultLegacy({ ...game, lastHandoffState: state }), null);
  }
  const valid = readLegacy(run());
  delete valid.purifiedFaces; // v2 before the independent terrain list
  assert.equal(terrainFaces({ legacy: valid, collectedFaces: [face(1, 3, true)] })[0].id, 'f1');
});

test('creases keep the source stamp/depth while their landing stays on flat paper', () => {
  const stage = { U: 0.01, H: 720, Xc: 2.13, cliffH: 1.35, halfW: 6.4, halfD: 3.6, xMax: 5.05 };
  const normal = placePlatform(face(1), stage);
  const wide = placePlatform(face(1), stage, 1.15);
  assert.equal(normal.top, 0.45);
  assert.equal(normal.x, wide.x);
  assert.equal(normal.z, wide.z);
  assert.ok(Math.abs((wide.z1-wide.z0) / (normal.z1-normal.z0) - 1.15) < 1e-10);
  const crease = placePlatform({ ...face(1), pos: { x: 910, y: 2 } }, stage, 1.15);
  assert.ok(crease.onRiser);
  assert.equal(crease.px, 910);
  assert.ok(crease.x1 <= stage.Xc + 1e-10 && crease.z0 >= -stage.halfD);
});
