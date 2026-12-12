// Fold Studio: the extra allies (PROPOSAL numbers in balance.json FOLD.ALLIES), their caps, and the cue rules.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { alliesOn, allyFor, tickFold, unfold } from '../src/v2/folds.js';
import { FOLD_CUES, foldCues } from '../src/v2/fold-sounds.js';
import { FOLD_ART, FOLD_ART_DIR, FOLD_MESH_DIR } from '../src/v2/fold-assets.js';
import { PROP_FIT, MODEL_FIT, ModelLayer } from '../src/v2/layer3d.js';
import { BoardCamera } from '../src/v2/camera.js';
import { FoldFx } from '../src/v2/fold-fx.js';

const ROOT = new URL('../', import.meta.url);
const T = JSON.parse(readFileSync(new URL('balance.json', ROOT))).v2;
const A = T.FOLD.ALLIES;

// The allies are off by default (ALLIES.ENABLED). These tests turn them on the way `?allies=1` does.
function game(stage = 1, card, allies = true) {
  const g = new CoreGame(T, { seed: 7, startWindow: stage, ...(allies === null ? {} : { allies }) });
  g.start();
  g.entities = [];
  g.boss = null;
  if (card) g.picks.push({ id: card, stage: 1 });
  g.events.length = 0;
  return g;
}
function advance(g, seconds) {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    g.time += 1 / 60;
    tickFold(g, 1 / 60);
  }
}
const types = (g) => g.events.map((e) => e.type);
const loop = [{ x: 380, y: 200 }, { x: 580, y: 200 }, { x: 580, y: 400 }, { x: 380, y: 400 }];

test('by default the support effects are off: every unlock met, no ally, no heal, no boss damage', () => {
  assert.equal(A.ENABLED, false, 'the proposal ships switched off');
  const g = game(2, 'reverberation', null);
  assert.equal(alliesOn(g), false);
  assert.equal(g.debugState().allies, false);
  const p = g.player;
  p.ink = 20;
  p.shield = 0;
  g.stats.folds = 9;
  g.allyUse.shapes = ['triangle', 'square', 'poly'];
  const boss = (g.boss = g.spawn('boss', p.x + 120, p.y, { hp: 5 }));
  for (let i = 0; i < 4; i++) g.spawn('cube', p.x + 140, p.y - 40 + i * 30);
  const f = unfold(g, 'poly', p, { enemies: 9, carried: true });
  assert.equal(f.ally, null);
  assert.equal(g.events.find((e) => e.type === 'fold').ally, null);
  advance(g, f.life + 0.1);
  assert.deepEqual([p.ink, p.shield, boss.hp, g.stats.allies, g.stats.allyHealed], [20, 0, 5, 0, 0]);
  assert.equal(g.stats.foldKills, T.FOLD.CRANE_HITS, 'the crane is exactly the crane it was');
  // The art still plays: the carried crane stands up.
  const fx = new FoldFx(false);
  for (const e of g.events) fx.consume(e, g);
  assert.equal(fx.seen.rise, 1);
  assert.equal(alliesOn(game(1, null, true)), true);
});

test('a first fold brings no extra ally, and the three shapes are what they were', () => {
  for (const shape of ['triangle', 'square', 'poly']) {
    const g = game();
    const f = unfold(g, shape, g.player, { enemies: 9 });
    assert.equal(f.shape, shape);
    assert.equal(f.ally, null);
    assert.equal(f.birds.length, { triangle: 3, square: 0, poly: 1 }[shape]);
  }
});

test('fox: from the third fold with a loop of two, hunts at most HITS and brings capped ink home', () => {
  const g = game();
  assert.equal(allyFor(g, 'square', 5), null, 'not on the first fold');
  g.stats.folds = A.FOX.AFTER_FOLDS;
  assert.equal(allyFor(g, 'square', A.FOX.MIN_ENEMIES - 1), null, 'not for a single foe');
  const p = g.player;
  p.ink = 60;
  const mobs = [0, 1, 2, 3].map((i) => g.spawn('pixel', p.x + 150, p.y - 40 + i * 30));
  const f = unfold(g, 'square', p, { enemies: A.FOX.MIN_ENEMIES });
  assert.equal(f.ally.kind, 'fox');
  advance(g, f.life - 0.1);
  assert.equal(f.ally.hits, A.FOX.HITS);
  assert.equal(mobs.filter((e) => e.dead).length, A.FOX.HITS);
  assert.equal(p.ink, 60 + A.FOX.HITS * A.FOX.INK);
  assert.equal(g.allyUse.foxInk, A.FOX.HITS * A.FOX.INK);
});

