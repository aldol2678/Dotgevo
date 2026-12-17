// v2.0 renderer: one Canvas2D, three program windows. Everything the core simulates lives on a flat board;
// the VIEWPORT window only tilts the camera (camera.js). Icons are drawn in code for now and keyed by name
// (SPRITES below) so Duri's pixel assets can replace them one by one.

import { PALETTE, clamp } from '../rng.js';
import { ParticlePool } from '../particles.js';
import { PaperEffects, paperBitmap, paperEraserWarning } from '../paper-assets.js';
import { drawFolds } from './fold-art.js';
import { FoldPreview } from './fold-preview.js';
import { FoldFx } from './fold-fx.js';
import { drawStencil } from './stencil-art.js';
import { drawPaperCube, drawViewportClips } from './viewport-paper.js';
import { FOLD_MESH_DIR, preloadFoldArt } from './fold-assets.js';
import { BoardCamera } from './camera.js';
import { KINDS, WINDOW_ORDER, WINDOWS } from './windows.js';
import { SpriteSet, spriteKey } from './sprites.js';
import { captures } from './lasso.js';
import { COPY } from './copy.js';
import { stampsFor, tipWindow, windowTimes } from './summary.js';
import { BgSet } from './bg.js';
import { ModelSet } from './models.js';
import { ModelLayer } from './layer3d.js';
import { drawFoldedPaper, drawPaperTrace } from './paper-imprint.js';
import { drawOffer, drawPause, loadout, vitals } from './build-ui.js';
import { transitionArt } from './transition.js';
import { CutEffects } from './cut-effects.js';
import { canReturnInk } from './ink-return.js';
import { drawInkRoom, drawInkArrow } from './ink-return-art.js';
import { ToolEffects, brushPose, brushCue, wetDrop, eraseBand } from './tool-effects.js';
import { surround, cover, imprintSlot as PAPER_IN_VIEWPORT } from './studio.js';
import { toolPointer } from './difficulty.js';
import { drawMap, drawReward, drawRouteBoard, drawRouteHud, kitNames, nodeWords, pathNames } from './route-ui.js';

const MONO = '700 14px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
const SANS = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const smooth = (n) => n * n * (3 - 2 * n);

