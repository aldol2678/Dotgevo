// PAINT.TOOL_COMBO (experiment): a tool looped together with enemies lasts longer and adds TEAR once.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { KINDS } from '../src/v2/windows.js';
import { COPY, GUIDE_MAX } from '../src/v2/copy.js';

const T = JSON.parse(readFileSync(new URL('../balance.json', import.meta.url), 'utf8')).v2;
const C = T.PAINT.TOOL_COMBO, P = T.PAINT;
const BUFF = { tool_eraser: ['eraser', P.ERASER_S], layer_eye: ['eye', P.EYE_S], layer_lock: ['freeze', P.LOCK_S] };

function loop({ pixels = 0, tools = [], shots = 0, opts = { toolCombo: true }, tuning = T, startWindow = 1 } = {}) {
  const g = new CoreGame(tuning, { seed: 7, startWindow, ...opts });
  g.start();
  g.entities = [];
  g.events.length = 0;
  for (let i = 0; i < pixels; i++) g.spawn('pixel', 480 + i * 3, 350);
  for (let i = 0; i < shots; i++) g.spawn('paint', 520 + i, 330, { vx: 0, vy: 0 });
  for (const [i, kind] of tools.entries()) g.spawn(kind, 450 + i * 40, 380);
  g._resolveLoop({ loop: [{ x: 400, y: 250 }, { x: 600, y: 250 }, { x: 600, y: 450 }, { x: 400, y: 450 }],
    centroid: { x: 500, y: 350 }, closedBy: 'cross' });
  return g;
}
const combo = (g) => g.events.find(e => e.type === 'toolCombo');

test('the numbers are an experiment disabled by default', () => {
  assert.equal(C.ENABLED, false);
  assert.match(C._note, /EXPERIMENT/);
  assert.ok(C.BOOST_MAX > 1 && C.BOOST_MAX <= 2.5 && C.TEAR_MAX <= P.RIP_GOAL / 10, 'a bonus, not a way out');
  for (const kind of Object.keys(BUFF)) assert.equal(KINDS[kind].tool, true);
  for (const kind of ['scrollthumb', 'findbox', 'new3d', 'extrude', 'gizmo']) assert.ok(!KINDS[kind].tool, kind);
});

test('normal runs keep the ordinary reward unless the experimental flag is explicit', () => {
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const ordinary = loop({ pixels: 4, tools: ['tool_eraser'], opts: { difficulty } });
    const experiment = loop({ pixels: 4, tools: ['tool_eraser'], opts: { difficulty, toolCombo: true } });
    assert.equal(ordinary.stats.toolCombos, 0, difficulty);
    assert.equal(ordinary.buffs.eraser, P.ERASER_S, difficulty);
    assert.equal(ordinary.tearSources.tool, 0, difficulty);
    assert.equal(experiment.stats.toolCombos, 1, difficulty);
    assert.equal(experiment.tearSources.tool, 2, difficulty);
    assert.equal(ordinary.score, experiment.score, difficulty);
  }
});

test('each tool lasts longer for every enemy in its loop, up to the cap', () => {
  for (const [kind, [buff, seconds]] of Object.entries(BUFF)) {
    for (const [pixels, boost] of [[0, 1], [1, 1.2], [3, 1.6], [5, 2], [12, 2]]) {
      const g = loop({ pixels, tools: [kind] });
      assert.ok(Math.abs(g.buffs[buff] - seconds * boost) < 1e-9, `${kind} with ${pixels}: ${g.buffs[buff]}`);
      assert.equal(g.toolBoost, 1, 'the boost ends with the loop');
      assert.equal(!!combo(g), pixels > 0);
    }
  }
});

test('the loop adds TEAR once, by the enemies it held, whatever the number of tools', () => {
  const tearOf = (pixels, tools) => loop({ pixels, tools }).tearSources.tool;
  assert.equal(tearOf(0, ['tool_eraser']), 0);
  assert.equal(tearOf(1, ['tool_eraser']), 0.5);
  assert.equal(tearOf(4, ['tool_eraser']), 2);
  assert.equal(tearOf(6, ['layer_eye']), 3);
  assert.equal(tearOf(15, ['layer_lock']), C.TEAR_MAX);
  assert.equal(tearOf(4, ['tool_eraser', 'layer_eye', 'layer_lock']), 2);
  const g = loop({ pixels: 4, tools: ['tool_eraser', 'layer_lock'] });
  // 4 pixels, +2 for looping 3 or more, two tools at 1.5 each, and the combo.
  assert.equal(g.rip, 4 + 2 + 3 + 2);
  assert.deepEqual(combo(g), { type: 'toolCombo', t: g.time, x: 500, y: 350, boost: 1.8, tear: 2, enemies: 4, tools: 2 });
  assert.equal(g.stats.toolCombos, 1);
  assert.equal(g.stats.weapons, 2);
  assert.equal(Object.values(g.debugState().tearSources).reduce((a, b) => a + b), g.rip);
});

