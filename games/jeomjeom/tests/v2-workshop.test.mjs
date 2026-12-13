import test from 'node:test';
import assert from 'node:assert/strict';
import { Workshop, BRIDGE } from '../src/v2/workshop.js';

const frame = 1 / 60;
const walk = (room, x, y, count) => { for (let i = 0; i < count; i++) room.step(frame, x, y); };
const select = (room) => {
  walk(room, 0, -1, 24); walk(room, 1, 0, 58);
  walk(room, 0, 1, 63); walk(room, -1, 0, 58); walk(room, 0, -1, 42);
};
test('closed loops away from the gap are free and do not start tool calls', () => {
  const r = new Workshop(.72);
  walk(r, 0, -1, 24); walk(r, -1, 0, 23);
  walk(r, 0, 1, 36); walk(r, 1, 0, 24); walk(r, 0, -1, 34);
  assert.equal(r.phase, 'select');
  assert.equal(r.ink, .72);
  assert.equal(r.apply(), false);
});
test('keyboard lasso selects the gap, then only an applied bridge is walkable', () => {
  const r = new Workshop(.72);
  select(r);
  assert.equal(r.phase, 'preview');
  assert.ok(r.selection.length > 4);
  assert.equal(r.canWalk(BRIDGE.x + 60, BRIDGE.y + 25), false);
  assert.equal(r.apply(), false);
  walk(r, 0, 0, 34);
  assert.equal(r.tools.mesh, 'ready');
  assert.equal(r.tools.fal, 'running');
  assert.equal(r.apply(), true);
  assert.equal(r.apply(), false);
  walk(r, 0, 0, 34);
  assert.ok(r.canWalk(BRIDGE.x + 60, BRIDGE.y + 25));
  assert.equal(r.canWalk(577, 340), false, 'terrain outside the edit is unchanged');
  while (r.y < 250) r.step(frame, 0, 1);
  while (r.y > 285) r.step(frame, 0, -1);
  walk(r, 1, 0, 140);
  assert.equal(r.phase, 'done');
  assert.equal(r.ink, .72);
});
