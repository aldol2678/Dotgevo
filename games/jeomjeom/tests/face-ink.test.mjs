import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeFaceInk, faceInkFrame } from '../src/face-ink.js';

const points = [{x:0,y:0},{x:260,y:0},{x:150,y:150},{x:4,y:8}];
const first = makeFaceInk(points, points, true);
const later = makeFaceInk(points, points, false);

test('first bloom comes from the two closure endpoints; later faces get a shorter cue', () => {
  assert.deepEqual([first.x,first.y],[2,4]);
  assert.equal(first.duration,0.52);
  assert.equal(later.duration,0.23);
  const begin = faceInkFrame(first,0,false,false);
  const next = faceInkFrame(first,0.31,false,false);
  assert.ok(next.radius>begin.radius && next.base>begin.base && next.accent<begin.accent);
  assert.equal(faceInkFrame(first,0.52,false,false),null);
  assert.equal(faceInkFrame(later,0.23,false,false),null);
});

test('uncolored and reduced-motion faces do not get a radial wash', () => {
  for (const [noColor, reduced] of [[true,false],[false,true],[true,true]]) {
    const frame = faceInkFrame(first,0.1,noColor,reduced);
    assert.equal(frame.radius,0);
    assert.equal(frame.base,1);
    assert.ok(frame.edge>0);
  }
});
