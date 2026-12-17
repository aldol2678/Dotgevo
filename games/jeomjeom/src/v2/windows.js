// v2.0 windows and the things in them. Every window runs the same lasso; a window is only a set of
// enemies, UI "weapons" lying on the canvas, and a way out. DOM-free: core.js drives it, render.js draws it.

import { enterInkRoom, updateInkLesson } from './ink-return.js';
import { COPY } from './copy.js';

const TXT_WORDS = COPY.lines;

function towardPlayer(e, g, speed) {
  const dx = g.player.x - e.x, dy = g.player.y - e.y;
  const d = Math.hypot(dx, dy) || 1;
  return { vx: dx / d * speed, vy: dy / d * speed, d };
}

/** A spot inside the arena at least `minDist` from the player (best of a few tries). */
export function farSpot(g, minDist = 260, margin = 70) {
  const a = g.arena;
  let best = null, bestD = -1;
  for (let i = 0; i < 12; i++) {
    const x = a.x + margin + g.rand() * (a.w - margin * 2);
    const y = a.y + margin + g.rand() * (a.h - margin * 2);
    const d = Math.hypot(x - g.player.x, y - g.player.y);
    if (d >= minDist) return { x, y };
    if (d > bestD) { bestD = d; best = { x, y }; }
  }
  return best;
}

/**
 * A spot `dist` from the player on the way to the middle of the arena (to the right when the player stands
 * in the middle), kept `margin` inside the edges: where a window puts the first thing to loop, in plain sight.
 */
export function nearSpot(g, dist = 200, margin = 90) {
  const a = g.arena, p = g.player;
  let dx = a.x + a.w / 2 - p.x, dy = a.y + a.h / 2 - p.y;
  if (Math.hypot(dx, dy) < dist) { dx = p.x < a.x + a.w / 2 ? 1 : -1; dy = 0.35; }
  const d = Math.hypot(dx, dy);
  return {
    x: Math.max(a.x + margin, Math.min(a.x + a.w - margin, p.x + dx / d * dist)),
    y: Math.max(a.y + margin, Math.min(a.y + a.h - margin, p.y + dy / d * dist)),
  };
}

function edgeSpot(g) {
  const a = g.arena;
  const side = Math.floor(g.rand() * 4);
  const u = g.rand();
  if (side === 0) return { x: a.x + u * a.w, y: a.y + 4 };
  if (side === 1) return { x: a.x + a.w - 4, y: a.y + u * a.h };
  if (side === 2) return { x: a.x + u * a.w, y: a.y + a.h - 4 };
  return { x: a.x + 4, y: a.y + u * a.h };
}

function outOfArena(e, g, pad = 40) {
  const a = g.arena;
  return e.x < a.x - pad || e.x > a.x + a.w + pad || e.y < a.y - pad || e.y > a.y + a.h + pad;
}

function moveBullet(e, g, dt) {
  e.x += e.vx * dt;
  e.y += e.vy * dt;
  if (outOfArena(e, g)) e.dead = true;
}

