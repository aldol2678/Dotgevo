import test from 'node:test';
import assert from 'node:assert/strict';
import { Circuit, touchesTerminal } from '../src/circuit.js';

const CFG = {
  plus: { x: 400, y: 300 },
  minus: { x: 880, y: 420 },
  touchR: 28,
  seqS: 3.5,
  guideS: 8,
  guideShowS: 3,
  autoS: 12,
};
const DT = 1 / 60;

/** A horizontal 140px body centred on (x, y). */
const body = (x, y, half = 70) => [{ x1: x - half, y1: y, x2: x + half, y2: y }];
const FAR = body(640, 80);
const ON_PLUS = body(400, 300);
const ON_MINUS = body(880, 420);

function run(circuit, seconds, segments, held = false) {
  const events = [];
  for (let i = 0, n = Math.round(seconds / DT); i < n; i++) {
    const ev = circuit.update(DT, segments, held);
    if (ev) events.push(ev);
  }
  return events;
}

function live() {
  const c = new Circuit(CFG);
  c.activate();
  return c;
}

test('any part of the body touches a terminal: tip, middle, and a second segment', () => {
  const t = CFG.plus;
  assert.equal(touchesTerminal(t, body(400 - 70 - 20, 300), 28), true, 'tip, 20px short');
  assert.equal(touchesTerminal(t, body(400 - 70 - 30, 300), 28), false, 'tip, 30px short');
  assert.equal(touchesTerminal(t, body(400, 320), 28), true, 'middle, 20px below');
  assert.equal(touchesTerminal(t, body(400, 330), 28), false, 'middle, 30px below');
  const bent = [{ x1: 100, y1: 100, x2: 200, y2: 100 }, { x1: 200, y1: 100, x2: 400, y2: 290 }];
  assert.equal(touchesTerminal(t, bent, 28), true, 'second segment of a bent body');
});

test('nothing happens before the terminals are on stage', () => {
  const c = new Circuit(CFG);
  assert.deepEqual(run(c, 20, ON_PLUS), []);
  assert.equal(c.state, 'off');
  assert.equal(c.guideOn, false);
});

test('plus then minus inside the window closes the circuit', () => {
  const c = live();
  assert.deepEqual(run(c, 0.1, ON_PLUS), ['armed']);
  assert.deepEqual(run(c, 2.2, FAR), []);
  assert.deepEqual(run(c, 0.1, ON_MINUS), ['closed']);
  assert.equal(c.closedBy, 'direct');
  assert.equal(c.attempts, 1);
  assert.deepEqual(run(c, 5, ON_PLUS), [], 'a closed circuit stays closed');
});

test('minus first does nothing', () => {
  const c = live();
  assert.deepEqual(run(c, 1, ON_MINUS), []);
  assert.equal(c.state, 'idle');
});

test('the window runs out without penalty and can be retried', () => {
  const c = live();
  run(c, 0.1, ON_PLUS);
  assert.deepEqual(run(c, 3.6, FAR), ['expired']);
  assert.equal(c.state, 'idle');
  assert.deepEqual(run(c, 0.5, ON_MINUS), [], 'too late');
  assert.deepEqual(run(c, 0.1, ON_PLUS), ['armed']);
  assert.deepEqual(run(c, 0.1, ON_MINUS), ['closed']);
  assert.equal(c.attempts, 2);
});

test('staying on plus starts one window and still gets the assist at 12s', () => {
  const c = live();
  assert.deepEqual(run(c, 3.0, ON_PLUS), ['armed']);
  assert.ok(Math.abs(c.timeLeft - (0.5 + DT)) < 1e-9);
  assert.deepEqual(run(c, 9.0, ON_PLUS), ['expired', 'auto']);
  assert.equal(c.attempts, 1);
  assert.equal(c.closedBy, 'auto');
});

test('the window does not run down while an anchor holds the line', () => {
  const c = live();
  run(c, 0.1, ON_PLUS);
  run(c, 1.0, FAR);
  const before = c.timeLeft;
  assert.deepEqual(run(c, 6.0, FAR, true), []);
  assert.equal(c.timeLeft, before);
  assert.deepEqual(run(c, 2.4, FAR), []);
  assert.deepEqual(run(c, 0.2, FAR), ['expired']);
});

test('holdPause off: a held line still runs out of time', () => {
  const c = new Circuit({ ...CFG, holdPause: false });
  c.activate();
  run(c, 0.1, ON_PLUS);
  assert.deepEqual(run(c, 3.6, FAR, true), ['expired']);
});

test('the guide shows from 8s to 11s and the circuit closes itself at 12s', () => {
  const c = live();
  run(c, 7.9, FAR);
  assert.equal(c.guideOn, false);
  run(c, 0.2, FAR);
  assert.equal(c.guideOn, true);
  run(c, 2.7, FAR);
  assert.equal(c.guideOn, true);
  run(c, 0.3, FAR);
  assert.equal(c.guideOn, false);
  assert.deepEqual(run(c, 0.8, FAR), []);
  assert.deepEqual(run(c, 0.2, FAR), ['auto']);
  assert.equal(c.closedBy, 'auto');
});

test('a manual attempt or an anchor does not move the assist deadline', () => {
  for (const held of [false, true]) {
    const c = live();
    run(c, 11.5, FAR);
    assert.deepEqual(run(c, 0.1, ON_PLUS), ['armed']);
    assert.deepEqual(run(c, 0.4, FAR, held), ['auto']);
    assert.equal(c.closedBy, 'auto');
  }
});

test('a valid minus contact wins on the deadline, but not after the manual window', () => {
  const tie = live();
  run(tie, 11.5, FAR);
  tie.update(DT, ON_PLUS);
  assert.equal(tie.update(CFG.autoS - tie.sinceOn, ON_MINUS), 'closed');

  for (const [elapsed, expected] of [[CFG.seqS, 'closed'], [CFG.seqS + DT, 'expired']]) {
    const c = live();
    c.update(DT, ON_PLUS);
    assert.equal(c.update(elapsed, ON_MINUS), expected);
  }
});

test('a body that bridges both terminals closes at once', () => {
  const c = live();
  const bridge = [{ x1: 400, y1: 300, x2: 880, y2: 420 }];
  assert.deepEqual(run(c, DT, bridge), ['closed']);
});
