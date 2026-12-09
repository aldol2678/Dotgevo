import { PALETTE, clamp } from './rng.js';
import { Eraser } from './eraser.js';

/**
 * The boss fight at the end of 2D is a list of stages (balance.json `boss.stages`).
 * Each stage runs name card → fight → break-up, and the last break-up opens the vermilion dot.
 *
 * To add a stage: append its numbers to `boss.stages` and register its actor here under the
 * same `id`. An actor is built as `new Actor(stage2d, stageRules)` and provides
 *   hp, heart {x, y, traceOnly}, body {x, y}, exposed, opening, caught,
 *   enter(progress), begin(stage2d), update(dt, stage2d), hit(stage2d) → boolean,
 *   chooseHeart(stage2d), hint(), state(), render(ctx).
 */
export const BOSS_ACTORS = { eraser: Eraser };

const DESK = '#2b2620';
const CARD = '#FBF8F1';
const SCRAP_COLORS = ['#d3b5ac', '#d3b5ac', PALETTE.paperShade, CARD, PALETTE.pencil];

const easeOutBack = (t) => 1 + 2.7 * (t - 1) ** 3 + 1.7 * (t - 1) ** 2;
// A fixed ragged edge: the same tear every time, no per-frame randomness.
const ragged = (i) => 0.72 + 0.28 * Math.abs(Math.sin(i * 12.9898) * 43758.5453 % 1);

export class BossFight {
  constructor(stage, by = 'completeness') {
    this.rules = stage.game.balance.boss;
    this.stages = this.rules.stages;
    this.index = -1;
    this.phase = 'intro';
    this.phaseAge = 0;
    this.age = 0;
    this.beaten = false; // every stage is down; rewards are paid
    this.cleared = false; // the last break-up has finished; the vermilion dot is open
    this.scraps = [];
    this.scrapTarget = null;
    this.tear = null;
    this.actor = null;
    this._enterStage(stage, 0, by);
  }

  get config() {
    return this.stages[this.index];
  }

  /** The weak point a loop has to surround, or null between stages. */
  get heart() {
    return this.phase !== 'defeat' && !this.beaten && this.actor.hp ? this.actor.heart : null;
  }

  /** A loop closed now will land, at once or as the heart opens. */
  get strikeable() {
    return this.phase === 'fight' && (this.actor.exposed || this.actor.opening);
  }

  _enterStage(stage, index, by) {
    const g = stage.game;
    this.index = index;
    this.phase = 'intro';
    this.phaseAge = 0;
    this.carded = false;
    this.actor = new BOSS_ACTORS[this.config.id](stage, this.config);
    // A breather before every stage: the page is cleared, nothing attacks, one ink comes back.
    stage.enemies.length = 0;
    stage.bullets.length = 0;
    const ink = Math.min(g.balance.common.INK_MAX, g.ink + this.rules.ENTRY_INK);
    if (ink > g.ink) {
      g.ink = ink;
      g.particles.floatText(stage.x, stage.y - 26, '+1 ink', 'ink', 1.1);
    }
    this.tear = { y: clamp(this.actor.body.y, 170, stage.H - 170), open: 0 };
    g.particles.burst(stage.W - 24, this.tear.y, 18, CARD, 210, 'scrap', 0.7);
    // The stage's own window opens with it and stays until the last piece is gone.
    g.eraserExe?.dock(true);
    g.eraserExe?.say('open');
    g.shakeTimer = 0.3;
    g.shakeMag = 5;
    g.audio.playCut?.();
    g.track('boss_stage_start', { stage: index + 1, id: this.config.id, by, timeMs: Math.round(g.timeMs) });
  }

