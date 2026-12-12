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

export const alliesOn = (g) => !!(g.opts?.allies ?? g.T.FOLD.ALLIES?.ENABLED);

// PROPOSAL (balance.json FOLD.ALLIES): one extra paper ally may join a fold the player earned.
// It never makes a loop, never lands the last hit on the boss, and every heal has a cap.
export function allyFor(g, shape, enemies) {
  const a = g.T.FOLD.ALLIES,
    use = g.allyUse;
  // Off by default (ALLIES.ENABLED): the support effects are reviewed apart from the art. `?allies=1` turns them on.
  if (!a || !use || !alliesOn(g)) return null;
  const shapes = new Set(use.shapes).add(shape).size;
  const d = a.DRAGON,
    b = a.BUTTERFLY,
    f = a.FOX;
  if (g.windowIndex >= d.WINDOW && use.dragons < d.PER_RUN && shapes >= d.SHAPES && enemies >= d.MIN_ENEMIES)
    return 'dragon';
  if (g.player.ink <= b.INK_BELOW && use.butterflies < b.PER_WINDOW) return 'butterfly';
  if (g.stats.folds >= f.AFTER_FOLDS && enemies >= f.MIN_ENEMIES) return 'fox';
  return null;
}

export function unfold(g, shape, origin, { enemies = 1, carried = false } = {}) {
  if (g.mode !== 'play' || g.windowIndex === 0 || g.foldTimer > 0 || g.fold) return;
  const t = g.T.FOLD;
  const finish = finishOf(g);
  const kind = allyFor(g, shape, enemies);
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
  f.ally = kind && { kind, x: origin.x, y: origin.y, angle: 0, hits: 0, shots: 0, rest: 0, carry: 0 };
  g.fold = f;
  if (g.allyUse) {
    const use = g.allyUse;
    if (!use.shapes.includes(shape)) use.shapes.push(shape);
    if (kind === 'dragon') use.dragons++;
    if (kind === 'butterfly') use.butterflies++;
    if (kind) g.stats.allies++;
  }
  if (finish === 'hanji') g._recover(0, t.HANJI, 'hanji');
  g.stats.folds++;
  g.emit('fold', { shape, finish, x: origin.x, y: origin.y, ally: kind, carried });
  return f;
}