test('shots are not enemies: a tool looped with paint alone earns nothing extra', () => {
  const g = loop({ shots: 5, tools: ['tool_eraser'] });
  assert.equal(combo(g), undefined);
  assert.equal(g.buffs.eraser, P.ERASER_S);
  assert.equal(g.tearSources.tool, 0);
});

test('the combo never changes the score', () => {
  for (const pixels of [1, 4, 9]) {
    const on = loop({ pixels, tools: ['layer_eye'] }), off = loop({ pixels, tools: ['layer_eye'], opts: { toolCombo: false } });
    assert.equal(on.score, off.score);
    assert.ok(on.rip > off.rip);
  }
});

test('off by the QA flag, off in balance.json, and absent from an older balance.json', () => {
  const disabled = structuredClone(T);
  disabled.PAINT.TOOL_COMBO.ENABLED = false;
  const older = structuredClone(T);
  delete older.PAINT.TOOL_COMBO;
  for (const [name, arg] of [['?toolcombo=0', { opts: { toolCombo: false } }], ['ENABLED false', { tuning: disabled, opts: {} }], ['older file with opt-in', { tuning: older, opts: { toolCombo: true } }]]) {
    const g = loop({ pixels: 5, tools: ['layer_lock'], ...arg });
    assert.equal(combo(g), undefined, name);
    assert.equal(g.buffs.freeze, P.LOCK_S, name);
    assert.equal(g.rip, 5 + 2 + 1.5, name);
    assert.equal(g.stats.toolCombos, 0, name);
  }
});

test('nothing is added once the exit is open, and other windows have no combo', () => {
  const g = new CoreGame(T, { seed: 7, startWindow: 1, toolCombo: true });
  g.start();
  g.entities = [];
  g.rip = P.RIP_GOAL;
  g._ripGauge();
  assert.ok(g.exitSpawned);
  const exit = g.entities.find(e => e.kind === 'new3d');
  exit.x = 900; exit.y = 600;
  g.spawn('pixel', 500, 350);
  g.spawn('tool_eraser', 520, 350);
  g._resolveLoop({ loop: [{ x: 400, y: 250 }, { x: 600, y: 250 }, { x: 600, y: 450 }, { x: 400, y: 450 }],
    centroid: { x: 500, y: 350 }, closedBy: 'cross' });
  assert.equal(g.rip, P.RIP_GOAL, 'TEAR is closed');
  assert.ok(g.buffs.eraser > P.ERASER_S, 'the tool still lasts longer');

  const txt = new CoreGame(T, { seed: 7, noAugments: true });
  txt.start();
  txt.entities = [];
  txt.spawn('caret', 500, 350);
  txt.spawn('scrollthumb', 520, 350);
  txt._resolveLoop({ loop: [{ x: 400, y: 250 }, { x: 600, y: 250 }, { x: 600, y: 450 }, { x: 400, y: 450 }],
    centroid: { x: 500, y: 350 }, closedBy: 'cross' });
  assert.equal(txt.stats.toolCombos, 0);
  assert.equal(txt.tearSources.tool, 0);
});

test('the same reward on every difficulty', () => {
  for (const difficulty of ['easy', 'normal', 'hard']) {
    const g = loop({ pixels: 4, tools: ['tool_eraser'], opts: { difficulty, toolCombo: true } });
    assert.equal(g.tearSources.tool, 2, difficulty);
    assert.ok(Math.abs(g.buffs.eraser - P.ERASER_S * 1.8) < 1e-9, difficulty);
  }
});

test('what the player is told fits the notice bar and the canvas', () => {
  assert.equal(COPY.hud.toolCombo(1.8, 2), 'TOOL COMBO · ×1.8 TIME · +2 TEAR');
  assert.ok(COPY.guide.toolNew.length <= GUIDE_MAX);
});
