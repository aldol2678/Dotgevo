import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { sin, cos, atan, atan2, hypot, fingerprint } from '../src/v2/dmath.js';
import { runDigest } from './v2-run-digest.mjs';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const near = (a, b, what) => assert.ok(Math.abs(a - b) <= 4e-16 * Math.max(1, Math.abs(b)), `${what}: ${a} vs ${b}`);

test('sin, cos, atan, atan2 and hypot stay within a few last-place units of the built-ins', () => {
  let s = 20261210;
  const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < 200000; i++) {
    const small = (rnd() - 0.5) * 20, x = (rnd() - 0.5) * 4000, y = (rnd() - 0.5) * 4000, big = (rnd() - 0.5) * 2e6;
    for (const v of [small, x, big]) {
      near(sin(v), Math.sin(v), `sin(${v})`);
      near(cos(v), Math.cos(v), `cos(${v})`);
      near(atan(v), Math.atan(v), `atan(${v})`);
    }
    near(atan2(y, x), Math.atan2(y, x), `atan2(${y}, ${x})`);
    near(hypot(x, y), Math.hypot(x, y), `hypot(${x}, ${y})`);
  }
});

test('the edges answer as the built-ins do: zeros, axes, infinities and not-a-number', () => {
  for (const [y, x] of [[0, 1], [0, -1], [-0, 1], [-0, -1], [1, 0], [-1, 0], [0, 0], [-0, -0], [0, -0], [-0, 0],
    [Infinity, 1], [-Infinity, 1], [1, Infinity], [1, -Infinity], [Infinity, Infinity], [-Infinity, -Infinity],
    [Infinity, -Infinity], [1e-300, 1e300], [1e300, 1e-300], [1e300, -1e-300], [-1e-300, -1e300], [NaN, 1], [1, NaN]]) {
    const got = atan2(y, x), want = Math.atan2(y, x);
    assert.ok(Object.is(got, want) || Math.abs(got - want) <= 4e-16, `atan2(${y}, ${x}): ${got} vs ${want}`);
  }
  for (const v of [NaN, Infinity, -Infinity]) { assert.ok(Number.isNaN(sin(v))); assert.ok(Number.isNaN(cos(v))); }
  assert.ok(Object.is(sin(0), 0) && Object.is(sin(-0), -0) && cos(0) === 1);
  assert.ok(Number.isNaN(atan(NaN)));
  near(atan(Infinity), Math.PI / 2, 'atan(inf)');
  near(atan(-Infinity), -Math.PI / 2, 'atan(-inf)');
  assert.equal(hypot(3, 4), 5);
  assert.equal(hypot(0, 0), 0);
});

// This value is the same in every engine. If it changes, saved balance runs no longer replay: say so in the PR.
test('the fingerprint of the whole sweep is the recorded one', () => {
  assert.equal(fingerprint(), '0ed87f79-85289');
});

test('the simulation never calls a Math function whose last digit depends on the engine', () => {
  const loose = /Math\.(sin|cos|tan|asin|acos|atan|atan2|sinh|cosh|tanh|asinh|acosh|atanh|hypot|pow|exp|expm1|log|log2|log10|log1p|cbrt|random)\b|\*\*/;
  for (const file of ['../src/v2/core.js', '../src/v2/windows.js', '../src/v2/lasso.js', '../src/v2/bot.js', '../src/v2/summary.js', '../src/v2/foldcut.js', '../src/v2/dmath.js']) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const hit = code.split('\n').find(line => loose.test(line));
    assert.equal(hit, undefined, `${file}: ${hit}`);
  }
});

test('the same seed gives the same run hash twice, and another seed a different one', () => {
  const a = runDigest(T, { seed: 3, startWindow: 2 }), b = runDigest(T, { seed: 3, startWindow: 2 });
  assert.deepEqual(a, b);
  assert.notEqual(runDigest(T, { seed: 4, startWindow: 2 }).hash, a.hash);
});