function intercept(g, f, e) {
  e.dead = true;
  g._scrap(e, 'fold');
  g.stats.foldBlocks++;
  const target = f.finish === 'gold' && !f.reflected && nearest(g, e, g.T.FOLD.REFLECT);
  // `reflect` is true only when the shot really went back at a foe.
  g.emit('foldBlock', { x: e.x, y: e.y, reflect: !!target });
  if (!target) return;
  f.reflected = true;
  f.flash = { x: e.x, y: e.y, tx: target.x, ty: target.y, at: f.age };
  strike(g, target, 'reflect');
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
function strike(g, e, by = 'fold') {
  g._kill(e, 'fold');
  g.stats.foldKills++;
  g.emit('foldKill', { x: e.x, y: e.y, r: e.r, by });
}
function glide(a, x, y, speed, dt) {
  const d = Math.hypot(x - a.x, y - a.y);
  const k = Math.min(1, (dt * speed) / (d || 1));
  if (d > 1) a.angle = Math.atan2(y - a.y, x - a.x);
  a.x += (x - a.x) * k;
  a.y += (y - a.y) * k;
}

// The extra ally. `taken` keeps it off the foe a plane or crane is already chasing.
function tickAlly(g, f, dt, taken) {
  const a = f.ally;
  if (!a) return;
  const A = g.T.FOLD.ALLIES,
    p = g.player,
    use = g.allyUse;
  const around = (r, w) => [p.x + Math.cos(f.age * w + 1) * r, p.y + Math.sin(f.age * w + 1) * r];
  a.rest = Math.max(0, a.rest - dt);
  if (a.kind === 'butterfly') {
    const c = A.BUTTERFLY;
    // One gift at the first pulse. A second pulse (hologram) does not repeat it.
    if (f.beats && !a.gave) {
      a.gave = true;
      g._recover(c.HEAL, c.SHIELD, 'butterfly');
    }
    glide(a, ...around(46, 2.4), c.SPEED, dt);
    return;
  }
  const c = a.kind === 'fox' ? A.FOX : A.DRAGON;
  if (a.kind === 'fox' && a.carry) {
    // Bring the ink home. What the window's cap does not allow is lost.
    glide(a, p.x, p.y, c.SPEED, dt);
    if (distance(a, p) <= p.r + 14) {
      const got = g._recover(Math.max(0, Math.min(a.carry * c.INK, c.INK_PER_WINDOW - use.foxInk)), 0, 'fox');
      use.foxInk += got;
      g.stats.allyHealed += got;
      a.carry = 0;
    }
    return;
  }
  if (a.kind === 'dragon') {
    for (const e of g.entities) {
      if (a.shots >= c.SHOTS) break;
      if (shot(e) && distance(e, a) <= c.SHOT_R + e.r) {
        intercept(g, f, e);
        a.shots++;
      }
    }
  }
  const enemy = !a.rest && f.beats && a.hits < c.HITS ? nearest(g, a, g.T.FOLD.SEEK, taken) : null;
  if (enemy) {
    taken.add(enemy);
    glide(a, enemy.x, enemy.y, c.SPEED, dt);
    if (distance(a, enemy) <= enemy.r + 12) {
      strike(g, enemy, a.kind);
      a.hits++;
      a.rest = c.REST;
      if (a.kind === 'fox') a.carry++;
    }
    return;
  }
  // The dragon may wound the eraser once, and never when that would finish it.
  const b = g.boss;
  if (a.kind === 'dragon' && f.beats && !a.bit && !a.rest && b && !b.dead && b.hp >= c.BOSS_MIN_HP && b.hp > c.BOSS_DAMAGE) {
    glide(a, b.x, b.y, c.SPEED, dt);
    if (distance(a, b) <= b.r + 16 && g.damageBoss(c.BOSS_DAMAGE, 'dragon')) a.bit = true;
    return;
  }
  glide(a, ...around(a.kind === 'fox' ? 52 : 96, a.kind === 'fox' ? 1.9 : 1.1), c.SPEED, dt);
}

function pulse(g, f) {
  const p = g.player,
    t = g.T.FOLD;
  f.wave = { x: p.x, y: p.y, at: f.age };
  f.beats++;
  const echo = f.beats > 1;
  // Foil gets one intercept of its own, even on a crane.
  if (f.finish === 'gold' && !f.reflected) {
    const bullet = g.entities.find((e) => shot(e) && distance(p, e) <= f.radius);
    if (bullet) intercept(g, f, bullet);
  }
  g.emit('pulse', { shape: f.shape, finish: f.finish, x: p.x, y: p.y, echo });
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
    // Only a fold that ran its course says goodbye. A restart or a new window just drops it.
    const marks = [...f.birds.filter((b) => f.shape !== 'triangle' || !b.hits), ...(f.ally ? [f.ally] : [])];
    g.emit('unfolded', {
      shape: f.shape,
      finish: f.finish,
      x: p.x,
      y: p.y,
      ally: f.ally?.kind ?? null,
      marks: marks.map((m) => ({ x: m.x, y: m.y })),
    });
    g.fold = null;
    return;
  }
  if ((!f.beats && f.age >= t.WINDUP) || (f.beats === 1 && f.finish === 'prism' && f.age >= t.WINDUP + t.ECHO))
    pulse(g, f);

  const taken = new Set();
  tickAlly(g, f, dt, taken);
  if (f.shape === 'square') {
    for (const e of g.entities) {
      if (!f.guards) break;
      if (shot(e) && distance(e, p) <= t.WALL_R + e.r) {
        intercept(g, f, e);
        f.guards--;
        if (!f.guards) g.emit('guardBreak', { x: p.x, y: p.y });
      }
    }
    return;
  }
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