test('fox ink stops at the window cap, and a new window opens the cap again', () => {
  const g = game();
  g.stats.folds = 5;
  const p = g.player;
  for (let n = 0; n < 6; n++) {
    p.ink = 20;
    for (let i = 0; i < 4; i++) g.spawn('pixel', p.x + 140, p.y - 40 + i * 30);
    const f = unfold(g, 'square', p, { enemies: 2 });
    advance(g, f.life + 0.1);
    g.foldTimer = 0;
    g.entities = [];
  }
  assert.equal(g.allyUse.foxInk, A.FOX.INK_PER_WINDOW);
  assert.equal(g.stats.allyHealed, A.FOX.INK_PER_WINDOW);
  g._enterWindow(2);
  assert.deepEqual([g.allyUse.foxInk, g.allyUse.butterflies], [0, 0]);
});

test('butterfly: only when ink is low, one gift a fold even with a second pulse, PER_WINDOW a window', () => {
  const g = game(1, 'reverberation');
  const p = g.player;
  p.ink = A.BUTTERFLY.INK_BELOW + 1;
  assert.equal(allyFor(g, 'poly', 1), null);
  for (let n = 0; n < A.BUTTERFLY.PER_WINDOW; n++) {
    p.ink = 30;
    p.shield = 0;
    const f = unfold(g, 'poly', p);
    assert.equal(f.ally.kind, 'butterfly');
    advance(g, f.life + 0.1); // the hologram pulses twice in here
    assert.equal(p.ink, 30 + A.BUTTERFLY.HEAL);
    assert.equal(p.shield, A.BUTTERFLY.SHIELD);
    g.foldTimer = 0;
  }
  p.ink = 30;
  assert.equal(unfold(g, 'poly', p).ally, null, 'the window has had its butterflies');
  assert.equal(g.allyUse.butterflies, A.BUTTERFLY.PER_WINDOW);
});

test('healing cannot loop: ten low-ink folds in one window give a bounded amount', () => {
  const g = game();
  const p = g.player;
  p.ink = 10;
  p.shield = 0;
  g.stats.folds = 9;
  for (let n = 0; n < 10; n++) {
    for (let i = 0; i < 4; i++) g.spawn('pixel', p.x + 140, p.y - 40 + i * 30);
    const f = unfold(g, 'triangle', p, { enemies: 4 });
    advance(g, f.life + 0.1);
    g.foldTimer = 0;
    g.entities = [];
  }
  const most = A.BUTTERFLY.PER_WINDOW * A.BUTTERFLY.HEAL + A.FOX.INK_PER_WINDOW;
  assert.ok(p.ink - 10 <= most, `${p.ink - 10} ink from allies, cap ${most}`);
  assert.ok(p.shield <= A.BUTTERFLY.PER_WINDOW * A.BUTTERFLY.SHIELD);
});

test('dragon: VIEWPORT only, after all three shapes, a loop of three, once a run', () => {
  const paint = game(1);
  paint.allyUse.shapes = ['triangle', 'square', 'poly'];
  assert.equal(allyFor(paint, 'poly', 9), null, 'not in PAINT');
  const g = game(2);
  g.allyUse.shapes = ['triangle', 'square'];
  assert.equal(allyFor(g, 'square', 9), null, 'two shapes are not three');
  assert.equal(allyFor(g, 'poly', A.DRAGON.MIN_ENEMIES - 1), null, 'too small a loop');
  const f = unfold(g, 'poly', g.player, { enemies: A.DRAGON.MIN_ENEMIES });
  assert.equal(f.ally.kind, 'dragon');
  advance(g, f.life + 0.1);
  g.foldTimer = 0;
  assert.notEqual(unfold(g, 'poly', g.player, { enemies: 9 }).ally?.kind, 'dragon');
  assert.equal(g.allyUse.dragons, A.DRAGON.PER_RUN);
});

