import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { CutEffects, blockPosition } from '../src/v2/cut-effects.js';
import { PALETTE } from '../src/rng.js';

const tuning = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url))).v2;
function scene(startWindow = 0) {
  const g = new CoreGame(tuning, { seed: 21, startWindow });
  g.start();
  g.entities = [];
  g.events = [];
  return g;
}
function close(g) {
  const loop = [
    { x: 400, y: 200 },
    { x: 600, y: 200 },
    { x: 600, y: 400 },
    { x: 400, y: 400 },
  ];
  g._resolveLoop({ loop, centroid: { x: 500, y: 300 }, closedBy: 'snap' });
  return g.events.filter((e) => e.type === 'scrap' || e.type === 'blast');
}

test('TXT preserves original letters and whitespace offsets after the line is gone', () => {
  const g = scene(),
    fx = new CutEffects();
  const line = g.spawn('textline', 500, 300, { text: 'A B!' });
  const [event] = close(g);
  line.text = '';
  assert.ok(fx.add(event, 'txt', 0));
  assert.deepEqual(
    fx.items[0].parts.map((p) => [p.char, p.offset]),
    [
      ['A', -1.5],
      ['B', 0.5],
      ['!', 1.5],
    ],
  );
});

test('scroll and eye clears keep the glyph or paint colour without a second kill', () => {
  const g = scene();
  g.spawn('scrollthumb', 500, 300);
  g.spawn('glyph', 750, 250, { ch: '#' });
  assert.equal(close(g).find((e) => e.by === 'scroll').text, '#');
  const h = scene(1);
  h.spawn('layer_eye', 500, 300);
  h.spawn('paint', 760, 280, { color: 'ochre' });
  const scraps = close(h).filter((e) => e.kind === 'paint');
  assert.equal(scraps.length, 1);
  assert.equal(scraps[0].color, 'ochre');
  assert.equal(h.stats.captures, 1);
});

test('PAINT uses the captured pigment and the blast radius, without advancing gameplay randomness', () => {
  const g = scene(1),
    fx = new CutEffects();
  for (let i = 0; i < tuning.BUCKET_MIN; i++) g.spawn('pixel', 480 + i * 10, 300, { color: 'cobalt' });
  const events = close(g);
  g.rand = () => assert.fail('visuals used game RNG');
  for (const e of events) assert.ok(fx.add(e, g.windowName, 1));
  assert.ok(fx.items[0].parts.every((p) => p.color === PALETTE.cobalt));
  const blast = fx.items.at(-1);
  assert.equal(blast.type, 'blast');
  assert.ok(blast.parts.every((p) => p.length <= tuning.BUCKET_R));
  assert.ok(new Set(blast.parts.map((p) => p.color)).size >= 3);
});

test('a hopping cube splits into eight distinct pieces and settles on the board', () => {
  const g = scene(2),
    fx = new CutEffects();
  const cube = g.spawn('cube', 500, 300, { z: 17 });
  g._kill(cube, 'dash');
  fx.add(
    g.events.find((e) => e.type === 'scrap'),
    'viewport',
    0,
  );
  const cut = fx.items[0];
  const starts = cut.parts.map((p) => blockPosition(cut, p, 0));
  assert.equal(new Set(starts.map((q) => [q.x, q.y, q.z].join())).size, 8);
  assert.equal(Math.min(...starts.map((q) => q.z)), 17 + cut.parts[0].size / 2);
  for (const p of cut.parts) {
    for (let i = 0; i < 120; i++) assert.ok(blockPosition(cut, p, i / 100).z >= p.size / 2);
    assert.equal(blockPosition(cut, p, cut.life).z, p.size / 2);
  }
});

test('effect memory is bounded, reduced motion expires early and reset drops all marks', () => {
  const fx = new CutEffects(true);
  for (let i = 0; i < 90; i++) fx.add({ kind: 'pixel', x: 450, y: 320, id: i }, 'paint', 10);
  assert.equal(fx.items.length, 24);
  fx.draw(null, null, 10.4);
  assert.equal(fx.items.length, 0);
  assert.equal(fx.add({ kind: 'new3d' }, 'paint', 11), false);
  fx.add({ text: 'A', kind: 'textline' }, 'txt', 11);
  fx.clear();
  assert.equal(fx.items.length, 0);
});