  update(dt, stage) {
    this.age += dt;
    this.phaseAge += dt;
    this._updateScraps(dt, stage);
    if (this.cleared) return;
    if (this.phase === 'intro') {
      const t = this.phaseAge / this.rules.INTRO_S;
      this.tear.open = clamp(this.phaseAge / 0.45, 0, 1);
      this.actor.enter((t - 0.25) / 0.6);
      if (!this.carded && this.phaseAge >= 0.3) {
        this.carded = true;
        stage.game.audio.playToast?.();
      }
      if (t >= 1) {
        this.phase = 'fight';
        this.phaseAge = 0;
        this.actor.begin(stage);
      }
    } else if (this.phase === 'fight') {
      this.actor.update(dt, stage);
      if (stage.game.mode === '2d' && this.actor.caught && this.actor.exposed) this._land(stage);
    } else {
      const last = this.index + 1 >= this.stages.length;
      if (last) this.tear.open = clamp(1 - this.phaseAge / this.rules.DEFEAT_S, 0, 1);
      if (this.phaseAge < this.rules.DEFEAT_S) return;
      if (!last) {
        this._enterStage(stage, this.index + 1, 'stage');
        return;
      }
      this.cleared = true;
      this.tear = null;
      stage._openRedDot();
    }
  }

  /**
   * A loop has closed around the heart. `fresh` is false when the loop only traced the
   * heart on a page with no free paper left.
   */
  strike(stage, fresh = true) {
    const actor = this.actor;
    if (!this.heart) return false;
    if (this.phase === 'fight' && actor.exposed) {
      this._land(stage);
      return true;
    }
    const { x, y } = actor.heart;
    if (this.phase === 'fight' && actor.opening) {
      // Closed a moment early. The loop holds, and the hit lands as the heart opens inside it.
      actor.caught = true;
      stage.game.particles.floatText(x, y - 34, 'Caught', 'vermilion', 0.8);
      stage.game.eraserExe?.say('buffered');
      return true;
    }
    // Far too early: the patch is inked now, so the heart needs a fresh one.
    if (fresh) {
      actor.chooseHeart(stage);
      stage.game.particles.floatText(x, y - 34, 'Too early — wait for the glow', 'pencil', 1.1);
      stage.game.eraserExe?.say('eager');
    }
    return false;
  }

  _land(stage) {
    const actor = this.actor;
    const g = stage.game;
    if (!actor.hit(stage)) return;
    const down = actor.hp === 0;
    const ink = Math.min(g.balance.common.INK_MAX, g.ink + (this.config.HEART_INK ?? 0));
    if (ink > g.ink) {
      g.ink = ink;
      g.particles.floatText(actor.body.x, actor.body.y - 36, '+1 ink', 'ink', 1.1);
      g.audio.playPickup?.(2);
    }
    g.hitstopTimer = Math.max(g.hitstopTimer || 0, down ? 0.16 : 0.08);
    g.shakeTimer = down ? 0.42 : 0.2;
    g.shakeMag = down ? 10 : 6;
    g.flashTimer = down ? 0.3 : 0.14;
    g.flashColor = PALETTE.paper;
    g.audio.playCut?.();
    if (!down) {
      g.eraserExe?.say('struck', actor.rules.HP - actor.hp, actor.rules.HP);
      return;
    }
    g.eraserExe?.say('crash');
    g.eraserExe?.dock(this.index + 1 < this.stages.length);

    const last = this.index + 1 >= this.stages.length;
    g.track('boss_stage_clear', { stage: this.index + 1, id: this.config.id, timeMs: Math.round(g.timeMs) });
    this.phase = 'defeat';
    this.phaseAge = 0;
    stage.bullets.length = 0;
    // The pieces fly to where the page will fold, or to the edge the next stage tears through.
    this._shatter(last ? stage.b.P2_RED_DOT_POS : { x: stage.W - 24, y: this.tear.y });
    g.audio.playFold?.(1);
    if (last) {
      this.beaten = true;
      stage._onBossBeaten();
    }
  }

  /** What a hit from this stage's attacks costs. */
  hitRules() {
    if (this.cleared || this.phase === 'defeat') return null;
    return { spareLastInk: !!this.config.SPARE_LAST_INK, invulnS: this.config.HIT_INVULN_S };
  }

  /** The stage could not take the last ink. It rubs out the line being drawn instead. */
  onSpared(stage) {
    stage.rubOut?.(stage.trail);
    stage.trail = [{ x: stage.x, y: stage.y, age: 0 }];
    stage.trailLen = 0;
    stage.game.particles.floatText(stage.x, stage.y - 26, 'Last drop holds', 'ink', 1.1);
  }

  hint() {
    if (this.phase === 'intro') return `${this.config.name} — ${this.actor.hint()}`;
    if (this.phase === 'fight') return this.actor.hint();
    return this.index + 1 < this.stages.length ? 'Catch your breath — something else is coming'
      : 'It is breaking apart — watch where the pieces go';
  }

