import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { offerCards } from '../src/v2/augments.js';
import { armStencil, tickStencil, stencilView } from '../src/v2/stencil.js';

const B = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
const point = { x: 500, y: 350 };
const shape = () => [{ x: 450, y: 305 }, { x: 566, y: 320 }, { x: 538, y: 396 }, { x: 445, y: 383 }];
function ready(equip = true) {
  const g = new CoreGame(B, { seed: 13, startWindow: 1 });
  g.mode = 'play';
  g.entities = [];
  if (equip) g.picks.push({ stage: 1, id: 'stencil' });
  return g;
}
test('Stencil appears only in the PAINT offers, never changes offer count', () => {
  const choices = Array.from({ length: 100 }, (_, seed) => [0, 1, 2].map(stage => offerCards(seed, stage)));
  assert.ok(choices.some(ws => ws[1].includes('stencil')));
  assert.ok(choices.some(ws => !ws[1].includes('stencil')));
  for (const ws of choices) for (const [stage, cards] of ws.entries()) {
    assert.equal(cards.length, 3);
    assert.equal(new Set(cards).size, 3);
    if (stage !== 1) assert.ok(!cards.includes('stencil'));
  }
});
test('an empty loop arms once without score, capture, combo or progress', () => {
  const g = ready(), loop = shape();
  const before = [g.score, g.stats.captures, g.combo, g.rip];
  g._resolveLoop({ loop, area: 7000, centroid: point, closedBy: 'cross' });
  const s = g.stencil;
  assert.ok(s.first);
  assert.equal(g.events.at(-1).stencilArmed, true);
  assert.deepEqual(s.loop, shape());
  loop[0].x = 900;
  assert.deepEqual(s.loop, shape());
  assert.deepEqual([g.score, g.stats.captures, g.combo, g.rip], before);
  assert.equal(armStencil(g, shape(), point), false);
  assert.equal(stencilView(g).state, 'armed');
  g.time += B.STENCIL.LIFE + 0.01;
  assert.equal(stencilView(g).state, 'ready');
  assert.ok(armStencil(g, shape(), point));
  assert.equal(g.stencil.first, false);
});
test('one ordinary enemy is held; a projectile and a second enemy are untouched', () => {
  const g = ready();
  armStencil(g, shape(), point);
  const shot = g.spawn('paint', 510, 350), one = g.spawn('pixel', 504, 353), two = g.spawn('pixel', 506, 354);
  assert.equal(tickStencil(g), true);
  assert.equal(one.boundUntil, g.time + B.STENCIL.HOLD);
  assert.ok(!(shot.boundUntil > g.time) && !(two.boundUntil > g.time));
  assert.equal(tickStencil(g), false);
  assert.equal(g.score, 0);
  assert.equal(stencilView(g).state, 'caught');
});
test('without a tool, no stencil; in VIEWPORT the exact outline is decorative and a restart clears it', () => {
  const g = ready(false);
  assert.equal(armStencil(g, shape(), point), false);
  g.picks.push({ stage: 1, id: 'stencil' });
  const ink = { key: 'incumbent imprint' };
  g.paperImprint = ink;
  armStencil(g, shape(), point);
  g._enterWindow(2); g.mode = 'play';
  assert.equal(g.paperImprint, ink);
  assert.equal(stencilView(g).state, 'imported');
  assert.deepEqual(stencilView(g).stencil.loop, shape());
  assert.equal(tickStencil(g), false);
  assert.equal(armStencil(g, shape(), point), false);
  g.windowTime = B.STENCIL.IMPORT_S + 0.1;
  assert.equal(stencilView(g), null);
  g.reset();
  assert.equal(g.stencilPrint, null);
});
