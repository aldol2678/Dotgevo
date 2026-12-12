import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/v2/render.js';

function fixture(name = 'paint', ink = 72, reducedMotion = false) {
  const arcs = [], strokes = [];
  const ctx = {
    save() {}, restore() {}, fill() {}, ellipse() {}, lineTo() {}, closePath() {},
    beginPath() { this.shape = 'path'; },
    arc(...coords) { this.shape = coords; arcs.push(coords); },
    stroke() { strokes.push({ shape: this.shape, color: this.strokeStyle, alpha: this.globalAlpha }); },
  };
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    g: {
      mode: 'play', windowName: name, T: { INK_MAX: 100, DASH_CD: 1 },
      player: { x: 20, y: 30, r: 9, ink, shield: 12, invuln: 0, dashT: 0, dashCd: 0.5, dirX: 1, dirY: 0 },
    },
    cam: { project: (x, y, z) => ({ x: x + 7, y: y - z, s: 0.9 }) },
    clock: 1, reducedMotion,
    tools: { consume() {} }, foldFx: { consume() {} },
    particles: { ring() {}, floatText() {}, burst() {} },
    paperEffects: { add() {} },
  });
  return { renderer, ctx, arcs, strokes, p: renderer.g.player };
}

test('one ring tracks remaining ink clockwise from twelve in every window', () => {
  for (const windowName of ['txt', 'paint', 'viewport']) {
    const { renderer, ctx, strokes } = fixture(windowName);
    renderer._player(ctx);
    assert.equal(strokes.length, 1, 'no additional shield or dash stroke');
    const { shape } = strokes[0];
    assert.deepEqual(shape.slice(0, 2), [27, windowName === 'viewport' ? 20 : 30]);
    assert.equal(shape[3], -Math.PI / 2);
    assert.ok(Math.abs((shape[4] - shape[3]) / (2 * Math.PI) - 0.72) < 1e-10);
  }
});

test('low ink switches tint and a missed or blocked hit does not pulse', () => {
  const draw = (f) => { f.strokes.length = 0; f.renderer._player(f.ctx); return f.strokes[0]; };
  const f = fixture('viewport', 25);
  const normal = draw(f);
  f.p.ink = 24;
  const low = draw(f);
  assert.notEqual(low.color, normal.color);
  f.renderer.consume([{ type: 'hit', blocked: 12, lost: 0, x: 0, y: 0 }]);
  assert.equal(draw(f).alpha, low.alpha);
  f.renderer.consume([{ type: 'hit', blocked: 0, lost: 1, x: 0, y: 0 }]);
  assert.ok(draw(f).alpha > low.alpha);
  f.renderer.clock += 0.3;
  assert.equal(draw(f).alpha, low.alpha);
});

test('the health ring stays visible while the dot blinks, without motion in reduced mode', () => {
  const f = fixture('paint', 3);
  f.p.invuln = 1;
  f.renderer._player(f.ctx);
  assert.equal(f.arcs.length, 1, 'only the ring is visible on this blink frame');
  const r = fixture('paint', 3, true);
  r.renderer._player(r.ctx);
  const alpha = r.strokes.at(-1).alpha;
  r.renderer.consume([{ type: 'hit', lost: 1, x: 0, y: 0 }]);
  r.renderer._player(r.ctx);
  assert.equal(r.strokes.at(-1).alpha, alpha);
});
