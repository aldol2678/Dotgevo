import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { spriteKey } from '../src/v2/sprites.js';
import { KINDS } from '../src/v2/windows.js';

test('sprite key: colour variant first, then the kind, else the code-drawn sprite', () => {
  const set = new Set(['brush', 'brush_cobalt', 'findbox']);
  const has = k => set.has(k);
  assert.equal(spriteKey({ kind: 'brush', color: 'cobalt' }, has), 'brush_cobalt');
  assert.equal(spriteKey({ kind: 'brush', color: 'vermilion' }, has), 'brush');
  assert.equal(spriteKey({ kind: 'findbox' }, has), 'findbox');
  assert.equal(spriteKey({ kind: 'pixel', color: 'ink' }, has), null);
});

test('every listed sprite is a real kind (or a colour variant of one) and its file is in the repo', () => {
  const dir = new URL('../assets/v2/sprites/', import.meta.url);
  const { sprites } = JSON.parse(readFileSync(new URL('index.json', dir), 'utf8'));
  assert.ok(Array.isArray(sprites));
  for (const key of sprites) {
    const kind = Object.keys(KINDS).find(k => key === k || key.startsWith(`${k}_`));
    assert.ok(kind, `${key} matches no entity kind`);
    const png = readFileSync(new URL(`${key}.png`, dir));
    assert.equal(png.subarray(1, 4).toString(), 'PNG', `${key}.png`);
  }
});
