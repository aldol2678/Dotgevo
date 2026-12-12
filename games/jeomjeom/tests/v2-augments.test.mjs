import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { POOLS, offerCards } from '../src/v2/augments.js';
import { COPY } from '../src/v2/copy.js';
import { cardAt } from '../src/v2/build-ui.js';
import { AUGMENT } from '../src/augments.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
function game(stage = 0, opts = {}) {
  const g = new CoreGame(T, { seed: 7, startWindow: stage, ...opts });
  g.start();
  g.entities = [];
  return g;
}
function withCard(id, hp = 100) {
  const stage = POOLS.findIndex((ids) => ids.includes(id));
  let seed = 1;
  while (!offerCards(seed, stage).includes(id) && seed < 100) seed++;
  const g = game(stage, { seed });
  g.player.ink = hp;
  g._offerCards();
  assert.ok(g.pick(g.offer.indexOf(id)));
  g.player.invuln = 0;
  return g;
}
function cut(g, n = 1) {
  for (let i = 0; i < n; i++) g.spawn('pixel', 490 + i * 10, 300);
  const loop = [
    { x: 400, y: 200 },
    { x: 600, y: 200 },
    { x: 600, y: 400 },
    { x: 400, y: 400 },
  ];
  g._resolveLoop({ loop, centroid: { x: 500, y: 300 }, closedBy: 'snap' });
}

test('shield absorbs first, overflow damages ink, invulnerability protects both', () => {
  const g = game(),
    p = g.player;
  assert.deepEqual([p.ink, p.shield, p.shieldCap], [100, 15, 40]);
  g._hurt(200, 200, 'pixel');
  assert.deepEqual([p.ink, p.shield], [95, 0]);
  g._hurt(200, 200, 'boss');
  assert.equal(p.ink, 95);
  for (const [kind, damage] of [
    ['paint', 15],
    ['glyph', 15],
    ['crumb', 15],
    ['caret', 20],
    ['brush', 20],
    ['cube', 20],
    ['rub', 25],
    ['boss', 25],
  ]) {
    p.invuln = 0;
    p.ink = 100;
    g._hurt(200, 200, kind);
    assert.equal(p.ink, 100 - damage, kind);
  }
  const god = game(0, { god: true });
  god._hurt(200, 200, 'boss');
  assert.equal(god.player.shield, 15);
  assert.equal(god.player.ink, 100);
});

test('one refill tick per successful loop, no reward for misses, transition and cap', () => {
  const g = game(1);
  g.player.ink = 81;
  cut(g, 4);
  cut(g, 0);
  cut(g);
  assert.equal(g.refill, 2);
  assert.equal(g.player.ink, 81);
  cut(g);
  assert.equal(g.player.ink, 87);
  g.player.shield = 37;
  g._beginRip({ x: 450, y: 340 });
  g.hitstop = 0;
  g.step(T.RIP_S);
  assert.deepEqual([g.mode, g.player.ink, g.player.shield], ['augment', 97, 40]);
  assert.ok(g.pick(1));
  g._recover(15, 0);
  assert.equal(g.player.ink, 100);
});

test('all v1 identities in v2, isolated deterministic draft, one valid pick, no clock or dash leak', () => {
  const ids = [...Object.keys(AUGMENT), 'stencil'].sort();
  assert.deepEqual(POOLS.flat().sort(), ids);
  assert.deepEqual(Object.keys(COPY.build.cards).sort(), ids);
  const g = game();
  cut(g);
  for (let i = 0; i < 110; i++) g.step(1 / 60);
  assert.equal(g.mode, 'augment');
  assert.deepEqual(g.offer, offerCards(7, 0));
  assert.equal(new Set(g.offer).size, 3);
  const snap = g.debugState();
  g.step(10, { dash: true, x: 1 });
  assert.deepEqual(g.debugState(), snap);
  assert.equal(g.pick(99), false);
  assert.equal(g.pick(1.5), false);
  assert.ok(g.pick(1));
  assert.equal(g.pick(1), false);
  g._offerCards();
  assert.equal(g.mode, 'play');
  g.step(1 / 60);
  assert.equal(g.player.dashT, 0);
  const a = game(),
    b = game();
  a._offerCards();
  a.pick(0);
  assert.equal(a.rand(), b.rand());
  assert.deepEqual(
    [cardAt(136, 220), cardAt(640, 350), cardAt(999, 381), cardAt(460, 245), cardAt(640, 560)],
    [0, 1, 2, -1, -1],
  );
});

test('TXT cards affect shield, movement, duration or snap and never mutate shared tuning', () => {
  assert.equal(withCard('margin').player.shield, 30);
  assert.equal(withCard('precision').trail.o.snap, 52);
  assert.equal(withCard('long_memory').trail.o.life, 5);
  const g = withCard('velocity');
  assert.equal(g.T.PLAYER_SPEED, 330);
  g._enterWindow(1);
  assert.equal(g.T.PLAYER_SPEED, 330);
  g.reset(44);
  assert.equal(g.T.PLAYER_SPEED, 300);
  assert.equal(g.picks.length, 0);
  assert.equal(T.TRAIL.snap, 40);
});

test('PAINT cards change blast threshold and radius, healing or timed freeze', () => {
  const echo = withCard('double_stroke');
  cut(echo, 3);
  assert.equal(echo.events.find((e) => e.type === 'blast').r, 150);
  const magnet = withCard('magnetism');
  cut(magnet, 4);
  assert.equal(magnet.events.find((e) => e.type === 'blast').r, 195);
  const heal = withCard('purification', 65);
  cut(heal);
  cut(heal);
  cut(heal);
  assert.equal(heal.player.ink, 77);
  const freeze = withCard('reverberation');
  cut(freeze);
  assert.equal(freeze.buffs.freeze, 0.65);
  freeze.buffs.freeze = 0;
  cut(freeze);
  assert.equal(freeze.buffs.freeze, 0);
  freeze.reverbCd = 0;
  cut(freeze);
  assert.equal(freeze.buffs.freeze, 0.65);
});

test('VIEWPORT cards stay run-local, Restore fires once and cannot revive', () => {
  const fortress = withCard('fortress');
  assert.deepEqual([fortress.player.shield, fortress.player.shieldCap], [40, 65]);
  const wings = withCard('paper_wings');
  wings.step(1 / 60, { dash: true });
  assert.equal(wings.player.dashCd, 0.5);
  const architect = withCard('architect');
  assert.equal(architect.WT.EXTRUDE_RESPAWN_S, 4);
  architect.reset();
  assert.equal(architect.WT.EXTRUDE_RESPAWN_S, 6);
  const restore = withCard('restore', 60);
  restore.player.shield = 0;
  restore._hurt(10, 10, 'cube');
  assert.deepEqual([restore.player.ink, restore.reserve], [70, 0]);
  restore.player.invuln = 0;
  restore._hurt(10, 10, 'cube');
  assert.equal(restore.player.ink, 50);
  assert.equal(withCard('restore', 40).player.ink, 70);
  const lethal = withCard('restore');
  lethal.player.shield = 0;
  lethal.player.ink = 20;
  lethal._hurt(10, 10, 'rub');
  lethal._recover(30);
  assert.equal(lethal.player.ink, 0);
  assert.equal(lethal.mode, 'result');
});
