// v2.0 renderer: one Canvas2D, three program windows. Everything the core simulates lives on a flat board;
// the VIEWPORT window only tilts the camera (camera.js). Icons are drawn in code for now and keyed by name
// (SPRITES below) so Duri's pixel assets can replace them one by one.

import { PALETTE, clamp } from '../rng.js';
import { ParticlePool } from '../particles.js';
import { BoardCamera } from './camera.js';
import { KINDS, WINDOW_ORDER, WINDOWS } from './windows.js';
import { SpriteSet, spriteKey } from './sprites.js';
import { foldGeometry, foldAxis } from './fold.js';
import { editStatus } from './edit-status.js';
import { COPY } from './copy.js';
import { stampsFor, tipWindow, windowTimes } from './summary.js';
import { BgSet } from './bg.js';
import { ModelSet } from './models.js';
import { ModelLayer } from './layer3d.js';

const MONO = '700 14px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const FRAME = { x: 24, y: 18, w: 1232, h: 686 };
const TITLE_H = 30;
const MENU_H = 24;

const THEME = {
  txt: { page: '#FBF8F1', chrome: '#E9E3D5', title: '#141414', accent: PALETTE.cobalt },
  paint: { page: '#F7F4EE', chrome: '#E4DCC8', title: '#141414', accent: PALETTE.vermilion },
  viewport: { page: '#2B2B2E', chrome: '#3A3A3F', title: '#ECE7DC', accent: PALETTE.ochre },
};

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class Renderer {
  constructor(canvas, game, { reducedMotion = false } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.g = game;
    this.reducedMotion = reducedMotion;
    this.particles = new ParticlePool(400);
    this.cam = new BoardCamera(game.arena);
    this.sprites = new SpriteSet(); // pixel art by kind; empty until main.js loads the list
    this.bg = new BgSet(); // window background photos; empty until main.js loads the list
    this.models = new ModelSet(); // GLB models by kind; empty until main.js loads the list
    this.layer3d = new ModelLayer(canvas.width, canvas.height); // draws them in VIEWPORT; off until main.js starts it
    this.flashes = []; // cut loops filling with ink
    this.banners = []; // big centre words (CUT ×5, SCROLL, …)
    this.ring = []; // telegraph rings etc.
    this.rip = null;
    this.tiltT = 0;
    this.clock = 0;
    this.ripSnap = document.createElement('canvas');
    this.ripSnap.width = canvas.width;
    this.ripSnap.height = canvas.height;
  }

  // ------------------------------------------------------------ events → visual fx
  consume(events) {
    const P = (x, y, h = 0) => this.cam.project(x, y, h);
    for (const e of events) {
      switch (e.type) {
        case 'cut': {
          this.flashes.push({ loop: e.loop, t: 0, n: e.n });
          const c = P(e.x, e.y);
          const label = COPY.banner.cut(e.n);
          this.banners.push({ text: e.closeCall ? `${label}  ${COPY.banner.closeCall}` : label, x: c.x, y: c.y, t: 0, big: e.n >= 3 || e.closeCall });
          if (e.combo > 1) this.particles.floatText(c.x, c.y + 30, COPY.banner.combo(e.combo), 'cobalt', 0.9);
          break;
        }
        case 'emptyLoop': {
          this.flashes.push({ loop: e.loop, t: 0, n: 0 });
          let cx = 0, cy = 0;
          for (const q of e.loop) { cx += q.x / e.loop.length; cy += q.y / e.loop.length; }
          const c = P(cx, cy);
          this.particles.floatText(c.x, c.y, COPY.guide.empty, 'pencil', 0.8);
          break;
        }
        case 'scrap': {
          const c = P(e.x, e.y);
          const col = e.kind === 'paint' || e.kind === 'pixel' ? ['vermilion', 'cobalt', 'ochre'][(e.x | 0) % 3] : 'ink';
          this.particles.burst(c.x, c.y, e.by === 'lasso' ? 12 : 7, col, 200, 'scrap', 0.55);
          break;
        }
        case 'blast': {
          const c = P(e.x, e.y);
          this.particles.ring(c.x, c.y, e.r * this.cam.project(e.x, e.y).s, 'vermilion', 0.5);
          this.particles.burst(c.x, c.y, 30, 'vermilion', 340, 'dot', 0.6);
          this.banners.push({ text: COPY.banner.blast, x: c.x, y: c.y - 46, t: 0, big: true });
          break;
        }
        case 'graze': {
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, 4, 'ochre', 90, 'dot', 0.3);
          this.particles.floatText(c.x, c.y - 10, COPY.guide.graze, 'ochre', 0.5);
          break;
        }
        case 'hit': {
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, 16, 'vermilion', 220, 'dot', 0.5);
          this.hitFlash = 0.18;
          break;
        }
        case 'trailCut': {
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, 5, 'pencil', 120, 'dot', 0.3);
          break;
        }
        case 'dash': this.dashGhost = { x: e.x, y: e.y, t: 0 }; break;
        case 'weapon': {
          const c = P(e.x, e.y);
          this.banners.push({ text: e.name, x: c.x, y: c.y - 40, t: 0, big: true, color: THEME[this.g.windowName].accent });
          this.particles.ring(c.x, c.y, 90, 'cobalt', 0.5);
          break;
        }
        case 'clipboard':
        case 'foldStart':
        case 'foldDone':
        case 'wallErase':
        case 'foldExtrude':
        case 'comboHit': {
          const c=P(e.x,e.y);
          const color=e.type==='wallErase'?'vermilion':'cobalt';
          this.banners.push({text:COPY.banner[e.type],x:c.x,y:c.y-42,t:0,big:e.type==='foldExtrude'});
          if(!this.reducedMotion) this.particles.burst(c.x,c.y,12,color,170,'scrap',0.45);
          break;
        }
        case 'wallBlock': {
          const c=P(e.x,e.y);
          if(!this.reducedMotion) this.particles.burst(c.x,c.y,5,'cobalt',100,'dot',0.25);
          break;
        }
        case 'exitSpawn': {
          const c = P(e.x, e.y);
          this.particles.ring(c.x, c.y, 120, 'vermilion', 0.8);
          // Above the exit; under it (below its hint) when the exit sits at the top edge, so neither hides the other.
          const top = c.y - 56 < this.g.arena.y + 44;
          this.banners.push({ text: COPY.banner.exitOpen(e.label), x: c.x, y: top ? c.y + 112 : c.y - 56, t: 0, big: true, color: PALETTE.vermilion });
          break;
        }
        case 'ripStart':
          this.rip = { t: 0, x: e.x, to: e.to };
          this.ripSnap.getContext('2d').drawImage(this.canvas, 0, 0);
          break;
        case 'window':
          this.tiltT = 0;
          this.guideTarget = null;
          this.flashes = [];
          break;
        case 'pillar': this.particles.burst(P(e.x, e.y).x, P(e.x, e.y).y, 26, 'ink', 260, 'scrap', 0.7); break;
        case 'bossHit': {
          const c = P(e.x, e.y, 40);
          this.banners.push({ text: e.hp > 0 ? COPY.banner.bossHit(e.hp) : COPY.banner.bossDown, x: c.x, y: c.y - 60, t: 0, big: true, color: PALETTE.vermilion });
          break;
        }
        case 'bossDown': {
          const c = P(e.x, e.y, 30);
          this.particles.burst(c.x, c.y, 60, 'vermilion', 420, 'scrap', 1.0);
          break;
        }
        default: break;
      }
    }
  }

  // ------------------------------------------------------------ frame
  draw(dt, view = {}) {
    const g = this.g, ctx = this.ctx;
    this.clock += dt;
    this.particles.update(dt);
    const w = g.window;
    if (w.view === 'viewport') this.tiltT = Math.min(1, this.tiltT + dt / 1.2);
    const ease = this.tiltT * this.tiltT * (3 - 2 * this.tiltT);
    this.cam.setTilt(w.view === 'viewport' ? ease : 0);
    if (w.view === 'viewport') this.layer3d.frame(this.cam);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter(f => f.t < 0.6);
    for (const b of this.banners) b.t += dt;
    this.banners = this.banners.filter(b => b.t < 1.0);
    if (this.hitFlash) this.hitFlash = Math.max(0, this.hitFlash - dt);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#D9D1BF';
    ctx.fillRect(0, 0, g.W, g.H);
    this._desk(ctx);

    if (g.mode === 'rip' && this.rip) {
      this._drawRip(ctx, dt);
      ctx.restore();
      return;
    }

    const shake = this.reducedMotion ? 0 : g.shake;
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    this._chrome(ctx);
    ctx.save();
    const a = g.arena;
    ctx.beginPath();
    ctx.rect(a.x, a.y, a.w, a.h);
    ctx.clip();
    this._page(ctx);
    this._pillars(ctx, 'under');
    this._hazards(ctx);
    this._editWalls(ctx);
    this._flashes(ctx);
    this._entities(ctx);
    this._guides(ctx);
    this._trail(ctx);
    this._player(ctx);
    this._pillars(ctx, 'over');
    this.particles.render(ctx);
    this._banners(ctx);
    ctx.restore();
    this._status(ctx);
    if (this.hitFlash) {
      ctx.fillStyle = `rgba(228, 69, 31, ${this.hitFlash * 0.9})`;
      ctx.fillRect(a.x, a.y, a.w, a.h);
    }
    ctx.restore();

    if (g.mode === 'ready') this._title(ctx, view);
    if (g.mode === 'result') this._result(ctx, view);
    if (view.paused) this._paused(ctx);
  }

  _desk(ctx) {
    // a few ghost windows behind: the programs you will tear into
    ctx.fillStyle = 'rgba(20,20,20,0.05)';
    for (let i = 0; i < 3; i++) ctx.fillRect(60 + i * 30, 40 + i * 24, 1180 - i * 60, 650 - i * 40);
  }

  _chrome(ctx) {
    const g = this.g, th = THEME[g.windowName], w = g.window;
    ctx.fillStyle = 'rgba(20,20,20,0.22)';
    ctx.fillRect(FRAME.x + 5, FRAME.y + 7, FRAME.w, FRAME.h);
    ctx.fillStyle = th.chrome;
    ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.strokeRect(FRAME.x, FRAME.y, FRAME.w, FRAME.h);
    // title bar
    ctx.fillStyle = g.windowName === 'viewport' ? '#1F1F22' : PALETTE.ink;
    ctx.fillRect(FRAME.x, FRAME.y, FRAME.w, TITLE_H);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `700 14px ${SANS}`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.fillText(w.title, FRAME.x + 14, FRAME.y + TITLE_H / 2 + 1);
    ctx.textAlign = 'right';
    ctx.font = MONO;
    ctx.fillStyle = th.accent;
    ctx.fillText(`${w.dimension}`, FRAME.x + FRAME.w - 96, FRAME.y + TITLE_H / 2 + 1);
    // _ □ ×
    for (let i = 0; i < 3; i++) {
      const bx = FRAME.x + FRAME.w - 74 + i * 24;
      ctx.strokeStyle = PALETTE.paper;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, FRAME.y + 8, 16, 14);
    }
    // menu
    ctx.textAlign = 'left';
    ctx.font = `500 13px ${SANS}`;
    ctx.fillStyle = th.title;
    let mx = FRAME.x + 14;
    for (const m of COPY.menus[g.windowName]) {
      ctx.fillText(m, mx, FRAME.y + TITLE_H + MENU_H / 2 + 1);
      mx += ctx.measureText(m).width + 22;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = g.windowName === 'viewport' ? 'rgba(236,231,220,0.55)' : 'rgba(20,20,20,0.45)';
    ctx.fillText(w.hint, FRAME.x + FRAME.w - 14, FRAME.y + TITLE_H + MENU_H / 2 + 1);
  }

  _page(ctx) {
    const g = this.g, a = g.arena, th = THEME[g.windowName];
    const bg = this.bg.get(g.windowName);
    if (bg) ctx.drawImage(bg, a.x, a.y, a.w, a.h); // photo first, code overlays on top
    else {
      ctx.fillStyle = th.page; // bg not loaded (or missing): solid colour, game never stalls
      ctx.fillRect(a.x, a.y, a.w, a.h);
    }
    if (g.windowName === 'txt') {
      ctx.fillStyle = 'rgba(42,93,176,0.06)';
      ctx.fillRect(a.x, a.y, 44, a.h);
      ctx.font = '500 12px ui-monospace, monospace';
      ctx.fillStyle = 'rgba(20,20,20,0.25)';
      ctx.textAlign = 'right';
      const off = (g.time * 24) % 28;
      for (let i = 0; i < 24; i++) ctx.fillText(String(i + 1 + Math.floor(g.time * 24 / 28)), a.x + 36, a.y + 14 + i * 28 - off);
      ctx.textAlign = 'left';
      // scrollbar track
      ctx.fillStyle = 'rgba(20,20,20,0.06)';
      ctx.fillRect(a.x + a.w - 52, a.y, 36, a.h);
    } else if (g.windowName === 'paint') {
      const s = 24;
      ctx.fillStyle = 'rgba(20,20,20,0.035)';
      for (let y = 0; y < a.h / s; y++) for (let x = (y % 2); x < a.w / s; x += 2) ctx.fillRect(a.x + x * s, a.y + y * s, s, s);
    } else {
      this._grid(ctx);
    }
  }

  _grid(ctx) {
    const a = this.g.arena, P = (x, y) => this.cam.project(x, y, 0);
    ctx.lineWidth = 1;
    const step = 60;
    for (let x = a.x; x <= a.x + a.w + 1; x += step) {
      const p0 = P(x, a.y), p1 = P(x, a.y + a.h);
      ctx.strokeStyle = 'rgba(236,231,220,0.10)';
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }
    for (let y = a.y; y <= a.y + a.h + 1; y += step) {
      const p0 = P(a.x, y), p1 = P(a.x + a.w, y);
      ctx.strokeStyle = 'rgba(236,231,220,0.10)';
      ctx.beginPath(); ctx.moveTo(p0.x, p0.y); ctx.lineTo(p1.x, p1.y); ctx.stroke();
    }
    const cx = a.x + a.w / 2, cy = a.y + a.h / 2;
    const ax0 = P(a.x, cy), ax1 = P(a.x + a.w, cy), ay0 = P(cx, a.y), ay1 = P(cx, a.y + a.h);
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(228,69,31,0.6)';
    ctx.beginPath(); ctx.moveTo(ax0.x, ax0.y); ctx.lineTo(ax1.x, ax1.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,180,60,0.6)';
    ctx.beginPath(); ctx.moveTo(ay0.x, ay0.y); ctx.lineTo(ay1.x, ay1.y); ctx.stroke();
  }

  _poly(ctx, pts, h = 0) {
    ctx.beginPath();
    pts.forEach((p, i) => {
      const s = this.cam.project(p.x, p.y, h);
      if (i) ctx.lineTo(s.x, s.y); else ctx.moveTo(s.x, s.y);
    });
  }

  _flashes(ctx) {
    const vp = this.g.windowName === 'viewport';
    for (const f of this.flashes) {
      const k = f.t / 0.6;
      this._poly(ctx, f.loop);
      ctx.closePath();
      if (f.n > 0) {
        ctx.fillStyle = vp ? `rgba(200,145,43,${0.55 * (1 - k)})` : `rgba(20,20,20,${0.5 * (1 - k)})`;
        ctx.fill();
        ctx.setLineDash([10, 6]);
        ctx.lineDashOffset = -f.t * 60;
        ctx.strokeStyle = `rgba(228,69,31,${1 - k})`;
        ctx.lineWidth = 3;
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        ctx.strokeStyle = `rgba(140,134,120,${0.8 * (1 - k)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  _trail(ctx) {
    const g = this.g, pts = g.trail.points;
    if (pts.length < 2 && !g.player) return;
    const vp = g.windowName === 'viewport';
    const life = g.trail.o.life;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let i = 1; i < pts.length; i++) {
      const a = this.cam.project(pts[i - 1].x, pts[i - 1].y), b = this.cam.project(pts[i].x, pts[i].y);
      const fade = 1 - pts[i].age / life;
      ctx.strokeStyle = vp ? `rgba(236,231,220,${0.25 + 0.75 * fade})` : `rgba(20,20,20,${0.25 + 0.75 * fade})`;
      ctx.lineWidth = 4 * Math.max(0.6, a.s);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    const tip = pts[pts.length - 1];
    if (tip) {
      const a = this.cam.project(tip.x, tip.y), b = this.cam.project(g.player.x, g.player.y);
      ctx.strokeStyle = vp ? PALETTE.paper : PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    // the start point beats when coming back to it would close a loop that counts (v1 §3.7.6)
    const start = g.trail.closableStart(g.player.x, g.player.y);
    if (start) {
      const s = this.cam.project(start.x, start.y);
      const beat = 0.5 + 0.5 * Math.sin(this.clock * 5.5);
      ctx.strokeStyle = `rgba(228,69,31,${0.5 + 0.5 * beat})`;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(s.x, s.y, (8 + beat * 6) * s.s, 0, Math.PI * 2); ctx.stroke();
    }
  }

  _player(ctx) {
    const g = this.g, p = g.player;
    if (g.mode === 'result' && !g.won) return;
    const blink = p.invuln > 0 && Math.floor(this.clock * 16) % 2 === 0;
    const vp = g.windowName === 'viewport';
    const s = this.cam.project(p.x, p.y, vp ? 10 : 0);
    if (vp) {
      const sh = this.cam.project(p.x, p.y, 0);
      ctx.fillStyle = 'rgba(0,0,0,0.35)';
      ctx.beginPath(); ctx.ellipse(sh.x, sh.y, 9 * sh.s, 4 * sh.s, 0, 0, Math.PI * 2); ctx.fill();
    }
    if (blink) return;
    const r = p.r * s.s * (p.dashT > 0 ? 1.25 : 1);
    ctx.fillStyle = vp ? PALETTE.paper : PALETTE.ink;
    ctx.beginPath(); ctx.arc(s.x, s.y, r + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath(); ctx.arc(s.x + p.dirX * 2, s.y + p.dirY * 2, r * 0.38, 0, Math.PI * 2); ctx.fill();
    if (p.dashCd <= 0) {
      ctx.strokeStyle = vp ? 'rgba(236,231,220,0.35)' : 'rgba(20,20,20,0.22)';
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, r + 7, 0, Math.PI * 2); ctx.stroke();
    }
  }

  _hazards(ctx) {
    const g = this.g;
    // boss telegraph: the band it is about to rub, filling up
    const b = g.boss;
    if (b && b.tele) {
      const k = b.tele.t / g.WT.TELEGRAPH_S;
      if (b.tele.type === 'rub') this._band(ctx, b.tele.x1, b.tele.y1, b.tele.x2, b.tele.y2, g.WT.RUB_W, `rgba(228,69,31,${0.12 + 0.2 * k})`, k);
      else {
        const s = this.cam.project(b.x, b.y);
        ctx.strokeStyle = `rgba(228,69,31,${0.3 + 0.6 * k})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(s.x, s.y, (b.r + 30 * (1 - k)) * s.s, 0, Math.PI * 2); ctx.stroke();
      }
    }
    for (const h of g.hazards) {
      if (h.type === 'band') this._band(ctx, h.x1, h.y1, h.x2, h.y2, h.w, 'rgba(244,239,228,0.85)', 1);
    }
  }

  _band(ctx, x1, y1, x2, y2, w, fill, k) {
    const dx = x2 - x1, dy = y2 - y1, l = Math.hypot(dx, dy) || 1;
    const nx = -dy / l * w / 2, ny = dx / l * w / 2;
    const ex = x1 + dx * k, ey = y1 + dy * k;
    this._poly(this.ctx, [{ x: x1 + nx, y: y1 + ny }, { x: ex + nx, y: ey + ny }, { x: ex - nx, y: ey - ny }, { x: x1 - nx, y: y1 - ny }]);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    this._poly(this.ctx, [{ x: x1 + nx, y: y1 + ny }, { x: x2 + nx, y: y2 + ny }, { x: x2 - nx, y: y2 - ny }, { x: x1 - nx, y: y1 - ny }]);
    ctx.closePath();
    ctx.strokeStyle = 'rgba(228,69,31,0.7)';
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.setLineDash([]);
  }

  _pillars(ctx, layer) {
    const g = this.g;
    for (const pl of g.pillars) {
      const base = this.cam.project(pl.x, pl.y, 0);
      if (layer === 'under' && pl.t < pl.delay) {
        const k = pl.t / pl.delay;
        ctx.strokeStyle = PALETTE.ochre;
        ctx.lineWidth = 3;
        ctx.setLineDash([6, 5]);
        ctx.beginPath(); ctx.ellipse(base.x, base.y, pl.r * base.s, pl.r * base.s * (g.windowName === 'viewport' ? 0.5 : 1), 0, 0, Math.PI * 2 * k); ctx.stroke();
        ctx.setLineDash([]);
      }
      if (layer === 'over' && pl.t >= pl.delay) {
        const k = Math.min(1, (pl.t - pl.delay) / 0.18);
        const fade = 1 - Math.max(0, (pl.t - pl.delay - 0.6) / 0.6);
        const h = 260 * k;
        const top = this.cam.project(pl.x, pl.y, h);
        const rx = pl.r * base.s * 0.8;
        ctx.globalAlpha = fade;
        ctx.fillStyle = PALETTE.ink;
        ctx.beginPath();
        ctx.moveTo(base.x - rx, base.y);
        ctx.lineTo(top.x - rx, top.y);
        ctx.lineTo(top.x + rx, top.y);
        ctx.lineTo(base.x + rx, base.y);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = PALETTE.ochre;
        ctx.beginPath(); ctx.ellipse(top.x, top.y, rx, rx * 0.4, 0, 0, Math.PI * 2); ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }

  _editWalls(ctx) {
    const g = this.g, edit = g.edit;
    if (!edit || g.windowName === 'txt') return;
    ctx.save();
    for (const w of edit.walls) {
      const pts = [[w.x-w.w/2,w.y-w.h/2],[w.x+w.w/2,w.y-w.h/2],
        [w.x+w.w/2,w.y+w.h/2],[w.x-w.w/2,w.y+w.h/2]].map(([x,y])=>this.cam.project(x,y,0));
      ctx.globalAlpha = Math.min(1,w.life);
      ctx.fillStyle = PALETTE.cobalt;
      ctx.strokeStyle = PALETTE.paper;
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(pts[0].x,pts[0].y);
      for (const p of pts.slice(1)) ctx.lineTo(p.x,p.y);
      ctx.closePath(); ctx.fill(); ctx.stroke();
      if (g.windowName === 'viewport' && w.kind === 'cube') {
        const axis = w.fold?.axis || foldAxis(w,g.arena,edit.T.FOLD_DEPTH);
        const angle = w.fold ? (this.reducedMotion ? edit.T.FOLD_ANGLE_DEG : w.fold.angle) : 0;
        const verts = foldGeometry(axis,angle).map(v=>this.cam.project(v.x,v.y,v.h));
        ctx.fillStyle = w.fold ? PALETTE.cobalt : 'rgba(90,145,220,0.2)';
        ctx.strokeStyle = PALETTE.paper;
        ctx.beginPath();ctx.moveTo(verts[0].x,verts[0].y);
        for (const v of verts.slice(1)) ctx.lineTo(v.x,v.y);
        ctx.closePath();ctx.fill();ctx.stroke();
        ctx.strokeStyle=PALETTE.vermilion;ctx.setLineDash([5,4]);
        ctx.beginPath();ctx.moveTo(verts[0].x,verts[0].y);ctx.lineTo(verts[1].x,verts[1].y);ctx.stroke();ctx.setLineDash([]);
      }
      const p = this.cam.project(w.x,w.y,0);
      ctx.fillStyle = PALETTE.paper;
      for (let i=0;i<w.hp;i++) ctx.fillRect(p.x-w.hp*4+i*8,p.y-3,5,6);
    }
    ctx.globalAlpha=1;
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.textAlign='right';
    ctx.fillStyle = g.windowName === 'viewport' ? PALETTE.paper : PALETTE.cobalt;
    const status=editStatus(g);
    ctx.fillText(status.text,g.arena.x+g.arena.w-16,g.arena.y+20);
    if(status.combo) {
      ctx.fillStyle=PALETTE.paper;
      ctx.fillText(COPY.sprite.comboArmed,g.arena.x+g.arena.w-16,g.arena.y+38);
    }
    ctx.restore();
  }

  _entities(ctx) {
    const g = this.g;
    const vp = g.windowName === 'viewport';
    const list = vp ? [...g.entities].sort((a, b) => a.y - b.y) : g.entities;
    for (const e of list) {
      if (e.dead) continue;
      const fn = SPRITES[e.kind];
      if (!fn) continue;
      const h = e.z || 0;
      if (vp && KINDS[e.kind].harm) {
        const sh = this.cam.project(e.x, e.y, 0);
        ctx.fillStyle = 'rgba(0,0,0,0.35)';
        ctx.beginPath(); ctx.ellipse(sh.x, sh.y, e.r * sh.s, e.r * sh.s * 0.45, 0, 0, Math.PI * 2); ctx.fill();
      }
      if (vp && this._model(ctx, e)) continue; // drawn in 3D; otherwise the 2D sprite below
      const s = this.cam.project(e.x, e.y, h + (vp ? e.r * 0.6 : 0));
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(s.s, s.s);
      const key = spriteKey(e, this.sprites.has);
      if (key) this._pixelSprite(ctx, e, this.sprites.get(key));
      else fn(ctx, e, this.clock, g);
      ctx.restore();
    }
  }

  /**
   * VIEWPORT only: the entity's GLB through the 3D layer, with the 2D marks that belong to it (the pulse ring
   * of a UI object, the boss's LOCKED label). False when the layer cannot draw this kind right now.
   */
  _model(ctx, e) {
    const L = this.layer3d, K = KINDS[e.kind], g = this.g, t = this.clock;
    if (!L.ready(e.kind)) return false;
    const floor = this.cam.project(e.x, e.y, 0);
    if (K.ui) {
      ctx.save();
      ctx.translate(floor.x, floor.y);
      ctx.scale(floor.s, floor.s);
      uiPulse(ctx, e, t);
      ctx.restore();
    }
    const pose = { r: e.r };
    if (K.boss) {
      // It turns a little toward the side the player is on; the hit circle does not turn with it.
      const dx = g.player.x - e.x, d = Math.hypot(dx, g.player.y - e.y) || 1;
      pose.yaw = -0.32 * dx / d;
      pose.wobble = e.stun > 0 ? Math.sin(t * 40) * 3 : 0;
      pose.flash = e.hitCd > 0 && Math.floor(t * 20) % 2 === 1;
    } else {
      pose.yaw = this.reducedMotion ? 0.6 : t * 0.9; // a floating gizmo turns slowly
    }
    if (!L.draw(ctx, e, pose)) return false;
    if (K.boss && e.stun > 0) {
      const top = this.cam.project(e.x, e.y, e.r * 1.9);
      ctx.font = `800 ${Math.round(15 * top.s)}px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 4;
      ctx.strokeStyle = '#2A2A2E';
      ctx.strokeText(COPY.sprite.bossStunned, top.x, top.y);
      ctx.fillStyle = '#8FB4F0';
      ctx.fillText(COPY.sprite.bossStunned, top.x, top.y);
    }
    return true;
  }

  /** A pixel sprite at its natural size, centred on the entity, keeping the motion of the code-drawn one. */
  _pixelSprite(ctx, e, img) {
    const K = KINDS[e.kind], t = this.clock;
    if (K.ui) uiPulse(ctx, e, t);
    if (K.exit) ctx.scale(e.r / K.r, e.r / K.r); // an exit left alone grows
    if (e.kind === 'brush') ctx.rotate(Math.sin(t * 2 + e.id) * 0.4);
    if (K.boss && e.stun > 0) ctx.translate(Math.sin(t * 40) * 3, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, -img.width / 2, -img.height / 2);
    // The PNG's caret after "EXIT" is still: hide it every other half second so the field keeps blinking.
    if (e.kind === 'findbox' && Math.floor(t * 2) % 2 === 0) {
      ctx.fillStyle = FIND_FIELD;
      ctx.fillRect(FIND_CARET.x - 1, FIND_CARET.y - 1, FIND_CARET.w + 2, FIND_CARET.h + 2);
    }
  }

  /**
   * What to do, said on the canvas next to the thing itself: the first line to loop, what each UI object does
   * the first time it shows up, and which way the exit is. Everything here reads the game and changes nothing.
   */
  _guides(ctx) {
    const g = this.g, p = g.player, a = g.arena, t = this.clock;
    if (g.mode !== 'play') return;
    const dark = g.windowName === 'viewport';
    const say = (text, x, y, color) => {
      ctx.font = '700 12px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = dark ? '#2A2A2E' : PALETTE.paper;
      const half = ctx.measureText(text).width / 2 + 6;
      x = Math.max(a.x + half, Math.min(a.x + a.w - half, x)); // a hint at the edge stays readable
      y = Math.max(a.y + 12, Math.min(a.y + a.h - 12, y));
      ctx.strokeText(text, x, y);
      ctx.fillStyle = color;
      ctx.fillText(text, x, y);
    };

    // Until the first cut: a marching ring round the nearest line of text. Catching its centre is enough,
    // so the ring is kept short (about 1.5 s of walking) however long the line is.
    if (g.windowName === 'txt' && g.stats.captures === 0) {
      const roomy = e => !e.dead && e.y > a.y + 64 && e.y < a.y + a.h - 64;
      let best = null, bd = Infinity;
      for (const e of g.entities) {
        if (e.kind !== 'textline' || !roomy(e)) continue;
        const d = Math.hypot(e.x - p.x, e.y - p.y);
        if (d < bd) { bd = d; best = e; }
      }
      // Stay on the line already marked unless another is clearly nearer: the mark must not hop about
      // while the player is walking round it.
      const cur = this.guideTarget || g.entities.find(e => e.starter);
      if (cur && roomy(cur) && g.entities.includes(cur) && Math.hypot(cur.x - p.x, cur.y - p.y) < bd + 260) best = cur;
      this.guideTarget = best;
      if (best) {
        const rx = Math.min(best.w, 170) / 2 + 38, ry = 46;
        ctx.setLineDash([10, 8]);
        ctx.lineDashOffset = -t * 40;
        ctx.strokeStyle = 'rgba(228,69,31,0.85)';
        ctx.lineWidth = 2.5;
        ctx.beginPath(); ctx.ellipse(best.x, best.y, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        say(COPY.guide.firstLoop, best.x, best.y - ry - 16, PALETTE.vermilion);
      }
    }

    let exit = null;
    for (const e of g.entities) {
      const K = KINDS[e.kind];
      if (e.dead || !K.ui) continue;
      if (K.exit) exit = e;
      const combo = e.kind==='extrude' && !!g.boss && !g.boss.dead && !!g.edit?.comboWall(e.x,e.y);
      const hint = combo ? COPY.guide.comboReady : COPY.guide.ui[e.kind];
      if ((!combo && g.usedUi.has(e.kind) && e.kind!=='paste' && e.kind!=='fold') || !hint) continue;
      const s = this.cam.project(e.x, e.y);
      say(hint, s.x, s.y + (e.r + 24) * s.s, K.exit ? PALETTE.vermilion : (dark ? '#8FB4F0' : PALETTE.cobalt));
    }

    // The way out, when it is not next to the player: a chevron on the player's side pointing at it. In
    // VIEWPORT there is no exit: until the first pillar the chevron points at the Extrude button instead.
    const firstExtrude = g.usedUi.has('extrude') ? null : g.entities.find(e=>e.kind==='extrude'&&!e.dead);
    const editGoal = g.edit && (g.entities.find(e=>e.kind==='fold'&&!e.dead) || g.entities.find(e=>e.kind==='paste'&&!e.dead));
    const comboGoal = g.edit && g.boss && !g.boss.dead && g.entities.find(e=>e.kind==='extrude'&&!e.dead&&g.edit.comboWall(e.x,e.y));
    const goal = exit || firstExtrude || comboGoal || editGoal;
    if (g.edit && g.windowName!=='txt' && !g.edit.clipboard.fragment && !editGoal && !comboGoal &&
        !g.usedUi.has('paste')) say(g.windowName==='paint'?COPY.guide.editPaint:COPY.guide.editViewport,a.x+a.w/2,a.y+38,dark?'#8FB4F0':PALETTE.cobalt);
    if (goal) {
      const from = this.cam.project(p.x, p.y), to = this.cam.project(goal.x, goal.y);
      const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy);
      if (d > (exit ? 220 : 120)) {
        const beat = 0.5 + 0.5 * Math.sin(t * 6);
        ctx.save();
        ctx.translate(from.x + dx / d * (40 + beat * 8), from.y + dy / d * (40 + beat * 8));
        ctx.rotate(Math.atan2(dy, dx));
        ctx.fillStyle = PALETTE.vermilion;
        ctx.beginPath(); ctx.moveTo(10, 0); ctx.lineTo(-6, -8); ctx.lineTo(-2, 0); ctx.lineTo(-6, 8); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
    }
  }

  _banners(ctx) {
    const a = this.g.arena;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const b of this.banners) {
      const k = b.t / 1.0;
      const pop = b.t < 0.08 ? 1 + (0.08 - b.t) * 5 : 1;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `900 ${Math.round((b.big ? 30 : 22) * pop)}px ${SANS}`;
      // A word about something at the edge (an exit in a corner) stays whole inside the canvas.
      const half = ctx.measureText(b.text).width / 2 + 8;
      const x = Math.max(a.x + half, Math.min(a.x + a.w - half, b.x));
      const y = Math.max(a.y + 26, Math.min(a.y + a.h - 20, b.y - k * 30));
      ctx.lineWidth = 5;
      ctx.strokeStyle = PALETTE.paper;
      ctx.strokeText(b.text, x, y);
      ctx.fillStyle = b.color || PALETTE.ink;
      ctx.fillText(b.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  _status(ctx) {
    const g = this.g, a = g.arena;
    const y = a.y + a.h + 12;
    const dark = g.windowName === 'viewport';
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = MONO;
    ctx.fillStyle = dark ? PALETTE.paper : PALETTE.ink;
    // ink pips
    ctx.fillText(COPY.hud.ink, a.x, y);
    for (let i = 0; i < g.T.INK_MAX; i++) {
      ctx.beginPath();
      ctx.arc(a.x + 44 + i * 18, y, 6, 0, Math.PI * 2);
      if (i < g.player.ink) { ctx.fillStyle = PALETTE.vermilion; ctx.fill(); } else { ctx.strokeStyle = dark ? PALETTE.paper : PALETTE.ink; ctx.lineWidth = 1.5; ctx.stroke(); }
    }
    ctx.fillStyle = dark ? PALETTE.paper : PALETTE.ink;
    ctx.fillText(COPY.hud.score(g.score), a.x + 120, y);
    ctx.fillText(COPY.hud.multiplier(g.multiplier), a.x + 300, y);
    // rip gauge or boss bar
    const gx = a.x + 380, gw = 300;
    if (g.window.exitKind) {
      const k = clamp(g.rip / g.WT.RIP_GOAL, 0, 1);
      const label = g.exitSpawned ? COPY.hud.exitOpen(g.window.exitLabel) : COPY.hud.tear;
      if (g.exitSpawned) ctx.fillStyle = PALETTE.vermilion;
      ctx.fillText(label, gx, y);
      const bx = gx + ctx.measureText(label).width + 12;
      ctx.strokeStyle = dark ? PALETTE.paper : PALETTE.ink;
      ctx.lineWidth = 1.5;
      ctx.strokeRect(bx, y - 6, gw - (bx - gx), 12);
      ctx.fillStyle = PALETTE.vermilion;
      ctx.fillRect(bx + 2, y - 4, (gw - (bx - gx) - 4) * k, 8);
    } else if (g.boss) {
      ctx.fillText(COPY.hud.boss, gx, y);
      const px = gx + ctx.measureText(COPY.hud.boss).width + 12;
      for (let i = 0; i < g.boss.maxHp; i++) {
        ctx.fillStyle = i < g.boss.hp ? PALETTE.vermilion : 'rgba(236,231,220,0.25)';
        ctx.fillRect(px + i * 34, y - 6, 28, 12);
      }
    }
    // buffs
    let bx = a.x + 720;
    for (const [k, label] of Object.entries(COPY.hud.buffs)) {
      if (g.buffs[k] <= 0) continue;
      ctx.fillStyle = PALETTE.cobalt;
      ctx.fillText(`${label} ${g.buffs[k].toFixed(1)}`, bx, y);
      bx += ctx.measureText(`${label} 0.0`).width + 18;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = dark ? 'rgba(236,231,220,0.6)' : 'rgba(20,20,20,0.5)';
    ctx.fillText(COPY.hud.progress(WINDOW_ORDER.indexOf(g.windowName) + 1, WINDOW_ORDER.length, formatTime(g.time)), a.x + a.w, y);
  }

  _drawRip(ctx, dt) {
    const r = this.rip;
    r.t += dt;
    const k = Math.min(1, r.t / this.g.T.RIP_S);
    const e = k * k;
    const next = WINDOWS[r.to];
    // what is behind: the next program, waiting
    ctx.fillStyle = next ? THEME[r.to].page : '#D9D1BF';
    ctx.fillRect(0, 0, this.g.W, this.g.H);
    if (next) {
      ctx.fillStyle = THEME[r.to].title === '#141414' ? PALETTE.ink : PALETTE.paper;
      ctx.font = `900 46px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = e;
      ctx.fillStyle = r.to === 'viewport' ? PALETTE.paper : PALETTE.ink;
      ctx.fillText(next.title.split('— ')[1], this.g.W / 2, this.g.H / 2 - 10);
      ctx.font = `600 18px ${SANS}`;
      ctx.fillText(COPY.rip(next), this.g.W / 2, this.g.H / 2 + 34);
      ctx.globalAlpha = 1;
    }
    // the old window torn along a jagged line through the exit, halves flying apart
    const tearX = clamp(r.x, 200, this.g.W - 200);
    const jag = (y) => tearX + Math.sin(y * 0.09) * 14 + Math.sin(y * 0.031) * 22;
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.beginPath();
      if (side < 0) { ctx.moveTo(0, 0); for (let y = 0; y <= this.g.H; y += 12) ctx.lineTo(jag(y), y); ctx.lineTo(0, this.g.H); }
      else { ctx.moveTo(this.g.W, 0); for (let y = 0; y <= this.g.H; y += 12) ctx.lineTo(jag(y), y); ctx.lineTo(this.g.W, this.g.H); }
      ctx.closePath();
      ctx.translate(side * e * 700, e * 120);
      ctx.rotate(side * e * 0.18);
      ctx.clip();
      ctx.drawImage(this.ripSnap, 0, 0);
      ctx.restore();
    }
  }

  _title(ctx, view = {}) {
    const g = this.g, T = COPY.title, cx = g.W / 2;
    ctx.fillStyle = '#F4EFE4'; // opaque: the page behind must not show a second, faint "loop around me"
    ctx.fillRect(0, 0, g.W, g.H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `900 84px ${SANS}`;
    ctx.fillText(T.name, cx, 166);
    ctx.font = `700 22px ${SANS}`;
    ctx.fillStyle = PALETTE.vermilion;
    ctx.fillText(T.tagline, cx, 234);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `600 18px ${SANS}`;
    ctx.fillText(T.route, cx, 282);
    ctx.font = MONO;
    T.controls.forEach((line, i) => ctx.fillText(line, cx, 334 + i * 24));
    this._titleDemo(ctx, cx, 470);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    if (this.reducedMotion || Math.floor(this.clock * 2) % 2 === 0) {
      ctx.font = `800 20px ${SANS}`;
      ctx.fillText(T.start, cx, 584);
    }
    ctx.font = MONO;
    ctx.fillStyle = 'rgba(20,20,20,0.5)';
    ctx.fillText(T.keys, cx, 624);
    if (view.best > 0) {
      ctx.fillStyle = PALETTE.cobalt;
      ctx.fillText(T.best(view.best), cx, 656);
    }
  }

  /**
   * The whole game in three seconds, on a loop: a dot walks round a line of text, the line closes, the
   * text is cut. Someone who reads none of the words above still sees what to do.
   */
  _titleDemo(ctx, cx, cy) {
    const T = COPY.title, PERIOD = 3.6, WALK = 0.62, RX = 124, RY = 40;
    const u = this.reducedMotion ? WALK * 0.86 : (this.clock % PERIOD) / PERIOD; // reduced motion: one still frame
    const walk = Math.min(1, u / WALK);
    const after = u > WALK ? (u - WALK) / (1 - WALK) : 0; // 0..1 once the loop has closed
    const A0 = Math.PI * 0.8;
    const a = A0 + walk * Math.PI * 2;
    const at = (ang) => ({ x: cx + Math.cos(ang) * RX, y: cy + Math.sin(ang) * RY });

    // the line of text: there until the loop closes, back for the next round
    const word = after === 0 ? 1 : after > 0.72 ? (after - 0.72) / 0.28 : 0;
    ctx.font = '600 15px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const tw = ctx.measureText(T.demoWord).width + 16;
    ctx.globalAlpha = word;
    ctx.fillStyle = 'rgba(42,93,176,0.10)';
    ctx.fillRect(cx - tw / 2, cy - 11, tw, 22);
    ctx.fillStyle = 'rgba(20,20,20,0.75)';
    ctx.fillText(T.demoWord, cx, cy + 1);
    ctx.globalAlpha = 1;

    if (after > 0 && after < 0.72) {
      // closed: the loop fills with ink, the text flies apart as scraps, the word pops
      const k = after / 0.72;
      ctx.fillStyle = `rgba(20,20,20,${0.5 * (1 - k)})`;
      ctx.beginPath(); ctx.ellipse(cx, cy, RX, RY, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = `rgba(20,20,20,${0.8 * (1 - k)})`;
      for (let i = 0; i < 9; i++) {
        const ang = i * 2.4 + 0.5, d = 14 + k * (46 + (i % 3) * 22);
        ctx.fillRect(cx + Math.cos(ang) * d * 1.6 - 4, cy + Math.sin(ang) * d - 2 + k * k * 30, 8, 4);
      }
      ctx.globalAlpha = 1 - k * k;
      ctx.font = `900 30px ${SANS}`;
      ctx.lineWidth = 5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = PALETTE.paper;
      ctx.strokeText(T.demoCut, cx, cy - 8 - k * 30);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(T.demoCut, cx, cy - 8 - k * 30);
      ctx.globalAlpha = 1;
    }

    // the ink line behind the dot; it fades once the loop is spent
    const lineAlpha = after === 0 ? 1 : Math.max(0, 1 - after * 3);
    if (lineAlpha > 0) {
      ctx.strokeStyle = `rgba(20,20,20,${lineAlpha})`;
      ctx.lineWidth = 5;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.ellipse(cx, cy, RX, RY, 0, A0, a); ctx.stroke();
      ctx.lineCap = 'butt';
    }
    // where the loop will close: the same vermilion mark the game shows
    const s = at(A0);
    if (after === 0 && walk > 0.1) {
      const near = walk > 0.82;
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = near ? 3 : 1.5;
      ctx.beginPath(); ctx.arc(s.x, s.y, near ? 9 + Math.sin(this.clock * 14) * 2 : 7, 0, Math.PI * 2); ctx.stroke();
    }
    const d = at(a);
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(d.x, d.y, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.paper;
    ctx.beginPath(); ctx.arc(d.x - 2, d.y - 2, 2.2, 0, Math.PI * 2); ctx.fill();
  }

  _result(ctx, view) {
    const g = this.g, s = g.stats, R = COPY.result;
    ctx.fillStyle = 'rgba(20,20,20,0.78)';
    ctx.fillRect(0, 0, g.W, g.H);
    const w = 620, h = 508, x = (g.W - w) / 2, y = (g.H - h) / 2, cx = g.W / 2;
    ctx.fillStyle = PALETTE.paper;
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    ctx.fillStyle = g.won ? PALETTE.ink : PALETTE.vermilion;
    ctx.fillRect(x, y, w, 30);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `700 14px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(g.won ? R.winBar : R.failBar, x + 12, y + 15);
    ctx.textAlign = 'center';
    ctx.fillStyle = g.won ? PALETTE.ink : PALETTE.vermilion;
    ctx.font = `900 40px ${SANS}`;
    ctx.fillText(g.won ? R.winHead : R.failHead, cx, y + 74);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 30px ${SANS}`;
    ctx.fillText(g.score.toLocaleString('en-US'), cx, y + 118);
    ctx.font = MONO;
    if (view.newBest) {
      ctx.fillStyle = PALETTE.vermilion;
      ctx.fillText(R.newBest, cx, y + 146);
    } else if (view.best > 0) {
      ctx.fillStyle = 'rgba(20,20,20,0.55)';
      ctx.fillText(R.best(view.best), cx, y + 146);
    }

    const rows = [[R.rows.time, formatTime(g.time), false]];
    for (const wt of windowTimes(g)) {
      const name = WINDOWS[wt.name].title.split('— ')[1];
      const value = wt.state === 'unseen' ? R.windowUnseen
        : wt.state === 'ended' ? `${formatTime(wt.time)}  ${R.windowEnded}` : formatTime(wt.time);
      rows.push([name, value, true, wt.state]);
    }
    rows.push(
      [R.rows.cut, R.rows.biggest(s.captures, s.biggest), false],
      [R.rows.combo, `${s.maxCombo}`, false],
      [R.rows.close, `${s.closeCalls} / ${s.grazes}`, false],
      [R.rows.hits, `${s.hits}`, false],
    );
    rows.forEach(([k, v, sub, state], i) => {
      const ry = y + 182 + i * 24;
      ctx.fillStyle = state === 'ended' ? PALETTE.vermilion : sub ? 'rgba(20,20,20,0.6)' : PALETTE.ink;
      ctx.textAlign = 'left';
      ctx.fillText(k, x + (sub ? 114 : 90), ry);
      ctx.textAlign = 'right';
      ctx.fillText(v, x + w - 90, ry);
    });

    ctx.textAlign = 'center';
    const tip = tipWindow(g);
    if (tip) {
      ctx.fillStyle = PALETTE.cobalt;
      ctx.font = `600 14px ${SANS}`;
      ctx.fillText(R.tips[tip], cx, y + h - 82);
    } else {
      stampsFor(g).forEach((st, i) => {
        const c = R.stamps[st.key];
        this._stamp(ctx, cx + (i - 1) * 190, y + h - 96, c.name, typeof c.how === 'function' ? c.how(st.need) : c.how, st.earned, i);
      });
    }
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.ink;
    ctx.font = `800 16px ${SANS}`;
    const lock = view.restartLock ?? 0;
    ctx.fillText(lock > 0 ? R.restartIn(Math.ceil(lock)) : R.restart, cx, y + h - 28);
  }

  /** A rubber stamp: pressed in vermilion at a slight angle when earned, a faint outline with its condition when not. */
  _stamp(ctx, cx, cy, name, how, earned, i) {
    const w = 168, h = 38;
    ctx.save();
    ctx.translate(cx, cy);
    if (earned) ctx.rotate([-0.07, 0.04, -0.03][i % 3]);
    const col = earned ? PALETTE.vermilion : 'rgba(20,20,20,0.28)';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = earned ? 3 : 1.5;
    if (!earned) ctx.setLineDash([5, 4]);
    roundRect(ctx, -w / 2, -h / 2, w, h, 5);
    ctx.stroke();
    ctx.setLineDash([]);
    if (earned) {
      ctx.lineWidth = 1;
      roundRect(ctx, -w / 2 + 4, -h / 2 + 4, w - 8, h - 8, 3);
      ctx.stroke();
    }
    ctx.font = `900 17px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 0, 1);
    ctx.restore();
    ctx.fillStyle = earned ? PALETTE.ink : 'rgba(20,20,20,0.45)';
    ctx.font = '600 11px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(how, cx, cy + 34);
  }

  _paused(ctx) {
    const g = this.g;
    ctx.fillStyle = 'rgba(20,20,20,0.5)';
    ctx.fillRect(0, 0, g.W, g.H);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `900 40px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(COPY.pause.head, g.W / 2, g.H / 2);
    ctx.font = MONO;
    ctx.fillText(COPY.pause.resume, g.W / 2, g.H / 2 + 40);
  }
}

function formatTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
}

// ------------------------------------------------------------ sprites (origin = entity centre, 1 unit = 1px)
function card(ctx, w, h, fill = PALETTE.paper) {
  ctx.fillStyle = 'rgba(20,20,20,0.25)';
  ctx.fillRect(-w / 2 + 3, -h / 2 + 4, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 2;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
}

// findbox.png: the caret is 2x7 px at (-31, 3) from the centre, on the input field's colour (one px of
// field around it on every side, so the cover can overlap by a pixel and leave no fringe when scaled).
const FIND_CARET = { x: -31, y: 3, w: 2, h: 7 };
const FIND_FIELD = '#FBF8F1';

function uiPulse(ctx, e, t) {
  const k = 0.5 + 0.5 * Math.sin(t * 4 + e.id);
  ctx.strokeStyle = `rgba(42,93,176,${0.35 + 0.4 * k})`;
  ctx.setLineDash([5, 5]);
  ctx.lineDashOffset = -t * 20;
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(0, 0, e.r + 10 + k * 4, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
}

export const SPRITES = {
  fold(ctx, e, t) {
    uiPulse(ctx,e,t); card(ctx,64,34,PALETTE.vermilion);
    ctx.fillStyle=PALETTE.paper;ctx.font='800 13px ui-monospace, monospace';
    ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(COPY.sprite.fold,0,1);
  },
  paste(ctx, e, t) {
    uiPulse(ctx,e,t);
    card(ctx,72,40,PALETTE.cobalt);
    ctx.fillStyle=PALETTE.paper;
    ctx.font='800 13px ui-monospace, monospace';
    ctx.textAlign='center'; ctx.textBaseline='middle';
    ctx.fillText(COPY.sprite.paste,0,1);
  },
  textline(ctx, e) {
    ctx.font = '600 15px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(42,93,176,0.10)';
    ctx.fillRect(-e.w / 2, -e.h / 2, e.w, e.h);
    ctx.fillStyle = 'rgba(20,20,20,0.75)';
    ctx.fillText(e.text, 0, 1);
  },
  caret(ctx, e, t) {
    const on = Math.floor(t * 3 + e.id) % 2 === 0;
    ctx.fillStyle = on ? PALETTE.ink : PALETTE.vermilion;
    ctx.fillRect(-2, -13, 4, 26);
    ctx.fillRect(-6, -13, 12, 3);
    ctx.fillRect(-6, 10, 12, 3);
  },
  glyph(ctx, e) {
    ctx.font = '900 16px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = PALETTE.vermilion;
    ctx.fillText(e.ch, 0, 1);
  },
  scrollthumb(ctx, e, t) {
    uiPulse(ctx, e, t);
    ctx.fillStyle = PALETTE.ink;
    roundRect(ctx, -12, -e.r - 6, 24, e.r * 2 + 12, 6);
    ctx.fill();
    ctx.fillStyle = PALETTE.paper;
    for (let i = -1; i <= 1; i++) ctx.fillRect(-6, i * 6 - 1, 12, 2);
  },
  findbox(ctx, e, t) {
    uiPulse(ctx, e, t);
    const s = e.r / 30;
    ctx.scale(s, s);
    card(ctx, 132, 52);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(-66, -26, 132, 14);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `700 10px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(COPY.sprite.findTitle, -60, -19);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '600 12px ui-monospace, monospace';
    ctx.strokeRect(-58, -6, 80, 20);
    ctx.fillText(Math.floor(t * 2) % 2 ? `${COPY.sprite.findField}|` : COPY.sprite.findField, -54, 4);
    ctx.fillStyle = PALETTE.vermilion;
    ctx.fillRect(28, -6, 30, 20);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillText(COPY.sprite.findGo, 34, 4);
  },
  pixel(ctx, e) {
    ctx.fillStyle = e.color === 'ink' ? PALETTE.ink : PALETTE[e.color];
    ctx.fillRect(-e.r, -e.r, e.r * 2, e.r * 2);
    ctx.fillStyle = PALETTE.paper;
    ctx.fillRect(-4, -3, 3, 3);
    ctx.fillRect(2, -3, 3, 3);
  },
  brush(ctx, e, t) {
    ctx.rotate(Math.sin(t * 2 + e.id) * 0.4);
    ctx.fillStyle = PALETTE.ochre;
    ctx.fillRect(-4, -4, 8, 30);
    ctx.fillStyle = '#9b9b9b';
    ctx.fillRect(-6, -10, 12, 8);
    ctx.fillStyle = PALETTE[e.color];
    ctx.beginPath();
    ctx.moveTo(-8, -10); ctx.quadraticCurveTo(0, -34, 8, -10); ctx.closePath();
    ctx.fill();
  },
  paint(ctx, e) {
    ctx.fillStyle = PALETTE[e.color] || PALETTE.vermilion;
    ctx.beginPath(); ctx.arc(0, 0, e.r + 1, 0, Math.PI * 2); ctx.fill();
  },
  tool_eraser(ctx, e, t) {
    uiPulse(ctx, e, t);
    card(ctx, 44, 44);
    ctx.rotate(-0.5);
    ctx.fillStyle = '#F2A7A0';
    ctx.fillRect(-14, -7, 20, 14);
    ctx.fillStyle = PALETTE.cobalt;
    ctx.fillRect(6, -7, 9, 14);
  },
  layer_eye(ctx, e, t) {
    uiPulse(ctx, e, t);
    card(ctx, 44, 44);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(0, 0, 15, 9, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath(); ctx.arc(0, 0, 4.5, 0, Math.PI * 2); ctx.fill();
  },
  layer_lock(ctx, e, t) {
    uiPulse(ctx, e, t);
    card(ctx, 44, 44);
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, -4, 7, Math.PI, 0); ctx.stroke();
    ctx.fillStyle = PALETTE.ochre;
    ctx.fillRect(-11, -4, 22, 16);
    ctx.strokeRect(-11, -4, 22, 16);
  },
  new3d(ctx, e, t) {
    uiPulse(ctx, e, t);
    const s = e.r / 30;
    ctx.scale(s, s);
    card(ctx, 140, 40, PALETTE.vermilion);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `800 13px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(COPY.sprite.new3d, 0, 1);
  },
  cube(ctx, e) {
    const r = e.r;
    ctx.fillStyle = '#C9C4B8';
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, -r / 2); ctx.lineTo(0, 0); ctx.lineTo(-r, -r / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#8C8678';
    ctx.beginPath(); ctx.moveTo(-r, -r / 2); ctx.lineTo(0, 0); ctx.lineTo(0, r); ctx.lineTo(-r, r / 2); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6E6A60';
    ctx.beginPath(); ctx.moveTo(r, -r / 2); ctx.lineTo(0, 0); ctx.lineTo(0, r); ctx.lineTo(r, r / 2); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = PALETTE.ochre;
    ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(r, -r / 2); ctx.lineTo(r, r / 2); ctx.lineTo(0, r); ctx.lineTo(-r, r / 2); ctx.lineTo(-r, -r / 2); ctx.closePath(); ctx.stroke();
  },
  crumb(ctx, e) {
    ctx.fillStyle = '#F2A7A0';
    ctx.fillRect(-e.r, -e.r * 0.7, e.r * 2, e.r * 1.4);
  },
  extrude(ctx, e, t) {
    uiPulse(ctx, e, t);
    card(ctx, 96, 36, '#3A3A3F');
    ctx.fillStyle = PALETTE.ochre;
    ctx.font = `800 13px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(COPY.sprite.extrude, 0, 1);
  },
  gizmo(ctx, e, t) {
    uiPulse(ctx, e, t);
    const arm = (dx, dy, col, label) => {
      ctx.strokeStyle = col; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(dx, dy); ctx.stroke();
      ctx.fillStyle = col; ctx.beginPath(); ctx.arc(dx, dy, 7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = PALETTE.paper; ctx.font = `800 9px ${SANS}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(label, dx, dy + 0.5);
    };
    arm(20, 8, '#E4451F', 'X');
    arm(-14, 12, '#6FA83C', 'Y');
    arm(0, -22, '#2A5DB0', 'Z');
  },
  boss(ctx, e, t, g) {
    // THE ERASER: a pink block with a blue sleeve. A Meshy model replaces this in the three.js layer later.
    const w = e.r * 2.2, h = e.r * 1.1;
    const wob = e.stun > 0 ? Math.sin(t * 40) * 3 : 0;
    ctx.translate(wob, 0);
    ctx.fillStyle = 'rgba(20,20,20,0.35)';
    ctx.fillRect(-w / 2 + 6, -h / 2 + 8, w, h);
    ctx.fillStyle = e.hitCd > 0 && Math.floor(t * 20) % 2 ? PALETTE.paper : '#F2A7A0';
    ctx.fillRect(-w / 2, -h / 2, w * 0.62, h);
    ctx.fillStyle = PALETTE.cobalt;
    ctx.fillRect(-w / 2 + w * 0.62, -h / 2, w * 0.38, h);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `900 ${Math.round(h * 0.22)}px ${SANS}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.save();
    ctx.translate(w / 2 - w * 0.19, 0);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(COPY.sprite.bossBand, 0, 1);
    ctx.restore();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    // eyes
    ctx.fillStyle = PALETTE.ink;
    const look = Math.atan2(g.player.y - e.y, g.player.x - e.x);
    for (const ex of [-w * 0.34, -w * 0.16]) {
      ctx.beginPath(); ctx.arc(ex + Math.cos(look) * 3, -4 + Math.sin(look) * 3, e.stun > 0 ? 2 : 5, 0, Math.PI * 2); ctx.fill();
    }
    if (e.stun > 0) {
      ctx.fillStyle = PALETTE.cobalt;
      ctx.font = `800 13px ${SANS}`;
      ctx.fillText(COPY.sprite.bossStunned, 0, -h / 2 - 14);
    }
  },
};