// ---------------------------------------------------------------- kinds
// r: radius · harm: touching the player costs ink · cuts: touching the trail cuts it ('rect' = by its box)
// capture: 'centre' | 'whole' | null · value: score units (×100) · rip: rip-gauge units · dashKill: a dash
// through it cuts it · bullet: removed by the eye layer / erased by the eraser tool · ui: a weapon on the canvas
export const KINDS = {
  // ---- TXT.EXE
  // Lines of text are safe fodder: the first window teaches the loop on things that do not fight back.
  textline: {
    r: 10, harm: false, cuts: false, capture: 'centre', value: 0.5, rip: 0.5,
    init(e, g) { e.w = 120 + g.rand() * 160; e.h = 20; e.text = TXT_WORDS[Math.floor(g.rand() * TXT_WORDS.length)]; },
    update(e, g, dt) {
      e.y -= g.WT.LINE_RISE * dt;
      if (e.y + e.h / 2 < g.arena.y) e.dead = true;
    },
  },
  caret: {
    r: 11, harm: true, cuts: true, capture: 'centre', value: 1, rip: 1, dashKill: true,
    init(e, g) { e.vx = (g.rand() < 0.5 ? -1 : 1) * g.WT.CARET_SPEED; e.fireIn = 1 + g.rand() * g.WT.CARET_FIRE_S; },
    update(e, g, dt) {
      const a = g.arena;
      e.x += e.vx * dt;
      if (e.x < a.x + 20 || e.x > a.x + a.w - 20) { e.vx = -e.vx; e.x = Math.max(a.x + 20, Math.min(a.x + a.w - 20, e.x)); }
      e.y += Math.sin(e.t * 1.3 + e.id) * 14 * dt;
      e.fireIn -= dt;
      if (e.fireIn <= 0) {
        e.fireIn = g.WT.CARET_FIRE_S;
        const v = towardPlayer(e, g, g.WT.GLYPH_SPEED);
        g.spawn('glyph', e.x, e.y, { vx: v.vx, vy: v.vy });
      }
    },
  },
  glyph: {
    r: 6, harm: true, cuts: true, capture: 'centre', value: 0.25, rip: 0.25, dashKill: true, bullet: true,
    init(e, g) { e.ch = 'x#@%&*'[Math.floor(g.rand() * 6)]; },
    update: moveBullet,
  },
  scrollthumb: {
    r: 24, ui: true, capture: 'centre', value: 2, rip: 1,
    update(e, g, dt) {
      const a = g.arena;
      e.x = a.x + a.w - 34;
      e.y = a.y + a.h * 0.5 + Math.sin(e.t * 0.7) * a.h * 0.32;
    },
    onCapture(e, g) {
      // Scroll the page: every line of text and every flying glyph goes with it.
      // Each one counts as cut (score and rip gauge), so the scrollbar is a weapon, not a reset.
      let n = 0;
      for (const o of g.entities) {
        if (o.dead || (o.kind !== 'textline' && o.kind !== 'glyph')) continue;
        g._kill(o, 'scroll');
        n++;
      }
      g.weapon(COPY.weapon.scrollthumb, e.x, e.y, { cleared: n });
      g.timers.scrollAt = g.windowTime + g.WT.SCROLL_RESPAWN_S;
    },
  },
  findbox: {
    r: 30, ui: true, exit: true, capture: 'centre', value: 5, rip: 0,
    update: exitDrift,
  },

  // ---- PAINT.EXE
  // Swarmers follow the player, so they would walk along the trail all the time: their bodies hurt but do
  // not cut. Cutting is for bullets, carets, the boss and its rub.
  pixel: {
    r: 9, harm: true, cuts: false, capture: 'centre', value: 1, rip: 1, dashKill: true,
    init(e, g) {
      e.color = ['ink', 'vermilion', 'cobalt', 'ochre'][Math.floor(g.rand() * 4)]; e.wob = g.rand() * 6;
      // No draw is taken where nothing flanks, so Normal and Easy keep the spawns they had.
      const F = g.WT.FLANK;
      if (F?.SHARE > 0 && g.rand() < F.SHARE) e.flank = g.rand() < 0.5 ? -1 : 1;
    },
    update(e, g, dt) {
      const sp = Math.min(g.WT.PIXEL_SPEED_MAX, g.WT.PIXEL_SPEED + g.windowTime * 0.5);
      const v = towardPlayer(e, g, sp), F = g.WT.FLANK;
      // Hard: a flanker heads for a point beside the player's path and turns in only when it gets there,
      // so a wide circle no longer gathers the whole group behind the player.
      if (e.flank && v.d > F.NEAR) {
        const p = g.player;
        const tx = p.x - p.dirY * e.flank * F.OFFSET - e.x, ty = p.y + p.dirX * e.flank * F.OFFSET - e.y;
        const td = Math.hypot(tx, ty);
        if (td > F.NEAR) { v.vx = tx / td * sp; v.vy = ty / td * sp; } else e.flank = 0;
      }
      e.x += (v.vx + Math.sin(e.t * 3 + e.wob) * 30) * dt;
      e.y += (v.vy + Math.cos(e.t * 3 + e.wob) * 30) * dt;
    },
  },
  brush: {
    r: 16, harm: true, cuts: false, capture: 'centre', value: 2, rip: 2,
    init(e, g) { e.fireIn = 1.5; e.home = { x: e.x, y: e.y }; e.color = ['vermilion', 'cobalt', 'ochre'][Math.floor(g.rand() * 3)]; },
    update(e, g, dt) {
      const a = g.arena;
      e.home.x += (g.player.x - e.home.x) * 0.08 * dt;
      e.home.y += (g.player.y - e.home.y) * 0.08 * dt;
      if (e.lessonBrace > 0) e.lessonBrace -= dt;
      else {
        e.x = Math.max(a.x + 30, Math.min(a.x + a.w - 30, e.home.x + Math.cos(e.t * 0.9) * 120));
        e.y = Math.max(a.y + 30, Math.min(a.y + a.h - 30, e.home.y + Math.sin(e.t * 1.3) * 80));
      }
      if (g.inkRoom && updateInkLesson(g, e, dt)) return;
      e.fireIn -= dt;
      if (e.fireIn <= 0) {
        e.fireIn = g.WT.BRUSH_FIRE_S;
        if (g.buffs.eye > 0) return;
        const base = Math.atan2(g.player.y - e.y, g.player.x - e.x);
        const n = g.WT.PAINT_FAN;
        const before = g.entities.length;
        for (let i = 0; i < n; i++) {
          const ang = base + (i - (n - 1) / 2) * 0.22;
          g.spawn('paint', e.x, e.y, { vx: Math.cos(ang) * g.WT.PAINT_SPEED, vy: Math.sin(ang) * g.WT.PAINT_SPEED, color: e.color, ...(g.inkRoom ? { inkSource: e.id } : {}) });
        }
        if (g.entities.length > before) g.emit('paintFan', { x: e.x, y: e.y, angle: base, color: e.color });
      }
    },
  },
  paint: {
    r: 5, harm: true, cuts: true, capture: 'centre', value: 0.25, rip: 0.25, dashKill: true, bullet: true,
    update: moveBullet,
  },
  // `g.toolBoost` is above 1 only while a loop that also held enemies is being resolved (PAINT.TOOL_COMBO).
  tool_eraser: uiTool(COPY.weapon.tool_eraser, (g) => { g.buffs.eraser = g.WT.ERASER_S * g.toolBoost; }),
  layer_eye: uiTool(COPY.weapon.layer_eye, (g) => {
    g.buffs.eye = g.WT.EYE_S * g.toolBoost;
    clearBullets(g);
  }),
  layer_lock: uiTool(COPY.weapon.layer_lock, (g) => { g.buffs.freeze = Math.max(g.buffs.freeze, g.WT.LOCK_S * g.toolBoost); }),
  new3d: {
    r: 30, ui: true, exit: true, capture: 'centre', value: 5, rip: 0,
    update: exitDrift,
  },

  // ---- VIEWPORT
  cube: {
    r: 14, harm: true, cuts: false, capture: 'centre', value: 1, rip: 0, dashKill: true,
    init(e, g) { e.hopIn = g.rand() * 0.6; e.z = 0; },
    update(e, g, dt) {
      e.hopIn -= dt;
      if (e.hopIn <= 0) {
        e.hopIn = 0.7;
        const v = towardPlayer(e, g, g.WT.CUBE_SPEED * 2.2);
        e.vx = v.vx; e.vy = v.vy; e.hop = 0.45;
      }
      if (e.hop > 0) {
        e.hop -= dt;
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        e.z = Math.sin(Math.max(0, e.hop) / 0.45 * Math.PI) * 18;
      } else e.z = 0;
    },
  },
  crumb: {
    r: 6, harm: true, cuts: true, capture: 'centre', value: 0.25, rip: 0, dashKill: true, bullet: true,
    update: moveBullet,
  },
  extrude: {
    r: 26, ui: true, capture: 'centre', value: 3, rip: 0,
    onCapture(e, g) {
      g.weapon(COPY.weapon.extrude, e.x, e.y);
      const b = g.boss, w = g.WT;
      if (b && !b.dead) {
        const evade = b.hp <= w.PHASE_TWO_HP && !b.stun && !b.recovery && !b.exposed && !b.locked;
        const pl = { x: b.x, y: b.y, t: 0, delay: w.PILLAR_DELAY_S, r: w.PILLAR_R, track: !evade };
        if (evade) {
          pl.delay = w.EVADE_WARN_S + w.EVADE_MOVE_S;
          b.evade = evadeTarget(g, b);
          b.tele = null;
        }
        b.locked = false;
        g.pillars.push(pl);
      }
      g.timers.extrudeAt = g.windowTime + g.WT.EXTRUDE_RESPAWN_S;
    },
  },
  gizmo: {
    r: 26, ui: true, capture: 'centre', value: 3, rip: 0,
    onCapture(e, g) {
      g.weapon(COPY.weapon.gizmo, e.x, e.y);
      const b = g.boss;
      if (b) {
        b.stun = Math.max(b.stun, g.WT.GIZMO_STUN_S);
        b.tele = null;
        if (b.hp <= g.WT.PHASE_TWO_HP) {
          // A late lock can still redirect the incoming pillar. Both tool
          // orders in a single loop spend exactly one lock.
          const pending = g.pillars.find(pl => !pl.struck);
          if (pending) pending.track = true;
          b.evade = null;
          b.locked = !pending;
        }
      }
      g.buffs.freeze = Math.max(g.buffs.freeze, g.WT.GIZMO_STUN_S);
      g.timers.gizmoAt = g.windowTime + (b && b.hp <= g.WT.PHASE_TWO_HP ? g.WT.PHASE_TWO_GIZMO_S : g.WT.GIZMO_RESPAWN_S);
    },
  },
  boss: {
    r: 64, harm: true, cuts: true, capture: 'whole', value: 0, rip: 0, boss: true,
    update: bossUpdate,
    onCapture(e, g) { g.damageBoss(1, 'lasso'); },
  },
};