test('dragon wounds the boss once at most and never lands the last hit', () => {
  for (const [hp, left] of [[5, 5 - A.DRAGON.BOSS_DAMAGE], [1, 1]]) {
    const g = game(2);
    g.allyUse.shapes = ['triangle', 'square'];
    const p = g.player;
    const boss = (g.boss = g.spawn('boss', p.x + 120, p.y, { hp }));
    const f = unfold(g, 'poly', p, { enemies: 3 });
    for (let i = 0; i < 6 * 60 - 6; i++) {
      g.time += 1 / 60;
      boss.hitCd = 0; // even with the boss open the whole time
      tickFold(g, 1 / 60);
    }
    assert.equal(f.ally.kind, 'dragon');
    assert.equal(boss.hp, left);
    assert.ok(!boss.dead && g.mode === 'play');
  }
});

test('dragon stops at most SHOTS shots and HITS foes', () => {
  const g = game(2);
  g.allyUse.shapes = ['triangle', 'square'];
  const p = g.player;
  const mobs = Array.from({ length: 8 }, (_, i) => g.spawn('cube', p.x + 150, p.y - 100 + i * 28));
  const f = unfold(g, 'poly', p, { enemies: 3 });
  for (let i = 0; i < 300; i++) {
    g.spawn('crumb', f.ally.x, f.ally.y);
    advance(g, 1 / 60);
  }
  assert.equal(f.ally.shots, A.DRAGON.SHOTS);
  assert.ok(f.ally.hits <= A.DRAGON.HITS);
  assert.ok(mobs.filter((e) => e.dead).length <= A.DRAGON.HITS + T.FOLD.CRANE_HITS);
});

test('no ally ever closes a loop or folds on its own', () => {
  const g = game(2);
  g.allyUse.shapes = ['triangle', 'square'];
  g.stats.folds = 9;
  const p = g.player;
  for (let i = 0; i < 6; i++) g.spawn('cube', p.x + 130, p.y - 60 + i * 24);
  unfold(g, 'poly', p, { enemies: 3 });
  const before = { loops: g.stats.loops, folds: g.stats.folds, captures: g.stats.captures, combo: g.combo, refill: g.refill };
  advance(g, 7);
  assert.deepEqual({ loops: g.stats.loops, folds: g.stats.folds, captures: g.stats.captures, combo: g.combo, refill: g.refill }, before);
  assert.equal(g.fold, null);
});

test('a real loop passes its enemy count, and the carried fold uses the best PAINT loop', () => {
  const g = game();
  g.stats.folds = A.FOX.AFTER_FOLDS;
  g.spawn('pixel', 470, 300);
  g.spawn('pixel', 490, 300);
  g._resolveLoop({ loop, centroid: { x: 480, y: 300 }, closedBy: 'cross' });
  assert.equal(g.fold.ally.kind, 'fox');
  assert.equal(g.events.find((e) => e.type === 'fold').ally, 'fox');
});

test('a restart clears the fold, the ally, the caps and says no goodbye', () => {
  const g = game(2);
  g.allyUse.shapes = ['triangle', 'square'];
  unfold(g, 'poly', g.player, { enemies: 3 });
  g.events.length = 0;
  g.reset();
  assert.equal(g.fold, null);
  assert.deepEqual(g.allyUse, { shapes: [], dragons: 0, butterflies: 0, foxInk: 0 });
  assert.deepEqual([g.stats.allies, g.stats.allyHealed], [0, 0]);
  assert.ok(!types(g).includes('unfolded'));
  assert.deepEqual(foldCues(g.events), []);
  assert.equal(g.debugState().ally, null);
});

test('a fold that runs its course unfolds once; a new window drops it silently', () => {
  const g = game();
  const f = unfold(g, 'triangle', g.player);
  advance(g, f.life + 0.2);
  assert.equal(types(g).filter((t) => t === 'unfolded').length, 1);
  assert.ok(foldCues(g.events).includes('unfold'));
  g.foldTimer = 0;
  g.events.length = 0;
  unfold(g, 'square', g.player);
  g._enterWindow(2);
  assert.ok(!types(g).includes('unfolded'));
});