  state() {
    const left = this.phase === 'intro' ? this.rules.INTRO_S - this.phaseAge
      : this.phase === 'defeat' ? this.rules.DEFEAT_S - this.phaseAge : 0;
    return { stage: this.index + 1, stages: this.stages.length, id: this.config.id, name: this.config.name,
      phase: this.cleared ? 'cleared' : this.phase, phaseLeft: this.cleared ? 0 : Math.max(0, left) };
  }

  _shatter(target) {
    const { x, y } = this.actor.body;
    this.scrapTarget = { ...target };
    const flight = this.rules.DEFEAT_S;
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * Math.PI * 2;
      const speed = 120 + Math.random() * 260;
      const delay = flight * (0.22 + Math.random() * 0.3);
      this.scraps.push({
        x: x + (Math.random() - 0.5) * 96, y: y + (Math.random() - 0.5) * 40,
        vx: Math.cos(a) * speed, vy: Math.sin(a) * speed - 60,
        rot: Math.random() * Math.PI * 2, spin: (Math.random() - 0.5) * 14,
        w: 10 + Math.random() * 18, h: 6 + Math.random() * 11,
        color: SCRAP_COLORS[i % SCRAP_COLORS.length], shape: i % 3,
        age: 0, delay, fly: Math.max(0.2, flight - delay - Math.random() * 0.12),
        arc: (Math.random() - 0.5) * 150, scale: 1, from: null,
      });
    }
  }

  _updateScraps(dt, stage) {
    if (!this.scraps.length) return;
    const target = this.scrapTarget;
    let arrived = 0;
    for (const s of this.scraps) {
      s.age += dt;
      s.rot += s.spin * dt;
      if (s.age < s.delay) {
        // Thrown outward first, like torn paper losing speed in the air.
        const damp = Math.exp(-3.2 * dt);
        s.x += s.vx * dt; s.y += s.vy * dt;
        s.vx *= damp; s.vy = s.vy * damp + 90 * dt;
        continue;
      }
      if (!s.from) s.from = { x: s.x, y: s.y };
      const t = clamp((s.age - s.delay) / s.fly, 0, 1);
      const pull = t * t * t;
      const dx = target.x - s.from.x, dy = target.y - s.from.y;
      const d = Math.hypot(dx, dy) || 1;
      const bend = Math.sin(t * Math.PI) * s.arc;
      s.x = s.from.x + dx * pull - dy / d * bend;
      s.y = s.from.y + dy * pull + dx / d * bend;
      s.scale = 1 - 0.55 * pull;
      if (t >= 1) { s.done = true; arrived += 1; }
    }
    if (arrived) {
      this.scraps = this.scraps.filter(s => !s.done);
      stage.game.particles.ring(target.x, target.y, 26 + arrived * 6, 'vermilion', 0.3);
    }
  }

  _renderTear(ctx, stage) {
    const tear = this.tear;
    if (!tear || tear.open <= 0) return;
    const steps = 14;
    const edge = [];
    for (let i = 0; i <= steps; i++) {
      const f = i / steps;
      const depth = tear.open * 96 * Math.sin(Math.PI * f) ** 0.7 * ragged(i);
      edge.push({ x: stage.W - depth, y: tear.y - 150 + 300 * f + (i % 2 ? 5 : -4) });
    }
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(stage.W + 4, tear.y - 150);
    for (const p of edge) ctx.lineTo(p.x, p.y);
    ctx.lineTo(stage.W + 4, tear.y + 150);
    ctx.closePath();
    ctx.fillStyle = DESK;
    ctx.fill();
    // The torn rim: a white paper fibre edge with a pencil-thin shadow inside it.
    ctx.lineJoin = 'round';
    ctx.beginPath();
    edge.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 7;
    ctx.stroke();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  _renderScraps(ctx) {
    for (const s of this.scraps) {
      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.rot);
      ctx.scale(s.scale, s.scale);
      ctx.fillStyle = s.color;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1;
      ctx.beginPath();
      if (s.shape === 0) {
        ctx.moveTo(-s.w / 2, -s.h / 2); ctx.lineTo(s.w / 2, -s.h / 3); ctx.lineTo(s.w / 3, s.h / 2); ctx.lineTo(-s.w / 2, s.h / 3);
      } else if (s.shape === 1) {
        ctx.moveTo(-s.w / 2, s.h / 2); ctx.lineTo(0, -s.h / 2); ctx.lineTo(s.w / 2, s.h / 2);
      } else {
        ctx.moveTo(-s.w / 2, -s.h / 2); ctx.lineTo(s.w / 2, -s.h / 2); ctx.lineTo(s.w / 2, s.h / 2); ctx.lineTo(-s.w / 3, s.h / 2);
      }
      ctx.closePath();
      ctx.fill();
      ctx.globalAlpha = 0.5;
      ctx.stroke();
      ctx.restore();
    }
  }

  /** Drawn with the page: the tear, the boss, and its pieces. */
  render(ctx, stage) {
    this._renderTear(ctx, stage);
    if (this.phase !== 'defeat' && !this.cleared) this.actor.render(ctx);
    this._renderScraps(ctx);
  }

  /** Drawn over everything on the page: the stage's name card, then a small tag while it lasts. */
  renderOverlay(ctx, stage) {
    if (this.cleared || this.phase === 'defeat') return;
    const { label, name, tagline } = this.config;
    const cx = stage.W / 2;
    if (this.phase === 'fight') {
      ctx.save();
      ctx.globalAlpha = Math.min(0.85, this.phaseAge / 0.4);
      ctx.font = '700 12px ui-monospace, monospace';
      ctx.textAlign = 'center';
      const text = `${label} · ${name}`;
      const w = ctx.measureText(text).width + 22;
      ctx.fillStyle = CARD;
      ctx.strokeStyle = PALETTE.pencil;
      ctx.lineWidth = 1;
      // Below the editor's title bar, which covers the top edge of the page.
      ctx.fillRect(cx - w / 2, 40, w, 22); ctx.strokeRect(cx - w / 2, 40, w, 22);
      ctx.fillStyle = PALETTE.ink;
      ctx.fillText(text, cx, 55);
      ctx.restore();
      return;
    }
    const T = this.rules.INTRO_S;
    const t = this.phaseAge;
    const drop = easeOutBack(clamp(t / 0.4, 0, 1));
    const leave = clamp((T - t) / 0.3, 0, 1);
    const y = -90 + 236 * drop - (1 - leave) * 70;
    const W = 560, H = 124;
    ctx.save();
    ctx.globalAlpha = leave;
    ctx.translate(cx, y);
    ctx.rotate(-0.022);
    const strip = (dx, dy) => {
      ctx.beginPath();
      ctx.moveTo(-W / 2 + dx, -H / 2 + dy);
      ctx.lineTo(W / 2 + dx, -H / 2 + dy);
      for (let i = 1; i <= 8; i++) ctx.lineTo(W / 2 + dx + (i % 2 ? 9 * ragged(i) : 0), -H / 2 + dy + H * i / 8);
      ctx.lineTo(-W / 2 + dx, H / 2 + dy);
      for (let i = 7; i >= 0; i--) ctx.lineTo(-W / 2 + dx - (i % 2 ? 9 * ragged(i + 9) : 0), -H / 2 + dy + H * i / 8);
      ctx.closePath();
    };
    strip(6, 7);
    ctx.fillStyle = 'rgba(20, 20, 20, 0.2)';
    ctx.fill();
    strip(0, 0);
    ctx.fillStyle = CARD;
    ctx.fill();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = PALETTE.vermilion;
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.fillText(`◆ ${label}`, 0, -34);
    ctx.fillStyle = PALETTE.ink;
    ctx.font = '800 46px ui-monospace, monospace';
    ctx.fillText(name, 0, 10);
    // The underline is brushed on after the card lands.
    const stroke = clamp((t - 0.35) / 0.45, 0, 1);
    const half = Math.min(W / 2 - 40, ctx.measureText(name).width / 2 + 8);
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-half, 22);
    ctx.quadraticCurveTo(-half + half * stroke, 27, -half + 2 * half * stroke, 21);
    ctx.stroke();
    ctx.fillStyle = PALETTE.ink;
    ctx.globalAlpha = leave * 0.8;
    ctx.font = '500 14px ui-monospace, monospace';
    ctx.fillText(tagline, 0, 46);
    ctx.restore();
  }
}