function uiTool(label, apply) {
  return {
    r: 22, ui: true, tool: true, capture: 'centre', value: 2, rip: 1.5,
    update(e, g) { if (e.t > g.WT.TOOL_LIFE_S) e.dead = true; },
    onCapture(e, g) { apply(g); g.weapon(label, e.x, e.y); },
  };
}

function clearBullets(g) {
  for (const o of g.entities) {
    if (o.dead || !KINDS[o.kind].bullet) continue;
    o.dead = true;
    g._scrap(o, 'eye');
  }
}

/** A way out nobody takes grows and comes to the player, so a window never becomes a wall. */
function exitDrift(e, g, dt) {
  if (e.t < g.T.EXIT_NUDGE_S) return;
  e.r = Math.min(46, e.r + 4 * dt);
  const dx = g.player.x - e.x, dy = g.player.y - e.y;
  const d = Math.hypot(dx, dy);
  if (d > 140) { e.x += dx / d * g.T.EXIT_DRIFT * dt; e.y += dy / d * g.T.EXIT_DRIFT * dt; }
}

// Choose the in-bounds landing point farthest from the player. No random
// draws: the warning stays fixed even if the player changes direction.
function evadeTarget(g, b) {
  const a = g.arena, r = b.r, d = g.WT.EVADE_DISTANCE;
  let best = null, farthest = -1;
  for (let i = 0; i < 8; i++) {
    const x = b.x + d * Math.cos(i * Math.PI / 4);
    const y = b.y + d * Math.sin(i * Math.PI / 4);
    if (x < a.x + r || x > a.x + a.w - r || y < a.y + r || y > a.y + a.h - r) continue;
    const dist = Math.hypot(x - g.player.x, y - g.player.y);
    if (dist > farthest) { best = { x, y }; farthest = dist; }
  }
  return best;
}