test('cues: one block a batch, reflect instead of block, hanji only for shield really gained', () => {
  assert.deepEqual(foldCues([{ type: 'foldBlock' }, { type: 'foldBlock' }, { type: 'foldBlock' }]), ['block']);
  assert.deepEqual(foldCues([{ type: 'foldBlock' }, { type: 'foldBlock', reflect: true }]), ['reflect']);
  assert.deepEqual(foldCues([{ type: 'recover', by: 'hanji', shield: 5, heal: 0 }]), ['hanji']);
  assert.deepEqual(foldCues([{ type: 'recover', by: 'hanji', shield: 0, heal: 0 }]), []);
  assert.deepEqual(foldCues([{ type: 'recover', shield: 10, heal: 10 }]), [], 'a window crossing keeps the pickup chime');
  assert.deepEqual(foldCues([{ type: 'fold', finish: 'wash', shape: 'poly' }]), ['wash']);
  assert.deepEqual(foldCues([{ type: 'fold', finish: 'gold', shape: 'poly' }]), []);
  assert.deepEqual(foldCues([{ type: 'pulse', shape: 'triangle' }]), ['airWing']);
  assert.deepEqual(foldCues([{ type: 'pulse', shape: 'square' }]), ['bulwark']);
  assert.deepEqual(foldCues([{ type: 'pulse', shape: 'poly' }]), []);
  assert.deepEqual(foldCues([{ type: 'pulse', shape: 'triangle', echo: true }]), ['prism']);
  assert.deepEqual(foldCues([{ type: 'bossIn' }, { type: 'ripStart' }]), [], 'the landing and the tear keep their own sounds');
});

test('cues from the core: a wall with gold reflects once, then only blocks; hanji at the cap is silent', () => {
  const g = game(1, 'double_stroke');
  const p = g.player;
  g.spawn('pixel', p.x + 70, p.y);
  for (let i = 0; i < 2; i++) g.spawn('paint', p.x + 30, p.y);
  unfold(g, 'square', p);
  g.events.length = 0;
  advance(g, 1 / 60);
  assert.deepEqual(foldCues(g.events), ['reflect']);
  g.events.length = 0;
  g.spawn('paint', p.x + 30, p.y);
  advance(g, 1 / 60);
  assert.deepEqual(foldCues(g.events), ['block']);

  const h = game(1, 'purification');
  h.player.shield = h.player.shieldCap;
  unfold(h, 'triangle', h.player);
  assert.deepEqual(foldCues(h.events), []);
  const k = game(1, 'purification');
  unfold(k, 'triangle', k.player);
  assert.deepEqual(foldCues(k.events), ['hanji']);
});

test('hologram: prism is the second pulse only, 1.2 s after the first', () => {
  const g = game(1, 'reverberation');
  unfold(g, 'triangle', g.player);
  advance(g, T.FOLD.WINDUP + 0.05);
  assert.deepEqual(foldCues(g.events), ['airWing']);
  g.events.length = 0;
  advance(g, T.FOLD.ECHO - 0.1);
  assert.deepEqual(foldCues(g.events), []);
  advance(g, 0.15);
  assert.deepEqual(foldCues(g.events), ['prism']);
});

test('fold effects: a restart leaves nothing on screen, a carried fold stands up', () => {
  const g = game(2);
  const fx = new FoldFx(false);
  const f = unfold(g, 'poly', g.player, { carried: true });
  for (const e of g.events) fx.consume(e, g);
  assert.equal(fx.riseState(g).key, 'crane');
  assert.equal(fx.riseState(g).target, f.birds[0]);
  fx.consume({ type: 'foldKill', x: 1, y: 1 }, g);
  fx.consume({ type: 'hit', blocked: 5, shield: 0 }, g);
  fx.consume({ type: 'hit', blocked: 5, shield: 3 }, g);
  assert.deepEqual(fx.state().live, ['splash', 'torn']);
  fx.advance(1);
  assert.deepEqual(fx.state().live, [], 'splash and torn are short');
  fx.clear();
  assert.deepEqual([fx.state().live, fx.state().rise], [[], null]);
  const still = new FoldFx(true);
  for (const e of g.events) still.consume(e, g);
  assert.equal(still.riseState(g), null, 'reduced motion: the companion is simply there');
});