const THEME = {
  txt: { page: '#FBF8F1', accent: PALETTE.cobalt },
  paint: { page: '#F7F4EE', accent: PALETTE.vermilion },
  viewport: { page: '#2B2B2E', accent: PALETTE.ochre },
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
    this.paperEffects = new PaperEffects();
    this.cam = new BoardCamera(game.arena);
    this.sprites = new SpriteSet(); // pixel art by kind; empty until main.js loads the list
    this.bg = new BgSet(); // window background photos; empty until main.js loads the list
    this.models = new ModelSet(); // GLB models by kind; empty until main.js loads the list
    this.layer3d = new ModelLayer(canvas.width, canvas.height); // draws them in VIEWPORT; off until main.js starts it
    // Fold Studio: companion GLBs (their own list, so a missing one never touches the boss or gizmo),
    // the WebP art that stands in for them, and the moments that outlive a frame.
    this.foldModels = new ModelSet();
    this.foldModels.dir = FOLD_MESH_DIR;
    this.foldPreview = new FoldPreview();
    this.foldFx = new FoldFx(reducedMotion);
    preloadFoldArt();
    this.flashes = []; // cut loops filling with ink
    this.banners = []; // big centre words (CUT ×5, SCROLL, …)
    this.ring = []; // telegraph rings etc.
    this.rip = null;
    this.tiltT = 0;
    this.clock = 0;
    this.toolEquip = null;
    this.tools = new ToolEffects();
    this.cuts = new CutEffects(reducedMotion);
    this.ripSnap = document.createElement('canvas');
    this.ripSnap.width = canvas.width;
    this.ripSnap.height = canvas.height;
  }

  // ------------------------------------------------------------ events → visual fx
  consume(events) {
    const P = (x, y, h = 0) => this.cam.project(x, y, h);
    let cutBanner;
    for (const e of events) {
      this.tools.consume(e);
      this.foldFx.consume(e, this.g);
      switch (e.type) {
        case 'picked':
          if (!this.reducedMotion) this.toolEquip = { id: e.id, run: this.g.picks, until: this.clock + 0.45 };
          break;
        case 'fold': {
          if (!e.ally) break;
          const c = P(e.x, e.y);
          this.particles.floatText(c.x, c.y + 36, COPY.folds.joined(COPY.folds.allies[e.ally]), 'ochre', 1.1);
          break;
        }
        case 'cut': {
          if (this.notice?.priority <= 2 && this.notice.priority > 0) this.notice = null;
          this.flashes.push({ loop: e.loop, t: 0, n: e.n });
          const c = P(e.x, e.y);
          const label = COPY.banner.cut(e.n);
          // Leave the cut itself visible. Near the top, use the space below it.
          const a = this.g.arena;
          let top = c.y, bottom = c.y;
          for (const point of e.loop) {
            const y = P(point.x, point.y).y;
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
          }
          const below = top < a.y + 62 && bottom < a.y + a.h - 62;
          cutBanner = {
            text: e.closeCall ? `${label}  ${COPY.banner.closeCall}` : label,
            x: c.x, y: below ? bottom + 34 : top - 34, t: 0, direction: below ? 1 : -1,
            accent: THEME[this.g.windowName].accent, at: e.t,
          };
          if (e.combo > 1) cutBanner.text += `  ·  ${COPY.banner.combo(e.combo)}`;
          this.banners.push(cutBanner);
          break;
        }
        case 'emptyLoop': {
          this.flashes.push({ loop: e.loop, t: 0, n: 0 });
          let cx = 0, cy = 0;
          for (const q of e.loop) { cx += q.x / e.loop.length; cy += q.y / e.loop.length; }
          const c = P(cx, cy);
          this.particles.floatText(c.x, c.y - (e.stencilArmed ? 18 : 0), e.stencilArmed ? COPY.guide.stencil : COPY.guide.empty, e.stencilArmed ? 'cobalt' : 'pencil', 0.8);
          break;
        }
        case 'scrap': {
          if (e.kind === 'textline') this.lastWord = e.text;
          if (this.cuts.add(e, this.g.windowName, this.clock)) break;
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, e.by === 'lasso' ? 12 : 7, e.color || 'ink', 200, 'scrap', 0.55);
          break;
        }
        case 'blast': {
          if (this.g.windowName === 'paint') this.blastUntil = this.clock + 0.5;
          const c = P(e.x, e.y);
          this.particles.ring(c.x, c.y, e.r * c.s, 'vermilion', 0.5);
          if (!this.cuts.add(e, this.g.windowName, this.clock)) {
            this.particles.burst(c.x, c.y, 30, 'vermilion', 340, 'dot', 0.6);
            this.paperEffects.add('impact', c.x, c.y, 140);
          }
          if (cutBanner?.at === e.t) cutBanner.text += `  ·  ${COPY.banner.blast}`;
          else this.banners.push({ text: COPY.banner.blast, x: c.x, y: c.y - 46, t: 0, big: true });
          break;
        }
        case 'graze': {
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, 4, 'ochre', 90, 'dot', 0.3);
          this.particles.floatText(c.x, c.y - 10, COPY.guide.graze, 'ochre', 0.5);
          break;
        }
        case 'recover': {
          const c = P(e.x,e.y);
          const message = [e.heal && COPY.build.heal(e.heal), e.shield && COPY.build.guard(e.shield)].filter(Boolean);
          this.particles.floatText(c.x, c.y - 42, message.join('  '), '#158765', 1.25);
          this.particles.ring(c.x,c.y,38,'#29c893',0.5);
          break;
        }
        case 'dashTear':
          this._notice(COPY.hud.dashTear(e.amount), '#086358', 0, 0.85);
          break;
        case 'multiTear':
          this._notice(COPY.hud.multiTear(e.bonus), '#086358', 0, 1.1);
          break;
        case 'toolCombo':
          this._notice(COPY.hud.toolCombo(e.boost, e.tear), '#1f4fa8', 0, 1.4);
          break;
        case 'toolSpawn':
          if (this.g.T.GUIDE?.TOOL_NOTICE) this._notice(COPY.guide.toolNew, '#1f4fa8', 0, 2.2);
          break;
        case 'firstCaret':
          this._notice(COPY.guide.letters, '#29489d', 0, 3);
          break;
        case 'trailFade':
          this._notice(COPY.guide.faded, '#845400', 1);
          break;
        case 'hit': {
          if (e.lost || e.blocked) {
            const parts = COPY.guide.source[e.by] ? [COPY.guide.source[e.by]] : [];
            if (e.blocked) parts.push(COPY.build.block(e.blocked));
            if (e.lost) parts.push(COPY.guide.hit(e.lost));
            this._notice(parts.join(' · '), e.lost ? '#aa3020' : '#2354af', 4);
          }
          if (e.lost > 0 && !this.reducedMotion) this.inkRingHit = { player: this.g.player, at: this.clock };
          const c = P(e.x, e.y);
          if (e.blocked) {
            this.particles.ring(c.x, c.y, 48, '#3889ee', 0.42);
            if (!e.lost) break;
          }
          this.particles.burst(c.x, c.y, 16, 'vermilion', 220, 'dot', 0.5);
          this.paperEffects.add('paperHit', c.x, c.y, 82);
          this.hitFlash = 0.18;
          break;
        }
        case 'trailNick': {
          this._notice(e.by === 'paint' ? COPY.guide.paintNick : COPY.guide.nick, '#a54209', 2);
          if (!this.reducedMotion) {
            this.trailNickPulse = { nick: this.g.trail.nick, at: this.clock };
            const c = P(e.x, e.y);
            this.particles.ring(c.x, c.y, 20, '#f1a857', 0.22);
            this.particles.burst(c.x, c.y, 5, '#f1a857', 90, 'dot', 0.22);
          }
          break;
        }
        case 'trailCut': {
          const source = COPY.guide.source[e.by];
          this._notice(source ? `${source} · ${COPY.guide.cut}` : COPY.guide.cut, '#6c3298', 3);
          this.trailNickPulse = null;
          const c = P(e.x, e.y);
          this.particles.burst(c.x, c.y, 5, '#873eaf', 120, 'dot', 0.3);
          break;
        }
        case 'dash': this.dashGhost = { x: e.x, y: e.y, t: 0 }; break;
        case 'weapon': {
          const c = P(e.x, e.y);
          this.banners.push({ text: e.name, x: c.x, y: c.y - 40, t: 0, big: true, color: THEME[this.g.windowName].accent });
          this.particles.ring(c.x, c.y, 90, 'cobalt', 0.5);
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
          this.rip = { x: e.x, y: e.y, to: e.to, word: this.lastWord };
          this.ripSnap.getContext('2d').drawImage(this.canvas, 0, 0);
          break;
        case 'window':
          this.ripNote = null;
          this.notice = null;
          this.blastUntil = 0;
          this.lastWord = null;
          this.cuts.clear();
          this.banners = [];
          this.particles.clear();
          this.dashGhost = null;
          this.tiltT = 0;
          this.guideTarget = null;
          this.flashes = [];
          this.paperEffects.clear();
          break;
        case 'pillar': this.particles.burst(P(e.x, e.y).x, P(e.x, e.y).y, 26, 'ink', 260, 'scrap', 0.7); break;
        case 'bossPhase':
          this._notice(COPY.hud.phaseStart, '#743580', 3, 2.5);
          break;
        // ---- route mode (route.js). None of these events exists in the default run.
        case 'room': {
          this._routeRoom(e);
          break;
        }
        case 'traceSave': {
          const c = P(e.x, e.y);
          this._notice(COPY.route.notice.tracing, '#1f4fa8', 2, 1.6);
          this.particles.ring(c.x, c.y, 26, '#91b7ff', 0.3);
          break;
        }
        case 'rulerBlock': {
          const c = P(e.x, e.y);
          this._notice(COPY.route.notice.ruler, '#734F36', 2, 1.6);
          this.particles.ring(c.x, c.y, 34, '#c8912b', 0.35);
          break;
        }
        case 'flap':
          if (e.shield) this._notice(COPY.route.notice.flap(e.shield), '#2354af', 1, 1.6);
          break;
        case 'item':
          if (e.id === 'clip') this.routeClip = this.clock + 2.2; // said once the fight is on screen
          break;
        case 'repair':
          this.ripNote = COPY.route.notice.repair(e.heal);
          if (!e.tears) this.routeSaid = { text: this.ripNote, color: '#0f6b57' }; // no tear follows: said in the next room
          break;
        case 'relic':
          this.ripNote = COPY.route.notice.took(COPY.route.relics[e.id][0]);
          break;
        case 'itemFound':
          this.ripNote = COPY.route.notice.found(COPY.route.items[e.id][0]);
          break;
        case 'roomClear': {
          const c = P(e.x, e.y);
          this.particles.ring(c.x, c.y, 60, '#ffe19a', 0.45);
          break;
        }
        case 'evade':
          this._notice(COPY.hud.evade, '#81441e', 3, 1.6);
          break;
        case 'bossHit': {
          const c = P(e.x, e.y, 40);
          this.paperEffects.add('eraserImpact', c.x, c.y, 144);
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
    this.paperEffects.advance(dt);
    this.foldFx.advance(dt);
    const w = g.window;
    if (w.view === 'viewport') this.tiltT = Math.min(1, this.tiltT + dt / 1.2);
    const ease = this.reducedMotion ? 1 : this.tiltT * this.tiltT * (3 - 2 * this.tiltT);
    this.cam.setTilt(w.view === 'viewport' ? ease : 0);
    if (w.view === 'viewport') this.layer3d.frame(this.cam);
    for (const f of this.flashes) f.t += dt;
    this.flashes = this.flashes.filter(f => f.t < 0.6);
    for (const b of this.banners) b.t += dt;
    this.banners = this.banners.filter(b => b.t < 1.0);
    if (this.dashGhost && (this.dashGhost.t += dt) > 0.26) this.dashGhost = null;
    if (this.hitFlash) this.hitFlash = Math.max(0, this.hitFlash - dt);

    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (g.mode === 'ready') {
      surround(ctx, g, true, this.cam);
      cover(ctx, this.reducedMotion ? 0 : this.clock,
        { best: view.best, stamps: view.stamps?.kept, level: g.difficulty, life: g.trail.o.life },
        (x, y) => this._titleDemo(ctx, x, y));
      ctx.restore();
      return;
    }
    ctx.fillStyle = '#191c24';
    ctx.fillRect(0, 0, g.W, g.H);
    if (g.mode === 'rip' && this.rip) {
      this._drawRip(ctx);
      if (view.paused) drawPause(ctx, g);
      ctx.restore();
      return;
    }

    const shake = this.reducedMotion ? 0 : g.shake;
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    surround(ctx, g, false, this.cam, this.foldPreview.update(g));
    const equip = this.toolEquip;
    loadout(ctx, g, equip?.run === g.picks && equip.until > this.clock ? equip.id : null);
    ctx.save();
    const a = g.arena;
    ctx.beginPath();
    ctx.rect(a.x, a.y, a.w, a.h);
    ctx.clip();
    this._page(ctx);
    if (g.windowName === 'paint') this.tools.paint(ctx, g, this.reducedMotion);
    drawStencil(ctx, this.cam, g, this.reducedMotion);
    this._pillars(ctx, 'under');
    this._flashes(ctx);
    // Hazards, live targets and the player's line stay above the debris.
    this.cuts.draw(ctx, this.cam, this.clock);
    const stage = g.windowName === 'viewport' ? this.layer3d : null; // companions stand up only on the tilted board
    this.foldFx.drawUnder(ctx, this.cam, g);
    drawFolds(ctx, this.cam, g, this.reducedMotion, stage, this.foldFx.riseState(g), this.clock);
    if (g.route) drawRouteBoard(ctx, this.cam, g, this.clock, this.reducedMotion);
    this._hazards(ctx);
    const blast = this.blastUntil > this.clock;
    // Keep the full splash, but composite it behind the live PAINT targets.
    if (blast) {
      this.particles.render(ctx);
      this.paperEffects.draw(ctx);
    }
    this._entities(ctx);
    drawInkRoom(ctx, this.cam, g, this.reducedMotion);
    this._guides(ctx);
    this._trail(ctx);
    if (!blast) this._player(ctx);
    this._pillars(ctx, 'over');
    this.foldFx.drawOver(ctx, this.cam, g, stage, this.clock);
    if (!blast) {
      this.particles.render(ctx);
      this.paperEffects.draw(ctx);
    }
    this._banners(ctx);
    if (blast) this._player(ctx);
    if (g.mode === 'play' && this.notice?.until > this.clock) {
      const x = a.x + a.w / 2, y = a.y + 22;
      ctx.save();
      ctx.font = MONO;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const w = ctx.measureText(this.notice.text).width + 28;
      ctx.fillStyle = this.notice.color;
      ctx.fillRect(x - w / 2, y - 14, w, 28);
      ctx.fillStyle = '#fff';
      ctx.fillText(this.notice.text, x, y);
      ctx.restore();
    }
    this._routeUnfold(ctx);
    ctx.restore();
    this._status(ctx);
    if (g.route) drawRouteHud(ctx, g);
    if (this.hitFlash) {
      ctx.fillStyle = `rgba(228, 69, 31, ${this.hitFlash * 0.9})`;
      ctx.fillRect(a.x, a.y, a.w, a.h);
    }
    ctx.restore();


    if (g.mode === 'result') this._result(ctx, view);
    if (g.mode === 'augment') drawOffer(ctx, g, view.selection ?? 1);
    if (g.mode === 'map') drawMap(ctx, g, { focus: view.mapFocus ?? 0, clock: view.uiClock ?? 0, reduced: this.reducedMotion });
    if (g.mode === 'reward') drawReward(ctx, g, view.selection ?? 0);
    if (view.paused) drawPause(ctx, g);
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
      ctx.fillStyle = 'rgba(42,93,176,0.055)';
      ctx.fillRect(a.x + 44, Math.floor((g.player.y - a.y + off) / 28) * 28 + a.y - off, a.w - 96, 28);
      ctx.fillRect(a.x + 44, a.y, 1, a.h);
      ctx.fillStyle = 'rgba(20,20,20,0.42)';
      for (let i = 0; i < 24; i++) ctx.fillText(String(i + 1 + Math.floor(g.time * 24 / 28)), a.x + 36, a.y + 14 + i * 28 - off);
      ctx.textAlign = 'left';
      // scrollbar track
      ctx.fillStyle = 'rgba(20,20,20,0.06)';
      ctx.fillRect(a.x + a.w - 52, a.y, 36, a.h);
    } else if (g.windowName === 'paint') {
      const s = 24;
      ctx.fillStyle = 'rgba(20,20,20,0.018)';
      for (let y = 0; y < a.h / s; y++) for (let x = (y % 2); x < a.w / s; x += 2) ctx.fillRect(a.x + x * s, a.y + y * s, s, s);
    } else {
      this._grid(ctx);
      drawViewportClips(ctx,this.cam,a);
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
    ctx.strokeStyle = 'rgba(228,69,31,0.32)';
    ctx.beginPath(); ctx.moveTo(ax0.x, ax0.y); ctx.lineTo(ax1.x, ax1.y); ctx.stroke();
    ctx.strokeStyle = 'rgba(120,180,60,0.28)';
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
        // Keep the real cut on the board and lift a copy of its outline.
        ctx.save();
        const paint = this.g.windowName === 'paint';
        const color = vp ? '#77e5c6' : paint ? '#ff552f' : '#305bfa';
        ctx.globalAlpha = (1 - k) * 0.38;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.globalAlpha = 1 - k;
        ctx.lineWidth = 3;
        ctx.strokeStyle = '#fffdf6';
        ctx.stroke();
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 5]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -f.t * 55;
        ctx.strokeStyle = PALETTE.ink;
        ctx.stroke();
        ctx.setLineDash([]);
        if (!this.reducedMotion) {
          const lift = 1 - (1 - k) ** 3;
          const h = vp ? lift * 66 : 0;
          if (!vp) ctx.translate(6 * lift, -26 * lift);
          this._poly(ctx, f.loop, h);
          ctx.closePath();
          ctx.strokeStyle = color;
          ctx.stroke();
          ctx.globalAlpha *= 0.22;
          ctx.fill();
          ctx.globalAlpha = 1 - k;
          // Evenly sampled handles keep the silhouette legible on long loops.
          for (let j = 0; j < f.loop.length; j += Math.ceil(f.loop.length / 8)) {
            const q = f.loop[j], p = this.cam.project(q.x, q.y, h);
            if (vp) {
              const foot = this.cam.project(q.x, q.y);
              ctx.beginPath();
              ctx.moveTo(foot.x, foot.y);
              ctx.lineTo(p.x, p.y);
              ctx.stroke();
            }
            ctx.fillStyle = '#fffdf6';
            ctx.fillRect(p.x - 3, p.y - 3, 6, 6);
            ctx.strokeRect(p.x - 3, p.y - 3, 6, 6);
            ctx.fillStyle = color;
          }
        }
        ctx.restore();
      } else {
        ctx.strokeStyle = `rgba(140,134,120,${0.8 * (1 - k)})`;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    }
  }

  // Route mode: a room opens. The file's card unfolds over the board for a moment (skipped with reduced motion).
  _routeRoom(e) {
    const g = this.g, [name] = nodeWords(g, e.id);
    this.notice = null;
    this.banners = [];
    this.flashes = [];
    this.particles.clear();
    this.cuts.clear();
    this.guideTarget = null;
    const said = this.routeSaid;
    this.routeSaid = null;
    this._notice(said?.text ?? COPY.route.notice.room(COPY.route.kinds[e.kind], name.toUpperCase()), said?.color ?? '#743a2c', 0, 2.4);
    if (!this.reducedMotion) this.routeUnfold = { at: this.clock };
  }

  _routeUnfold(ctx) {
    const g = this.g, u = this.routeUnfold;
    if (this.routeClip && g.mode === 'play') {
      if (this.routeClip > this.clock) this._notice(COPY.route.notice.clip, '#1f4fa8', 0, 1.8);
      this.routeClip = 0;
    }
    if (!u) return;
    const k = (this.clock - u.at) / 0.45;
    if (k >= 1) { this.routeUnfold = null; return; }
    // from the size of a map card to the whole board
    const a = g.arena, e = smooth(k);
    const w = 413 + (a.w - 413) * e, h = 126 + (a.h - 126) * e;
    ctx.save();
    ctx.globalAlpha = 0.5 * (1 - e);
    ctx.fillStyle = '#3d2c35';
    ctx.fillRect(a.x, a.y, a.w, a.h);
    ctx.globalAlpha = 1 - e;
    ctx.strokeStyle = '#ffac89';
    ctx.lineWidth = 4;
    ctx.strokeRect(a.x + (a.w - w) / 2, a.y + (a.h - h) / 2, w, h);
    ctx.restore();
  }

  _notice(text, color, priority, duration = 1.45) {
    const old = this.notice;
    if (old?.until > this.clock && (old.priority > priority || old.text === text)) return;
    this.notice = { text, color, priority, until: this.clock + duration };
  }

  _trail(ctx) {
    const g = this.g, pts = g.trail.points;
    if (pts.length < 2 && !g.player) return;
    const vp = g.windowName === 'viewport';
    const life = g.trail.o.life;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (g.trail.nick && pts.length > 1) {
      // A single continuous outline below the original ink makes spent protection readable at a glance.
      // Scope the one-shot pulse to this nick object so a reset or new run cannot inherit it.
      const hit = this.trailNickPulse;
      const age = hit && hit.nick === g.trail.nick ? this.clock - hit.at : Infinity;
      const pulse = !this.reducedMotion && age >= 0 && age < 0.18 ? 1 - age / 0.18 : 0;
      ctx.save();
      ctx.strokeStyle = pulse > 0
        ? `rgb(255,${Math.round(128 + pulse * 63)},${Math.round(48 + pulse * 55)})`
        : vp ? '#ff8638' : '#e66b22';
      ctx.lineWidth = 11 + pulse * 4;
      const a = this.cam.project(pts[0].x, pts[0].y);
      ctx.beginPath(); ctx.moveTo(a.x, a.y);
      for (let i = 1; i <= pts.length; i++) {
        const pt = i === pts.length ? g.player : pts[i];
        const b = this.cam.project(pt.x, pt.y);
        ctx.lineTo(b.x, b.y);
      }
      ctx.stroke(); ctx.restore();
    }
    for (let i = 1; i < pts.length; i++) {
      const a = this.cam.project(pts[i - 1].x, pts[i - 1].y), b = this.cam.project(pts[i].x, pts[i].y);
      const fade = clamp(1 - pts[i].age / life, 0, 1);
      ctx.strokeStyle = vp ? `rgba(236,231,220,${0.25 + 0.75 * fade})` : `rgba(20,20,20,${0.25 + 0.75 * fade})`;
      if (fade < 0.25) {
        ctx.strokeStyle = vp ? '#ffcd63' : '#ae6700';
        ctx.setLineDash([5, 5]);
      }
      ctx.lineWidth = (1.6 + 3.4 * fade) * Math.max(0.6, a.s);
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      if (fade < 0.25) ctx.setLineDash([]);
    }
    const tip = pts[pts.length - 1];
    if (tip) {
      const a = this.cam.project(tip.x, tip.y), b = this.cam.project(g.player.x, g.player.y);
      ctx.strokeStyle = vp ? PALETTE.paper : PALETTE.ink;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    if (pts.length <= g.trail.o.snapBack) return;
    const start = pts[0], s = this.cam.project(start.x, start.y);
    const left = clamp(1 - start.age / life, 0, 1);
    ctx.save();
    if (g.trail.closableStart(g.player.x, g.player.y)) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, g.trail.o.snap * s.s, 0, 2 * Math.PI);
      ctx.fillStyle = 'rgba(40,105,240,0.10)';
      ctx.fill();
      ctx.strokeStyle = vp ? '#92d9ff' : PALETTE.cobalt;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
    // The dial measures the oldest surviving sample, not the whole stroke.
    ctx.beginPath();
    ctx.arc(s.x, s.y, 9, 0, 2 * Math.PI);
    ctx.fillStyle = '#202431';
    ctx.fill();
    ctx.strokeStyle = left <= 0.25 ? '#ffcd63' : '#79eed0';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(s.x, s.y, 7, -Math.PI / 2, 2 * Math.PI * left - Math.PI / 2);
    ctx.stroke();
    if (g.windowName === 'txt' && g.stats.loops < 3 && left > 0 && !g.trail.faded) {
      ctx.font = MONO;
      ctx.textAlign = 'center';
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 4;
      const label = COPY.guide.seconds(Math.ceil(left * life * 10) / 10);
      const x = clamp(s.x, g.arena.x + 22, g.arena.x + g.arena.w - 22);
      const y = s.y < g.arena.y + 36 ? s.y + 25 : s.y - 19;
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
    ctx.restore();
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
    if (this.dashGhost && !this.reducedMotion) {
      const d = this.dashGhost, from = this.cam.project(d.x, d.y, vp ? 10 : 0);
      ctx.save();
      ctx.fillStyle = vp ? '#78ffe3' : '#305bfa';
      for (let j = 1; j <= 5; j++) {
        const u = j / 6;
        ctx.globalAlpha = u * (1 - d.t / 0.26);
        ctx.beginPath();
        ctx.arc(from.x + (s.x - from.x) * u, from.y + (s.y - from.y) * u, 2 + u * 7, 0, 2 * Math.PI);
        ctx.fill();
      }
      ctx.restore();
    }
    const r = p.r * s.s * (p.dashT > 0 ? 1.25 : 1);
    if (this.blastUntil > this.clock) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(s.x, s.y, r + 10, 0, 2 * Math.PI);
      ctx.strokeStyle = '#131623';
      ctx.lineWidth = 7;
      ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
    const ink = clamp(p.ink / g.T.INK_MAX, 0, 1);
    // Screen-space: the ring stays circular on the tilted board and visible on invulnerability blink frames.
    if (ink > 0) {
      const hit = this.inkRingHit;
      const pulse = !this.reducedMotion && hit?.player === p ? clamp(1 - (this.clock - hit.at) / 0.24, 0, 1) : 0;
      const start = -Math.PI / 2;
      ctx.save();
      ctx.strokeStyle = ink < 0.25 ? (vp ? '#ffad66' : '#ac4608') : (vp ? '#74e4c6' : '#08715f');
      ctx.globalAlpha = 0.75 + pulse * 0.25;
      ctx.lineWidth = 2 + pulse * 0.75;
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(s.x, s.y, r + 7, start, start + 2 * Math.PI * ink); ctx.stroke();
      ctx.restore();
    }
    if (blink && !this.reducedMotion && p.dashT <= 0) return;
    ctx.fillStyle = vp ? PALETTE.paper : PALETTE.ink;
    ctx.beginPath(); ctx.arc(s.x, s.y, r + 2, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath(); ctx.arc(s.x + p.dirX * 2, s.y + p.dirY * 2, r * 0.38, 0, Math.PI * 2); ctx.fill();
  }

  _hazards(ctx) {
    const g = this.g;
    const rub = this.tools.rub;
    if (rub && g.windowName === 'viewport' && !g.hazards.some(h => h.type === 'band')) {
      const age = Math.max(0, g.time - rub.t - g.WT.RUB_ACTIVE_S);
      if (age < 1.25) eraseBand(ctx, this.cam, g, rub, 'residue', age / 1.25, this.reducedMotion);
      else this.tools.rub = null;
    }
    // The outline marks the entire hazardous strip even while the fill is moving.
    const b = g.boss;
    if (b?.evade) {
      const from = this.cam.project(b.x, b.y), to = this.cam.project(b.evade.x, b.evade.y);
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = '#ffbb77';
      ctx.lineWidth = 3;
      ctx.setLineDash([8, 6]);
      ctx.beginPath(); ctx.moveTo(from.x, from.y); ctx.lineTo(to.x, to.y); ctx.stroke();
      ctx.setLineDash([]);
      ctx.translate(to.x, to.y);
      ctx.beginPath(); ctx.ellipse(0, 0, b.r * to.s, b.r * to.s * 0.5, 0, 0, 2 * Math.PI); ctx.stroke();
      ctx.rotate(Math.atan2(to.y - from.y, to.x - from.x));
      ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -9); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (b?.recovery > 0) {
      const s = this.cam.project(b.x, b.y);
      const ratio = b.recovery / g.WT.RECOVERY_S;
      ctx.save();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#74e4c6';
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, (b.r + 18) * s.s, (b.r + 18) * s.s * 0.6, 0, 0, ratio * 2 * Math.PI);
      ctx.stroke();
      ctx.restore();
    }
    if (b && b.tele) {
      const k = b.tele.t / g.WT.TELEGRAPH_S;
      if (b.tele.type === 'rub') eraseBand(ctx, this.cam, g, b.tele, 'warning', k, this.reducedMotion);
      else {
        const s = this.cam.project(b.x, b.y);
        ctx.strokeStyle = `rgba(228,69,31,${0.3 + 0.6 * k})`;
        ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(s.x, s.y, (b.r + 30 * (1 - k)) * s.s, 0, Math.PI * 2); ctx.stroke();
        paperEraserWarning(ctx, s.x, s.y, (b.r + 30) * s.s * 2, k);
      }
    }
    for (const h of g.hazards) {
      if (h.type === 'band') eraseBand(ctx, this.cam, g, h, 'active', h.t / h.life, this.reducedMotion);
    }
  }

  _press(e) {
    if (this.reducedMotion || e.stun > 0) return 0;
    if (e.tele) return 0.22 * (e.tele.t / this.g.WT.TELEGRAPH_S) ** 2;
    const band = this.g.hazards.find(h => h.type === 'band');
    return band ? 0.22 * (1 - band.t / band.life) : 0;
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
      if (vp && e.kind === 'cube') { drawPaperCube(ctx,this.cam,e); continue; }
      if (vp && this._model(ctx, e)) continue; // drawn in 3D; otherwise the 2D sprite below
      const s = this.cam.project(e.x, e.y, h + (vp ? e.r * 0.6 : 0));
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.scale(s.s, s.s);
      if (this.blastUntil > this.clock && KINDS[e.kind].harm) {
        ctx.beginPath();
        if (e.kind === 'pixel') ctx.rect(-e.r - 1, -e.r - 1, 2 * e.r + 2, 2 * e.r + 2);
        else ctx.arc(0, 0, e.r + 2, 0, Math.PI * 2);
        ctx.strokeStyle = '#181a27';
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      if (e.kind === 'brush') {
        const pose = brushPose(e, g, this.reducedMotion);
        ctx.rotate(pose.angle);
        brushCue(ctx, e, g, pose);
      }
      if (KINDS[e.kind].boss) {
        const compression = this._press(e);
        ctx.translate(0, compression * e.r * 0.55);
        ctx.scale(1, 1 - compression);
      }
      const key = spriteKey(e, this.sprites.has);
      if (g.inkRoom && canReturnInk(e)) drawInkArrow(ctx, Math.atan2(e.vy, e.vx));
      else if (key) this._pixelSprite(ctx, e, this.sprites.get(key));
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
      pose.press = this._press(e);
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
    let lastHint;
    const say = (text, x, y, color) => {
      ctx.font = '700 12px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = dark ? '#2A2A2E' : PALETTE.paper;
      const half = ctx.measureText(text).width / 2 + 6;
      x = Math.max(a.x + half, Math.min(a.x + a.w - half, x)); // a hint at the edge stays readable
      if (dark) {
        y = clamp(y, a.y + 12, a.y + a.h - 12);
        if (lastHint && Math.abs(lastHint.y - y) < 20 && Math.abs(lastHint.x - x) < lastHint.half + half) {
          y = lastHint.y + (lastHint.y + 32 > a.y + a.h ? -20 : 20);
        }
        lastHint = { x, y, half };
      }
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
        // A valid empty loop would still miss the highlighted word.
        const canClose = g.trail.closableStart(p.x, p.y) && captures([...g.trail.points, p], best.x, best.y);
        say(canClose ? COPY.guide.snap : COPY.guide.firstLoop, best.x, best.y - ry - 16,
          canClose ? PALETTE.cobalt : PALETTE.vermilion);
        if (!canClose) say(COPY.guide.life(g.trail.o.life), best.x, best.y + ry + 12, PALETTE.ink);
      }
    }

    let exit = null;
    for (const e of g.entities) {
      const K = KINDS[e.kind];
      if (e.dead || !K.ui) continue;
      if (K.exit) exit = e;
      const showLock = e.kind === 'gizmo' && g.boss && g.boss.hp <= g.WT.PHASE_TWO_HP &&
        !g.boss.locked && !g.boss.exposed;
      const hint = showLock ? COPY.guide.lockTool : COPY.guide.ui[e.kind];
      // Easy keeps the line under a tool after its first use; an exit never needed the reminder dropped.
      const repeat = g.T.GUIDE?.TOOL_HINTS_REPEAT && !K.exit;
      if ((!showLock && !repeat && g.usedUi.has(e.kind)) || !hint) continue;
      const s = this.cam.project(e.x, e.y);
      say(hint, s.x, s.y + (e.r + 24) * s.s, K.exit ? PALETTE.vermilion : (dark ? '#8FB4F0' : PALETTE.cobalt));
    }

    // The way out, when it is not next to the player: a chevron on the player's side pointing at it. In
    // VIEWPORT there is no exit: until the first pillar the chevron points at the Extrude button instead.
    const first = exit || (g.usedUi.has('extrude') ? null : g.entities.find(e => e.kind === 'extrude' && !e.dead));
    const tool = first ? null : toolPointer(g); // Easy: the tool worth walking to, in the tool colour
    const goal = first || tool;
    if (goal) {
      const from = this.cam.project(p.x, p.y), to = this.cam.project(goal.x, goal.y);
      const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy);
      if (d > (exit ? 220 : 120)) {
        const beat = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 6);
        ctx.save();
        ctx.translate(from.x + dx / d * (40 + beat * 8), from.y + dy / d * (40 + beat * 8));
        ctx.rotate(Math.atan2(dy, dx));
        ctx.fillStyle = tool ? (dark ? '#8FB4F0' : PALETTE.cobalt) : PALETTE.vermilion;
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
      const pop = !this.reducedMotion && b.t < 0.08 ? 1 + (0.08 - b.t) * 5 : 1;
      ctx.globalAlpha = 1 - k * k;
      ctx.font = b.accent ? `800 19px ${SANS}` : `900 ${Math.round((b.big ? 30 : 22) * pop)}px ${SANS}`;
      // A word about something at the edge (an exit in a corner) stays whole inside the canvas.
      const half = ctx.measureText(b.text).width / 2 + 8;
      const x = Math.max(a.x + half, Math.min(a.x + a.w - half, b.x));
      const shift = this.reducedMotion ? 0 : b.accent ? b.direction * k * 14 : -k * 30;
      const y = clamp(b.y + shift, a.y + 26, a.y + a.h - 20);
      if (b.accent) {
        ctx.fillStyle = '#191c24';
        roundRect(ctx, x - half, y - 16, half * 2, 32, 4);
        ctx.fill();
        ctx.fillStyle = b.accent;
        ctx.fillRect(x - half, y - 14, 3, 28);
        ctx.fillStyle = PALETTE.paper;
        ctx.fillText(b.text, x, y);
        continue;
      }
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
    const y = a.y + a.h + 20;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    ctx.font = MONO;
    ctx.fillStyle = PALETTE.paper;
    vitals(ctx, g);
    ctx.fillText(COPY.hud.score(g.score), 313, y, 128);
    ctx.fillText(COPY.hud.multiplier(g.multiplier), 451, y);
    const gx = 510, gw = 245;
    let bx = 763; // buffs start here, or after the boss pips when those run wider than the gauge
    if (g.window.exitKind) {
      const k = clamp(g.rip / g.WT.RIP_GOAL, 0, 1);
      const pct = Math.floor(k * 100);
      let label = COPY.hud.tear(pct, g.window.exitLabel);
      if (g.exitSpawned) label = COPY.hud.exitOpen(g.window.exitLabel);
      else if (g.windowName === 'paint' && g.windowTime >= g.WT.SOFT_CAP_S) label = COPY.hud.rescue;
      else if (g.loopBoost > 1) label = COPY.hud.boost(pct, g.loopBoost);
      ctx.save();
      ctx.fillStyle = g.exitSpawned ? '#ffab82' : PALETTE.paper;
      ctx.fillText(label, gx, y - 4, gw);
      ctx.fillStyle = '#515565';
      ctx.fillRect(gx, y + 7, gw, 4);
      ctx.fillStyle = g.exitSpawned ? '#ffab82' : '#74e4c6';
      ctx.fillRect(gx, y + 7, gw * k, 4);
      ctx.restore();
    } else if (g.boss) {
      const name = g.boss.hp <= g.WT.PHASE_TWO_HP ? COPY.hud.phaseTwo : COPY.hud.boss;
      ctx.fillText(name, gx, y);
      const px = gx + ctx.measureText(name).width + 12;
      for (let i = 0; i < g.boss.maxHp; i++) {
        ctx.fillStyle = i < g.boss.hp ? PALETTE.vermilion : 'rgba(236,231,220,0.25)';
        ctx.fillRect(px + i * 34, y - 6, 28, 12);
      }
      bx = Math.max(bx, px + g.boss.maxHp * 34 + 6);
    }
    ctx.fillStyle = g.player.dashCd > 0 ? '#b4b7c3' : '#74e4c6';
    ctx.fillText(COPY.studio.dash, 1026, y);
    ctx.fillRect(1068, y - 2, 49 * clamp(1 - g.player.dashCd / g.T.DASH_CD, 0, 1), 4);
    // buffs
    ctx.font = 'bold 12px system-ui';
    for (const [k, label] of Object.entries(COPY.hud.buffs)) {
      if (g.buffs[k] <= 0) continue;
      ctx.fillStyle = '#91b7ff';
      const message = `${label} ${g.buffs[k].toFixed(1)}`;
      const width = Math.min(ctx.measureText(message).width, 79);
      ctx.fillText(message, bx, y, width);
      bx += width + 8;
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cdd2dd';
    ctx.font = MONO;
    ctx.fillText(COPY.hud.progress(WINDOW_ORDER.indexOf(g.windowName) + 1, WINDOW_ORDER.length, formatTime(g.time)), a.x + a.w, y);
  }

  _drawRip(ctx) {
    const r = this.rip;

    const k = clamp(1 - this.g.ripTimer / this.g.T.RIP_S, 0, 1);
    const e = this.reducedMotion ? 1 : smooth(Math.min(1,k*1.9));
    const next = WINDOWS[r.to];
    // what is behind: the next program, waiting
    ctx.fillStyle = next ? THEME[r.to].page : '#D9D1BF';
    ctx.fillRect(0, 0, this.g.W, this.g.H);
    if (next) {
      const bg = this.bg.get(r.to);
      if (bg) {
        ctx.globalAlpha = 0.54;
        ctx.drawImage(bg, 0, 0, this.g.W, this.g.H);
        ctx.globalAlpha = 1;
      }
      transitionArt(ctx, r, k, this.reducedMotion);
      ctx.font = `900 46px ${SANS}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.globalAlpha = this.reducedMotion ? 1 : smooth(clamp((k - .46) / .17, 0, 1));
      ctx.fillStyle = r.to === 'viewport' ? PALETTE.paper : PALETTE.ink;
      ctx.fillText(next.title.split('— ')[1], this.g.W / 2, this.g.H / 2 - 10);
      ctx.font = `600 18px ${SANS}`;
      ctx.fillText(COPY.rip(next), this.g.W / 2, this.g.H / 2 + 34);
      if (this.ripNote) {
        ctx.font = `800 17px ${SANS}`;
        ctx.fillStyle = r.to === 'viewport' ? '#ffe19a' : PALETTE.cobalt;
        ctx.fillText(this.ripNote, this.g.W / 2, this.g.H / 2 + 68);
      }
      ctx.globalAlpha = 1;
    }
    // the old window torn along a jagged line through the exit, halves flying apart
    const tearX = clamp(r.x, 200, this.g.W - 200);
    const jag = (y) => tearX + Math.sin(y * 0.09) * 14 + Math.sin(y * 0.031) * 22;
    // Move each clipping path with its sheet. Leave a bright torn fibre edge.
    if (!this.reducedMotion) for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(side * e * Math.max(tearX, this.g.W - tearX), e * 60);
      ctx.rotate(side * e * 0.08);
      ctx.beginPath();
      const edge = side < 0 ? 0 : this.g.W;
      ctx.moveTo(edge, 0);
      for (let y = 0; y <= this.g.H; y += 6) ctx.lineTo(jag(y) + 4 * Math.sin(y * 7), y);
      ctx.lineTo(edge, this.g.H);
      ctx.closePath();
      ctx.strokeStyle = '#fff9ec';
      ctx.lineWidth = 11;
      ctx.shadowColor = '#11182777';
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.clip();
      ctx.drawImage(this.ripSnap, 0, 0);
      ctx.restore();
    }
    if (r.to === 'viewport' && this.g.paperImprint) this._foldPaintPaper(ctx);
  }

  _foldPaintPaper(ctx) {
    const g = this.g;
    const p = clamp(1 - g.ripTimer / g.T.RIP_S, 0, 1);
    const reveal = smooth(clamp((p - 0.16) / 0.2, 0, 1));
    const fold = this.reducedMotion ? 0.8 : 0.8 * smooth(clamp((p - 0.37) / 0.39, 0, 1));
    const slide = this.reducedMotion ? 0 : smooth(clamp((p - 0.76) / 0.24, 0, 1));
    const x = g.W / 2 + (PAPER_IN_VIEWPORT.x - g.W / 2) * slide;
    const y = 210 + (PAPER_IN_VIEWPORT.y - 210) * slide;
    ctx.save();
    ctx.globalAlpha = reveal;
    drawFoldedPaper(ctx, g.paperImprint, x, y, 170 - 150 * slide, fold, { texture: true });
    ctx.globalAlpha *= 1 - slide;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `700 15px ${SANS}`;
    const labelWidth = ctx.measureText(COPY.paper.loop).width + 22;
    ctx.fillStyle = '#312A22';
    roundRect(ctx, (g.W - labelWidth) / 2, 301, labelWidth, 26, 4);
    ctx.fill();
    ctx.fillStyle = PALETTE.paper;
    ctx.fillText(COPY.paper.loop, g.W / 2, 314);
    ctx.restore();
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
    const w = 620, h = 540, x = (g.W - w) / 2, y = (g.H - h) / 2, cx = g.W / 2;
    ctx.fillStyle = PALETTE.paper;
    roundRect(ctx, x, y, w, h, 6);
    ctx.fill();
    if (g.won) {
      ctx.save();
      ctx.clip();
      ctx.globalAlpha = 0.24;
      paperBitmap(ctx, 'ending-card.webp', x, y + 30, w, w * 9 / 16);
      ctx.restore();
      if (g.paperImprint) {
        drawPaperTrace(ctx, g.paperImprint, x + 49, y + 247, 63);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = `600 10px ${SANS}`;
        ctx.fillStyle = 'rgba(70, 61, 47, 0.78)';
        ctx.fillText(COPY.paper.imprint, x + 49, y + 290);
      }
    }
    ctx.fillStyle = g.won ? '#305bfa' : '#bc381b';
    ctx.fillRect(x, y, w, 30);
    ctx.fillStyle = PALETTE.paper;
    ctx.font = `700 14px ${SANS}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(g.won ? R.winBar : R.failBar, x + 12, y + 15);
    ctx.textAlign = 'right';
    ctx.fillText((g.route ? COPY.route.result.level : R.level)(COPY.difficulty.names[g.difficulty]), x + w - 12, y + 15);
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
      ctx.fillText((g.route ? COPY.route.result.best : R.best)(view.best), cx, y + 146);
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
    ctx.fillStyle = PALETTE.cobalt;
    ctx.font = `700 15px ${SANS}`;
    ctx.fillText(g.picks.map(p => COPY.build.cards[p.id][0]).join('  ·  '), cx, y + 385);
    if (g.route) {
      // Route mode: the files this run went through, and what it carried out.
      const kit = kitNames(g);
      ctx.fillStyle = 'rgba(20,20,20,0.72)';
      ctx.font = `600 13px ${SANS}`;
      const chosen = pathNames(g), parts = [];
      if (chosen.length) parts.push(COPY.route.result.path(chosen.join('  →  ')));
      if (kit.length) parts.push(COPY.route.result.kit(kit.join('  ·  ')));
      ctx.fillText(parts.join('      '), cx, y + 407, w - 60); // one line: the stamps start right below
    }
    const tip = tipWindow(g);
    if (tip) {
      ctx.fillStyle = PALETTE.cobalt;
      ctx.font = `600 14px ${SANS}`;
      ctx.fillText(R.tips[tip], cx, y + h - 82, w - 42);
    } else {
      // A stamp earned in an earlier run on this difficulty stays on the card, in pencil.
      const before = (view.stamps?.kept ?? []).filter(k => !(view.stamps.fresh ?? []).includes(k));
      stampsFor(g).forEach((st, i) => {
        const c = R.stamps[st.key];
        const kept = !st.earned && before.includes(st.key);
        const how = kept ? R.stampKept : typeof c.how === 'function' ? c.how(st.need) : c.how;
        this._stamp(ctx, cx + (i - 1) * 190, y + h - 96, c.name, how, st.earned, i, kept);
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
  _stamp(ctx, cx, cy, name, how, earned, i, kept = false) {
    const w = 168, h = 38;
    ctx.save();
    ctx.translate(cx, cy);
    if (earned) ctx.rotate([-0.07, 0.04, -0.03][i % 3]);
    const col = earned ? PALETTE.vermilion : kept ? 'rgba(20,20,20,0.62)' : 'rgba(20,20,20,0.28)';
    ctx.strokeStyle = col;
    ctx.fillStyle = col;
    ctx.lineWidth = earned ? 3 : 1.5;
    if (!earned && !kept) ctx.setLineDash([5, 4]);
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
    ctx.fillStyle = earned ? PALETTE.ink : kept ? 'rgba(20,20,20,0.62)' : 'rgba(20,20,20,0.45)';
    ctx.font = '600 11px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(how, cx, cy + 34);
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
  textline(ctx, e) {
    ctx.font = '600 15px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = e.starter ? '#bbd4ff' : '#d7e2f1';
    ctx.fillRect(-e.w / 2, -e.h / 2, e.w, e.h);
    ctx.fillStyle = 'rgba(20,20,20,0.75)';
    ctx.fillText(e.text, 0, 1);
    ctx.fillStyle = '#305bfa';
    ctx.fillRect(-e.w / 2, -e.h / 2, 2, e.h);
    ctx.fillRect(e.w / 2 - 2, -e.h / 2, 2, e.h);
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
  brush(ctx, e) {
    ctx.fillStyle = PALETTE.ochre;
    ctx.fillRect(-4, -4, 8, 30);
    ctx.fillStyle = '#9b9b9b';
    ctx.fillRect(-6, -10, 12, 8);
    ctx.fillStyle = PALETTE[e.color];
    ctx.beginPath();
    ctx.moveTo(-8, -10); ctx.quadraticCurveTo(0, -34, 8, -10); ctx.closePath();
    ctx.fill();
  },
  paint: wetDrop,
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