function bossUpdate(e, g, dt) {
  const W = g.WT;
  e.hitCd = Math.max(0, (e.hitCd || 0) - dt);
  if (e.stun > 0) { e.stun = Math.max(0, e.stun - dt); e.tele = null; return; }
  if (e.evade) return; // motion uses the pillar clock
  if (e.recovery > 0) { e.recovery = Math.max(0, e.recovery - dt); return; }
  // Keep a distance from the player and drift round them.
  const dx = g.player.x - e.x, dy = g.player.y - e.y;
  const d = Math.hypot(dx, dy) || 1;
  const want = d - W.BOSS_KEEP;
  const sp = W.BOSS_SPEED * (e.hp <= 1 ? 1.4 : 1);
  e.x += (dx / d * Math.sign(want) * Math.min(1, Math.abs(want) / 60) + -dy / d * 0.5) * sp * dt;
  e.y += (dy / d * Math.sign(want) * Math.min(1, Math.abs(want) / 60) + dx / d * 0.5) * sp * dt;
  const a = g.arena;
  e.x = Math.max(a.x + e.r, Math.min(a.x + a.w - e.r, e.x));
  e.y = Math.max(a.y + e.r, Math.min(a.y + a.h - e.r, e.y));

  if (e.tele) {
    e.tele.t += dt;
    if (e.tele.t >= W.TELEGRAPH_S) {
      const tl = e.tele;
      e.tele = null;
      if (e.hp <= W.PHASE_TWO_HP) e.recovery = W.RECOVERY_S;
      if (tl.type === 'rub') {
        g.hazards.push({ type: 'band', x1: tl.x1, y1: tl.y1, x2: tl.x2, y2: tl.y2, w: W.RUB_W, t: 0, life: W.RUB_ACTIVE_S });
        g.emit('rub', { x1: tl.x1, y1: tl.y1, x2: tl.x2, y2: tl.y2 });
      } else if (tl.type === 'crumbs') {
        const n = W.CRUMBS + (e.hp <= 1 ? 4 : 0);
        for (let i = 0; i < n; i++) {
          const ang = (i / n) * Math.PI * 2 + e.t;
          g.spawn('crumb', e.x, e.y, { vx: Math.cos(ang) * W.CRUMB_SPEED, vy: Math.sin(ang) * W.CRUMB_SPEED });
        }
        g.emit('crumbs', { x: e.x, y: e.y });
      } else if (tl.type === 'summon') {
        for (let i = 0; i < 3; i++) g.spawn('cube', e.x + (i - 1) * 50, e.y + 40);
        g.emit('summon', { x: e.x, y: e.y });
      }
    }
    return;
  }
  e.attackIn = (e.attackIn ?? 1.5) - dt;
  if (e.attackIn > 0) return;
  e.attackIn = W.BOSS_ATTACK_S * (e.hp <= 1 ? 0.75 : 1);
  const roll = g.rand();
  const type = roll < 0.45 ? 'rub' : roll < 0.8 ? 'crumbs' : 'summon';
  const ang = Math.atan2(g.player.y - e.y, g.player.x - e.x);
  const tl = { type, t: 0, x1: e.x, y1: e.y, x2: e.x + Math.cos(ang) * W.RUB_LEN, y2: e.y + Math.sin(ang) * W.RUB_LEN };
  e.tele = tl;
  g.emit('telegraph', { attack: type, x: e.x, y: e.y });
}