test('the build ships exactly the fold files the code names', () => {
  const dir = (d) => readdirSync(new URL(d, ROOT)).sort();
  assert.deepEqual(dir(FOLD_ART_DIR), FOLD_ART.map((n) => `${n}.webp`).sort());
  const listed = JSON.parse(readFileSync(new URL(`${FOLD_MESH_DIR}index.json`, ROOT))).models;
  assert.deepEqual(listed.slice().sort(), Object.keys(PROP_FIT).sort());
  assert.deepEqual(dir(FOLD_MESH_DIR), [...listed.map((n) => `${n}.glb`), 'index.json'].sort());
  assert.deepEqual(dir('assets/v2/fold/sfx/'), Object.values(FOLD_CUES).sort());
  for (const key of listed) assert.ok(FOLD_ART.includes(key), `${key}.webp stands in when ${key}.glb cannot draw`);
  for (const key of Object.keys(PROP_FIT)) assert.ok(!MODEL_FIT[key], 'companions are not board entities');
  for (const extra of ['README.md', 'manifest.json', 'Sheet.jpg', 'Listen.mp3']) assert.ok(!existsSync(new URL(`assets/v2/fold/${extra}`, ROOT)));
});

// Review (Ion, 9b14b58): a companion whose stamp throws must not leave the 2D canvas state pushed, nor stay in
// the scene for the boss's render that follows.
test('3D layer: a failed companion stamp restores the canvas and leaves the next boss frame clean', (t) => {
  t.mock.method(console, 'warn', () => {});
  const node = () => ({ visible: false, position: { set() {} }, scale: { set() {} }, rotation: {} });
  const layer = new ModelLayer(1280, 720);
  const scene = { children: new Set(), remove(o) { this.children.delete(o); } };
  const shown = []; // what was visible at each render
  const boss = { root: node(), fit: { width: 2.2, perR: true, lift: 0, turn: 0 }, mats: [], longest: 1, tall: 0.3 };
  const fox = { root: node(), lean: node(), fit: PROP_FIT.fox, mats: [], longest: 1, tall: 1.4 };
  const crane = { root: node(), lean: node(), fit: PROP_FIT.crane, mats: [], longest: 1, tall: 0.5 };
  for (const it of [boss, fox, crane]) scene.children.add(it.root);
  Object.assign(layer, {
    ok: true,
    scene,
    canvas: {},
    camera: { setViewOffset() {}, position: { set() {} }, up: { set() {} }, lookAt() {} },
    gl: { render: () => shown.push([...scene.children].filter((o) => o.visible)) },
  });
  layer.items.set('boss', boss);
  layer.frames.boss = 0;
  layer.props.set('fox', fox).set('crane', crane);
  layer.propFrames = { fox: 0, crane: 0 };
  layer.frame(new BoardCamera(T.ARENA));

  let depth = 0,
    fail = false;
  const ctx = {
    globalAlpha: 1,
    save() { depth++; },
    restore() { depth--; },
    drawImage() { if (fail) throw new Error('stamp refused'); },
  };
  assert.equal(layer.drawProp(ctx, 'fox', { x: 500, y: 300 }), true);
  assert.deepEqual([depth, fox.root.visible, shown.at(-1)], [0, false, [fox.root]]);

  fail = true;
  assert.equal(layer.drawProp(ctx, 'fox', { x: 500, y: 300 }), false, 'the caller falls back to the WebP');
  assert.equal(depth, 0, 'save() and restore() stay paired when the stamp throws');
  assert.equal(fox.root.visible, false);
  assert.deepEqual([...scene.children], [boss.root], 'every companion left the scene, not just the tracking map');
  assert.deepEqual([layer.propReady('fox'), layer.propReady('crane'), layer.state().props], [false, false, []]);
  assert.equal(layer.state().propsOff, 'stamp refused');
  assert.equal(layer.addProps({ keys: () => ['fox'] }), false, 'and they are not added back');

  // The very next thing drawn is the boss: it renders alone, and the layer itself is still on.
  fail = false;
  assert.equal(layer.draw(ctx, { kind: 'boss', x: 600, y: 300 }, { r: 64 }), true);
  assert.deepEqual(shown.at(-1), [boss.root]);
  assert.deepEqual([layer.ok, depth, layer.frames.boss], [true, 0, 1]);
});
