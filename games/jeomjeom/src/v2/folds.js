// A fold is a friendly layer, never a target, spawn, or source of extra loops.
// All clocks, positions and contacts are board-space, even in VIEWPORT.
import { findCorners, shapeClass } from '../shape.js';
import { KINDS } from './windows.js';

export const finishes = {
  double_stroke: 'gold',
  magnetism: 'wash',
  purification: 'hanji',
  reverberation: 'prism',
};
export function finishOf(g) {
  return finishes[g.picks.find((p) => p.stage === 1)?.id] ?? 'paper';
}
export function pattern(loop, closedBy) {
  return shapeClass(findCorners(loop, { snapClosed: closedBy === 'snap' }).vertices);
}
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const minor = (e) => !e.dead && KINDS[e.kind].harm && !KINDS[e.kind].boss && !KINDS[e.kind].bullet;
const shot = (e) => !e.dead && KINDS[e.kind].bullet;

export function unfold(g, shape, origin) {
  if (g.mode !== 'play' || g.windowIndex === 0 || g.foldTimer > 0 || g.fold) return;
  const t = g.T.FOLD;
  const finish = finishOf(g);
  g.foldTimer = t.COOLDOWN;
  const f = {
    shape,
    finish,
    age: 0,
    beats: 0,
    life: t.LIFE[shape],
    radius: t.RADIUS,
    guards: t.BLOCKS,
    reflected: false,
    wave: null,
    flash: null,
    birds: Array.from({ length: shape === 'triangle' ? 3 : shape === 'poly' ? 1 : 0 }, (_, i) => ({
      x: origin.x,
      y: origin.y,
      angle: (i - 1) * 0.6,
      hits: 0,
      rest: 0,
    })),
  };
  g.fold = f;
  if (finish === 'hanji') g._recover(0, t.HANJI);
  g.stats.folds++;
  g.emit('fold', { shape, finish, x: origin.x, y: origin.y });
  return f;
}

function intercept(g, f, e) {
  e.dead = true;
  g._scrap(e, 'fold');
  g.stats.foldBlocks++;
  if (f.finish !== 'gold' || f.reflected) return;
  const target = nearest(g, e, g.T.FOLD.REFLECT);
  if (!target) return;
  f.reflected = true;
  f.flash = { x: e.x, y: e.y, tx: target.x, ty: target.y, at: f.age };
  strike(g, target);
}
function nearest(g, point, range, taken) {
  let best;
  for (const e of g.entities) {
    if (!minor(e) || taken?.has(e)) continue;
    const d = distance(point, e);
    if (d < range) {
      range = d;
      best = e;
    }
  }
  return best;
}
function strike(g, e) {
  g._kill(e, 'fold');
  g.stats.foldKills++;
}

function pulse(g, f) {
  const p = g.player,
    t = g.T.FOLD;
  f.wave = { x: p.x, y: p.y, at: f.age };
  f.beats++;
  // Foil gets one intercept of its own, even on a crane.
  if (f.finish === 'gold' && !f.reflected) {
    const bullet = g.entities.find((e) => shot(e) && distance(p, e) <= f.radius);
    if (bullet) intercept(g, f, bullet);
  }
  g.emit('pulse', { shape: f.shape, x: p.x, y: p.y });
  for (const e of g.entities) {
    const d = distance(e, p);
    if (d > f.radius) continue;
    if (f.shape === 'triangle' && shot(e)) intercept(g, f, e);
    if (!minor(e)) continue;
    if (f.shape === 'poly') e.boundUntil = g.time + t.STUN;
    if (f.shape === 'square') {
      const a = g.arena,
        k = t.PUSH / (d || 1);
      const ox = e.x,
        oy = e.y;
      e.x = Math.min(a.x + a.w - e.r, Math.max(a.x + e.r, e.x + (e.x - p.x) * k));
      e.y = Math.min(a.y + a.h - e.r, Math.max(a.y + e.r, e.y + (e.y - p.y) * k));
      // Keep the moving brush's orbital centre in step with the knockback.
      if (e.home) {
        e.home.x += e.x - ox;
        e.home.y += e.y - oy;
      }
      e.boundUntil = g.time + t.WALL_HOLD;
    }
  }
}

// Tick before player contacts. A shot stopped by the wall cannot cut the trail.
export function tickFold(g, dt) {
  g.foldTimer = Math.max(0, g.foldTimer - dt);
  const f = g.fold;
  if (!f) return;
  const t = g.T.FOLD,
    p = g.player;
  f.age += dt;
  if (f.age >= f.life) {
    g.fold = null;
    return;
  }
  if ((!f.beats && f.age >= t.WINDUP) || (f.beats === 1 && f.finish === 'prism' && f.age >= t.WINDUP + t.ECHO))
    pulse(g, f);

  if (f.shape === 'square') {
    for (const e of g.entities) {
      if (!f.guards) break;
      if (shot(e) && distance(e, p) <= t.WALL_R + e.r) {
        intercept(g, f, e);
        f.guards--;
      }
    }
    return;
  }
  const taken = new Set();
  const planes = f.shape === 'triangle';
  for (const [i, bird] of f.birds.entries()) {
    if (planes && bird.hits) continue;
    bird.rest = Math.max(0, bird.rest - dt);
    const enemy =
      !bird.rest && f.beats && bird.hits < (planes ? 1 : t.CRANE_HITS) ? nearest(g, bird, t.SEEK, taken) : null;
    if (enemy) taken.add(enemy);
    const a = f.age * 1.7 + (planes ? (i - 1) * 1.8 : Math.PI);
    const x = enemy ? enemy.x : p.x + Math.cos(a) * 64;
    const y = enemy ? enemy.y : p.y + Math.sin(a) * 64;
    const d = Math.hypot(x - bird.x, y - bird.y);
    const k = Math.min(1, (dt * (planes ? t.PLANE_SPEED : t.CRANE_SPEED)) / (d || 1));
    if (d > 1) bird.angle = Math.atan2(y - bird.y, x - bird.x);
    bird.x += (x - bird.x) * k;
    bird.y += (y - bird.y) * k;
    if (enemy && distance(bird, enemy) <= enemy.r + 9) {
      strike(g, enemy);
      bird.hits++;
      bird.rest = t.CRANE_REST;
    }
  }
}

export function enemySpeed(g, e) {
  if (e.boundUntil > g.time) return 0;
  if (g.fold?.finish === 'wash' && minor(e) && distance(e, g.player) <= g.fold.radius) return g.T.FOLD.SLOW;
  return 1;
}