// ---------------------------------------------------------------- windows
const PAINT_TOOLS = ['tool_eraser', 'layer_eye', 'layer_lock'];

/** `toolSpawn` lets a level with GUIDE.TOOL_NOTICE say that a tool has arrived. */
function spawnTool(g, kind, at) {
  const e = g.spawn(kind, at.x, at.y);
  g.emit('toolSpawn', { kind, x: e.x, y: e.y });
  return e;
}

export const WINDOWS = {
  txt: {
    key: 'TXT', ...COPY.windows.txt, exitKind: 'findbox', view: 'flat',
    enter(g) {
      const W = g.WT;
      g.timers = { line: 0.3, caret: W.CARET_FIRST_S, scrollAt: W.SCROLL_AT_S };
      for (let i = 0; i < 3; i++) {
        const y = g.arena.y + 140 + i * 150;
        const x = g.arena.x + 260 + g.rand() * 700;
        // The middle line starts next to the player: the first thing to loop is one short circle away.
        if (i === 1 && W.STARTER_LINE !== false) Object.assign(g.spawn('textline', g.player.x + 170, g.player.y + 36), { w: 150, text: COPY.starterLine, starter: true });
        else g.spawn('textline', x, y);
      }
      // A route room (ROUTE.ROOMS) can open with cursors already in: they are not the lesson's first cursor.
      for (let i = 0; i < (W.OPEN_CARETS ?? 0); i++) { const p = farSpot(g, 300); g.spawn('caret', p.x, p.y); g.timers.introduced = true; }
    },
    update(g, dt) {
      const W = g.WT, tm = g.timers;
      tm.line -= dt;
      if (tm.line <= 0) {
        tm.line = W.LINE_EVERY_S;
        g.spawn('textline', g.arena.x + 200 + g.rand() * (g.arena.w - 460), g.arena.y + g.arena.h + 4);
      }
      // One extra attempt, never an extension after enemies have started spawning.
      const retry = g.stats.emptyLoops || g.stats.trailFades;
      const grace = !tm.introduced && !g.stats.captures &&
        g.windowTime < W.CARET_GRACE_S + (retry ? W.CARET_RETRY_S : 0);
      if (!grace) tm.caret -= dt;
      const carets = g.count('caret');
      const cap = Math.min(W.CARET_MAX, 1 + Math.floor(g.windowTime / 12));
      if (tm.caret <= 0 && carets < cap) {
        tm.caret = W.CARET_EVERY_S;
        const p = farSpot(g, 300);
        g.spawn('caret', p.x, p.y);
        if (!tm.introduced) {
          tm.introduced = true;
          g.emit('firstCaret');
        }
      }
      if (g.windowTime >= tm.scrollAt && !g.count('scrollthumb')) {
        tm.scrollAt = Infinity;
        g.spawn('scrollthumb', g.arena.x + g.arena.w - 34, g.arena.y + g.arena.h / 2);
      }
    },
  },
  paint: {
    openExit(g, exit) {
      const w = g.WT, a = g.arena;
      clearBullets(g);
      g.player.invuln = Math.max(g.player.invuln, w.EXIT_GUARD_S);
      g.timers.pixel = Math.max(g.timers.pixel, w.EXIT_PIXEL_S);
      g.timers.brush = Math.max(g.timers.brush, w.EXIT_BRUSH_S);
      for (const e of g.entities) {
        if (e.dead) continue;
        if (e.kind === 'brush') e.fireIn = Math.max(e.fireIn, w.EXIT_BRUSH_S);
        if (e.kind !== 'pixel') continue;
        const dx = e.x - exit.x, dy = e.y - exit.y;
        if (Math.hypot(dx, dy) >= w.EXIT_SPACE) continue;
        const angle = Math.atan2(dy, dx);
        // Reflect near a wall so the full escape radius stays inside the canvas.
        const push = (v, delta, low, high) =>
          v + (v + delta < low || v + delta > high ? -delta : delta);
        e.x = push(exit.x, w.EXIT_SPACE * Math.cos(angle), a.x + e.r, a.x + a.w - e.r);
        e.y = push(exit.y, w.EXIT_SPACE * Math.sin(angle), a.y + e.r, a.y + a.h - e.r);
      }
    },
    key: 'PAINT', ...COPY.windows.paint, exitKind: 'new3d', view: 'flat',
    enter(g) {
      const W = g.WT;
      g.timers = { pixel: W.PIXEL_EVERY_S, brush: W.BRUSH_EVERY_S, tool: W.TOOL_FIRST_S, toolIx: W.OPEN_TOOLS };
      // The canvas is already in use when the player tears in: swarms standing about, a brush, and the
      // first tools to loop. All of it starts well away from the player.
      for (let i = 0; i < W.OPEN_SWARMS; i++) {
        const p = farSpot(g, W.OPEN_KEEP, 60);
        for (let k = 0; k < W.PIXEL_GROUP[0]; k++) g.spawn('pixel', p.x + (g.rand() - 0.5) * 60, p.y + (g.rand() - 0.5) * 60);
      }
      for (let i = 0; i < W.OPEN_BRUSHES; i++) {
        const p = farSpot(g, 360);
        g.spawn('brush', p.x, p.y).fireIn = W.BRUSH_FIRE_S; // not a fan in the face in the first second
      }
      const tools = [], kinds = W.TOOLS ?? PAINT_TOOLS; // a route room names its own tools (ROUTE.ROOMS)
      for (let i = 0; i < W.OPEN_TOOLS; i++) {
        // Apart from each other: each tool has a line of help under it, and two lines must not overlap.
        let p = farSpot(g, 240, 90);
        for (let n = 0; n < 8 && tools.some(o => Math.abs(o.x - p.x) < 330 && Math.abs(o.y - p.y) < 60); n++) p = farSpot(g, 240, 90);
        tools.push(spawnTool(g, kinds[i % kinds.length], p));
      }
      enterInkRoom(g);
    },
    update(g, dt) {
      const W = g.WT, tm = g.timers;
      tm.pixel -= dt;
      if (tm.pixel <= 0) {
        tm.pixel = g.windowTime >= W.STRONG_ASSIST_S && !g.exitSpawned
          ? W.PIXEL_EVERY_S : Math.max(1.2, W.PIXEL_EVERY_S - g.windowTime * 0.012);
        const room = W.PIXEL_MAX - g.count('pixel');
        if (room > 0) {
          const [lo, hi] = W.PIXEL_GROUP;
          const n = Math.min(room, lo + Math.floor(g.rand() * (hi - lo + 1)));
          const p = edgeSpot(g);
          for (let i = 0; i < n; i++) g.spawn('pixel', p.x + (g.rand() - 0.5) * 60, p.y + (g.rand() - 0.5) * 60);
        }
      }
      tm.brush -= dt;
      if (tm.brush <= 0) {
        tm.brush = W.BRUSH_EVERY_S;
        if (g.count('brush') < W.BRUSH_MAX) { const p = farSpot(g, 320); g.spawn('brush', p.x, p.y); }
      }
      tm.tool -= dt;
      if (tm.tool <= 0) {
        tm.tool = W.TOOL_EVERY_S;
        const p = farSpot(g, 220, 90);
        const kinds = W.TOOLS ?? PAINT_TOOLS;
        spawnTool(g, kinds[tm.toolIx++ % kinds.length], p);
      }
    },
  },
  viewport: {
    key: 'VIEWPORT', ...COPY.windows.viewport, exitKind: null, view: 'viewport',
    enter(g) {
      const W = g.WT, a = g.arena;
      // BOSS_AT_S and CUBES_ALONE are set by route rooms only (ROUTE.ROOMS): cubes with no Eraser yet.
      g.timers = { cube: W.CUBE_EVERY_S, extrudeAt: Infinity, gizmoAt: W.GIZMO_AT_S, bossAt: W.BOSS_AT_S ?? 1.0 };
      // The Extrude button is there before the Eraser is, a short walk from the player: the header says to
      // loop it, so it has to be the first thing seen. Kept clear of where the boss comes in (top centre).
      const p = nearSpot(g, W.OPEN_EXTRUDE_DIST);
      if (Math.hypot(p.x - (a.x + a.w / 2), p.y - (a.y + 120)) < 240) p.y = Math.min(a.y + a.h - 90, a.y + 120 + 240);
      g.spawn('extrude', p.x, p.y);
      for (let i = 0; i < W.OPEN_CUBES; i++) { const c = farSpot(g, W.OPEN_KEEP, 60); g.spawn('cube', c.x, c.y); }
    },
    update(g, dt) {
      const W = g.WT, tm = g.timers;
      if (!g.boss && tm.bossAt !== Infinity && g.windowTime >= tm.bossAt) {
        tm.bossAt = Infinity;
        const b = g.spawn('boss', g.arena.x + g.arena.w / 2, g.arena.y + 120, { hp: W.BOSS_HP, maxHp: W.BOSS_HP, stun: 0 });
        b.r = W.BOSS_R;
        g.boss = b;
        g.emit('bossIn', { x: b.x, y: b.y });
      }
      if ((!g.boss || g.boss.dead) && !W.CUBES_ALONE) return;
      tm.cube -= dt;
      if (tm.cube <= 0) {
        tm.cube = W.CUBE_EVERY_S;
        if (g.count('cube') < W.CUBE_MAX) { const p = edgeSpot(g); g.spawn('cube', p.x, p.y); }
      }
      if (g.windowTime >= tm.extrudeAt && !g.count('extrude') && !g.pillars.length) {
        tm.extrudeAt = Infinity;
        const p = farSpot(g, 200, 90);
        g.spawn('extrude', p.x, p.y);
      }
      if (g.windowTime >= tm.gizmoAt && !g.count('gizmo')) {
        tm.gizmoAt = Infinity;
        const p = farSpot(g, 220, 90);
        g.spawn('gizmo', p.x, p.y);
      }
    },
  },
};

export const WINDOW_ORDER = ['txt', 'paint', 'viewport'];
