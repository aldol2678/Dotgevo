import { PALETTE, clamp } from './rng.js';

import { paperBitmap, paperEraserWarning } from './paper-assets.js';

// Boss stage 1. The eraser and the player take turns: it attacks once, then stops and bares
// its heart. Nothing it owns can hurt the eye while the heart is open. Its numbers are the
// stage's entry in balance.json (`boss.stages`).

const PATTERNS = ['sweep', 'charge', 'crumbs'];
const SWEEP_REACH = 34; // how far from its path the eraser rubs out trail
const CHARGE_REACH = 25; // added to the eye radius while it dashes
const RUBBER = '#d3b5ac';
const WARNING = '#9b3b32';

function distanceToSegment(x, y, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = clamp(((x - a.x) * dx + (y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

// The lasso experiment's free-paper and wall-clearance checks also apply to a required encounter.
// Place the next heart within reach of the eye on a patch large enough for a real, fresh loop.
function findHeart(stage) {
  const candidates = [];
  for (let y = 112; y <= stage.H - 104; y += 92) {
    for (let x = 116; x <= stage.W - 104; x += 92) {
      if (stage.b.P2_WALLS.some(w => x >= Math.min(w.x1, w.x2) - 68 && x <= Math.max(w.x1, w.x2) + 68 &&
          y >= Math.min(w.y1, w.y2) - 68 && y <= Math.max(w.y1, w.y2) + 68)) continue;
      candidates.push({ x, y, distance: Math.hypot(x - stage.x, y - stage.y) });
    }
  }
  candidates.sort((a, b) => a.distance - b.distance);
  const cell = stage.maskCell;
  for (const point of candidates) {
    let free = 0;
    for (let dy = -48; dy < 48; dy += cell) {
      const row = Math.floor((point.y + dy) / cell) * stage.maskW;
      for (let dx = -48; dx < 48; dx += cell) {
        if (!stage.closedMask[row + Math.floor((point.x + dx) / cell)]) free += cell * cell;
      }
    }
    if (free >= stage.b.P2_CLOSE_MIN * 1.5) return { x: point.x, y: point.y, traceOnly: false };
  }
  // A completely inked page cannot yield a fresh face. Drawing on the eraser can still
  // strike its heart; this does not award a face, score, parts, purification or ink.
  const nearest = candidates[0] ?? { x: stage.W / 2, y: stage.H / 2 };
  return { x: nearest.x, y: nearest.y, traceOnly: true };
}

export class Eraser {
  constructor(stage, rules) {
    this.rules = rules;
    this.hp = rules.HP;
    this.misses = 0;
    this.attacks = 0;
    this.caught = false;
    this.volleyed = false;
    this.age = 0;
    this.flinch = 0;
    this.pattern = null;
    this.turn = 'enter';
    this.turnAge = 0;
    this.W = stage.W;
    this.H = stage.H;
    this.heart = findHeart(stage);
    this.to = this._onPaper({ x: this.heart.x + 70, y: this.heart.y - 62 });
    this.from = { x: stage.W + 90, y: this.to.y };
    this.body = { ...this.from };
  }

  chooseHeart(stage) {
    this.heart = findHeart(stage);
  }

  /** The heart can be struck. */
  get exposed() {
    return this.hp > 0 && this.turn === 'open';
  }

  /** The heart is about to open: a loop closed now is held until it does. */
  get opening() {
    return this.hp > 0 && this.turn === 'telegraph';
  }

  /** Each opening missed in a row makes the next one longer. */
  get window() {
    const r = this.rules;
    return Math.min(r.WEAK_WINDOW_MAX_S, r.WEAK_WINDOW_S + this.misses * r.WEAK_MISS_BONUS_S);
  }

  /** After enough misses the heart stays open until it is struck. */
  get held() {
    const after = this.rules.WEAK_HOLD_AFTER_MISSES;
    return after != null && this.misses >= after;
  }

  _onPaper(p) {
    return { x: clamp(p.x, 70, this.W - 70), y: clamp(p.y, 50, this.H - 50) };
  }

  _setTurn(turn) {
    this.turn = turn;
    this.turnAge = 0;
  }

  _moveBody(t) {
    const progress = clamp(t, 0, 1);
    this.body.x = this.from.x + (this.to.x - this.from.x) * progress;
    this.body.y = this.from.y + (this.to.y - this.from.y) * progress;
  }

  /** Slide in from the torn edge during the stage's name card. `progress` runs 0..1. */
  enter(progress) {
    this._moveBody(1 - (1 - clamp(progress, 0, 1)) ** 3);
  }

  /** The name card is gone. The first thing the eraser does is show what to aim for. */
  begin() {
    this._moveBody(1);
    this._setTurn('telegraph');
  }

  _attackSeconds(pattern) {
    const r = this.rules;
    if (pattern === 'sweep') return r.SWEEP_WARN_S + r.SWEEP_S;
    if (pattern === 'charge') return r.CHARGE_WARN_S + r.CHARGE_S;
    return r.CRUMB_WARN_S + r.CRUMB_REST_S;
  }

  _beginAttack(stage) {
    this._setTurn('attack');
    this.caught = false;
    this.volleyed = false;
    this.connected = false;
    this.pattern = PATTERNS[this.attacks % PATTERNS.length];
    this.attacks += 1;
    stage.game.eraserExe?.say(this.pattern);
    this.from = { ...this.body };
    if (this.pattern === 'sweep') {
      // Rub straight across the heart's patch and stop on its far side.
      const dx = this.heart.x - this.body.x;
      const dy = this.heart.y - this.body.y;
      const d = Math.hypot(dx, dy);
      const ux = d ? dx / d : -1;
      const uy = d ? dy / d : 0;
      this.to = this._onPaper({ x: this.heart.x + ux * 94, y: this.heart.y + uy * 94 });
    } else if (this.pattern === 'charge') {
      this.to = { x: stage.x, y: stage.y }; // the aim locks as the warning appears
      stage.game.audio.playLunge?.();
    } else {
      this.to = { ...this.body };
    }
  }

  _sweep(stage, previous) {
    // Keep only the still-connected suffix. Rejoining separated points would draw a phantom edge.
    let cut = -1;
    for (let i = 0; i < stage.trail.length; i++) {
      const p = stage.trail[i];
      if (distanceToSegment(p.x, p.y, previous, this.body) < SWEEP_REACH) cut = i;
    }
    if (cut >= 0) {
      // What it rubs out stays on the page as a faint mark the player can restore.
      stage.rubOut?.(stage.trail.slice(0, cut + 1));
      stage.trail.splice(0, cut + 1);
      if (!stage.trail.length) stage.trail.push({ x: stage.x, y: stage.y, age: 0 });
      stage.trailLen = 0;
      for (let i = 1; i < stage.trail.length; i++) {
        stage.trailLen += Math.hypot(stage.trail[i].x - stage.trail[i - 1].x,
          stage.trail[i].y - stage.trail[i - 1].y);
      }
    }
    if (stage.ward && distanceToSegment(stage.ward.x, stage.ward.y, previous, this.body) < stage.ward.r + SWEEP_REACH - 2) {
      stage.ward = null;
    }
  }

  _attack(stage) {
    const r = this.rules;
    const t = this.turnAge;
    const previous = { ...this.body };
    if (this.pattern === 'sweep') {
      if (t < r.SWEEP_WARN_S) return;
      this._moveBody((t - r.SWEEP_WARN_S) / r.SWEEP_S);
      this._sweep(stage, previous);
    } else if (this.pattern === 'charge') {
      if (t < r.CHARGE_WARN_S) return;
      if (!this.volleyed) {
        this.volleyed = true;
        stage.game.audio.playDash?.();
      }
      this._moveBody((t - r.CHARGE_WARN_S) / r.CHARGE_S);
      if (distanceToSegment(stage.x, stage.y, previous, this.body) <= stage.b.P2_EYE_R + CHARGE_REACH) {
        if (stage._damageEye(true)) this.connected = true;
      }
    } else if (!this.volleyed && t >= r.CRUMB_WARN_S) {
      this.volleyed = true;
      for (let i = 0; i < r.CRUMB_COUNT; i++) {
        const a = i * Math.PI * 2 / r.CRUMB_COUNT;
        stage.bullets.push({ x: this.body.x, y: this.body.y, vx: r.CRUMB_SPEED * Math.cos(a),
          vy: r.CRUMB_SPEED * Math.sin(a), r: 5, life: r.CRUMB_LIFE_S, crumb: true,
          speed: r.CRUMB_SPEED, homingBelow: r.CRUMB_LIFE_S - 0.4 });
      }
    }
    if (t >= this._attackSeconds(this.pattern)) {
      // A charge that found no one is reported before the heart starts to glow.
      if (this.pattern === 'charge' && !this.connected) stage.game.eraserExe?.say('dodged');
      this._setTurn('telegraph');
    }
  }

  /** The player's turn starts with a clean page: crumbs still in the air drop where they are. */
  _settleCrumbs(stage) {
    for (let i = stage.bullets.length - 1; i >= 0; i--) {
      const b = stage.bullets[i];
      if (!b.crumb) continue;
      stage.game.particles.burst(b.x, b.y, 3, 'pencil', 40, 'scrap', 0.35);
      stage.bullets.splice(i, 1);
    }
  }

  update(dt, stage) {
    if (!this.hp || this.turn === 'enter') return;
    this.age += dt;
    this.flinch = Math.max(0, this.flinch - dt);
    this.turnAge += dt;
    if (this.turn === 'telegraph') {
      if (this.turnAge >= this.rules.WEAK_TELEGRAPH_S) {
        this._setTurn('open');
        this._settleCrumbs(stage);
        stage.game.audio.playToast?.();
        // A heart that will stay open is said differently; both lines agree with the bottom hint.
        stage.game.eraserExe?.say(this.held ? 'stuck' : 'heart');
      }
    } else if (this.turn === 'open') {
      if (!this.held && this.turnAge >= this.window) {
        this.misses += 1;
        this._beginAttack(stage);
      }
    } else if (this.turn === 'recoil') {
      if (this.turnAge >= this.rules.RECOIL_S) this._beginAttack(stage);
    } else {
      this._attack(stage);
    }
  }

  hit(stage) {
    if (!this.exposed) return false;
    this.hp -= 1;
    this.misses = 0;
    this.caught = false;
    this.flinch = 0.5;
    const { x, y } = this.heart;
    stage.game.audio.playPaperCue?.('eraser');
    stage.game.paperEffects?.add('eraserImpact', this.body.x, this.body.y, 130);
    const particles = stage.game.particles;
    particles.ring(x, y, 68, 'vermilion', 0.45);
    particles.ring(x, y, 104, 'vermilion', 0.6);
    particles.burst(x, y, 12, 'vermilion', 190, 'scrap', 0.5);
    particles.burst(this.body.x, this.body.y, 10, RUBBER, 170, 'scrap', 0.6);
    particles.floatText(x, y - 62, this.hp ? 'Heart ' + (this.rules.HP - this.hp) + '/' + this.rules.HP : 'Eraser cleared',
      'vermilion', 0.9);
    stage.game.track('eraser_hit', { hp: this.hp, timeMs: Math.round(stage.game.timeMs) });
    if (this.hp) {
      this._setTurn('recoil');
      this.chooseHeart(stage);
    } else {
      this._setTurn('down');
    }
    return true;
  }

  hint() {
    if (this.turn === 'open') {
      return this.held ? 'The eraser is worn out — loop its heart, no rush' : 'Heart open! Close a loop around it';
    }
    if (this.turn === 'telegraph') {
      return this.caught ? 'Loop closed — the heart opens inside it' : 'Heart opening — draw a loop around it';
    }
    if (this.turn === 'recoil') return 'Hit! The heart moved — find it again';
    if (this.turn === 'attack') {
      if (this.pattern === 'charge') return 'Step off the dashed lane before it charges';
      if (this.pattern === 'crumbs') return 'Roll away from the paper crumbs';
      return 'It rubs out your trail — wait for the heart to glow';
    }
    return 'Loop its heart when it glows red';
  }

  /** Seconds until the heart can next be struck. */
  _opensIn() {
    const r = this.rules;
    if (this.turn === 'open' || this.turn === 'down') return 0;
    if (this.turn === 'telegraph') return r.WEAK_TELEGRAPH_S - this.turnAge;
    if (this.turn === 'attack') return this._attackSeconds(this.pattern) - this.turnAge + r.WEAK_TELEGRAPH_S;
    if (this.turn === 'recoil') {
      return r.RECOIL_S - this.turnAge + this._attackSeconds(PATTERNS[this.attacks % PATTERNS.length]) + r.WEAK_TELEGRAPH_S;
    }
    return r.WEAK_TELEGRAPH_S;
  }

  state() {
    return { hp: this.hp, turn: this.turn, pattern: this.pattern, exposed: this.exposed, held: this.exposed && this.held,
      caught: this.caught, heart: { ...this.heart }, misses: this.misses, window: this.window,
      opensIn: Math.max(0, this._opensIn()) };
  }

  _renderWarning(ctx) {
    const r = this.rules;
    const t = this.turnAge;
    const dx = this.to.x - this.from.x;
    const dy = this.to.y - this.from.y;
    const length = Math.hypot(dx, dy);
    if (this.pattern === 'charge' && t <= r.CHARGE_WARN_S && length > 1) {
      // The lane is exactly as wide as the dash reaches. It beats faster as the dash nears.
      const urgency = t / r.CHARGE_WARN_S;
      const beat = 0.5 + 0.5 * Math.sin(t * (10 + urgency * 22));
      ctx.save();
      ctx.translate(this.from.x, this.from.y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.fillStyle = WARNING;
      ctx.globalAlpha = 0.16 + 0.18 * beat * urgency + 0.08 * urgency;
      ctx.fillRect(0, -31, length, 62);
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = WARNING;
      ctx.lineWidth = 5;
      ctx.setLineDash([12, 8]);
      ctx.lineDashOffset = -t * 60;
      ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(length, 0); ctx.stroke();
      ctx.setLineDash([]);
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, -31); ctx.lineTo(length, -31); ctx.moveTo(0, 31); ctx.lineTo(length, 31); ctx.stroke();
      ctx.fillStyle = WARNING;
      ctx.beginPath(); ctx.moveTo(length + 16, 0); ctx.lineTo(length - 6, -14); ctx.lineTo(length - 6, 14); ctx.closePath(); ctx.fill();
      ctx.restore();
    } else if (this.pattern === 'sweep' && t <= r.SWEEP_WARN_S + r.SWEEP_S && length > 1) {
      // A rubbed strip shows which part of the page is about to lose its pencil line.
      ctx.save();
      ctx.translate(this.from.x, this.from.y);
      ctx.rotate(Math.atan2(dy, dx));
      ctx.globalAlpha = 0.28 * Math.min(1, t / 0.2);
      ctx.fillStyle = PALETTE.paperShade;
      ctx.fillRect(0, -SWEEP_REACH, length, SWEEP_REACH * 2);
      ctx.globalAlpha = 0.6;
      ctx.strokeStyle = PALETTE.pencil;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 7]);
      ctx.beginPath();
      ctx.moveTo(0, -SWEEP_REACH); ctx.lineTo(length, -SWEEP_REACH);
      ctx.moveTo(0, SWEEP_REACH); ctx.lineTo(length, SWEEP_REACH);
      ctx.stroke();
      ctx.setLineDash([]);
      for (let x = 18; x < length; x += 26) {
        ctx.beginPath(); ctx.moveTo(x - 8, SWEEP_REACH - 8); ctx.lineTo(x + 8, -SWEEP_REACH + 8); ctx.stroke();
      }
      ctx.restore();
    }
  }

  _renderBody(ctx) {
    const r = this.rules;
    const warming = this.turn === 'attack' && !this.volleyed &&
      (this.pattern === 'charge' ? this.turnAge < r.CHARGE_WARN_S : this.pattern === 'crumbs');
    const tired = this.turn === 'open' || this.turn === 'telegraph';
    let x = this.body.x;
    let y = this.body.y;
    if (warming) {
      x += Math.sin(this.age * 70) * 2.2;
      y += Math.cos(this.age * 55) * 1.6;
    }
    if (tired) y += Math.sin(this.age * 5) * 2.5;
    if (this.flinch > 0) {
      const kick = this.flinch / 0.5;
      x += (this.body.x >= this.heart.x ? 1 : -1) * 16 * kick * kick;
      y -= 10 * kick * kick;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(-0.15 + (this.flinch > 0 ? Math.sin(this.flinch * 40) * 0.12 : 0) + (tired ? 0.05 : 0));
    ctx.save();
    ctx.rotate(Math.PI / 4);
    const hasPaperSprite = paperBitmap(ctx, 'boss-eraser.png', -48, -48, 96, 96);
    ctx.restore();
    if (!hasPaperSprite) {
      ctx.fillStyle = 'rgba(20, 20, 20, 0.16)';
      ctx.fillRect(-48, -17, 104, 46);
      ctx.fillStyle = this.flinch > 0.3 ? '#f2e3de' : RUBBER;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.fillRect(-52, -23, 104, 46); ctx.strokeRect(-52, -23, 104, 46);
      ctx.fillStyle = PALETTE.paperShade; ctx.fillRect(12, -22, 39, 44);
      ctx.strokeRect(12, -23, 40, 46);
    }
    // One crack for every heart already lost.
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    for (let i = 0; i < r.HP - this.hp; i++) {
      const cx = -40 + i * 17;
      ctx.beginPath();
      ctx.moveTo(cx, -23); ctx.lineTo(cx + 6, -9); ctx.lineTo(cx - 2, 2); ctx.lineTo(cx + 5, 23);
      ctx.stroke();
    }
    for (let i = 0; i < r.HP; i++) {
      ctx.fillStyle = i < this.hp ? PALETTE.vermilion : PALETTE.pencil;
      ctx.fillRect(-43 + i * 16, -4, 10, 8);
    }
    if (warming) {
      const warningTime = this.pattern === 'charge' ? r.CHARGE_WARN_S : r.CRUMB_WARN_S;
      paperEraserWarning(ctx, 0, 0, 154, this.turnAge / warningTime);
      ctx.fillStyle = WARNING;
      ctx.font = '800 22px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText('!', 0, -32);
    }
    ctx.restore();
  }

  _renderHeart(ctx) {
    const r = this.rules;
    const { x, y } = this.heart;
    const open = this.exposed;
    const opening = this.opening;
    ctx.save();
    ctx.translate(x, y);
    if (open || opening) {
      const glow = open ? 1 : this.turnAge / r.WEAK_TELEGRAPH_S;
      const pulse = 0.5 + 0.5 * Math.sin(this.age * 9);
      ctx.fillStyle = PALETTE.vermilion;
      ctx.globalAlpha = (0.1 + 0.08 * pulse) * glow;
      ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.fill();
      // Where a loop of the right size would run.
      ctx.globalAlpha = 0.55 * glow;
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 7]);
      ctx.lineDashOffset = -this.age * 24;
      ctx.beginPath(); ctx.arc(0, 0, 44, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
    if (open) {
      // The ring empties as the opening runs out; a held heart keeps a full ring.
      const left = this.held ? 1 : 1 - this.turnAge / this.window;
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 5;
      ctx.beginPath(); ctx.arc(0, 0, 27, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(left, 0, 1)); ctx.stroke();
    } else if (opening) {
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 22, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * clamp(this.turnAge / r.WEAK_TELEGRAPH_S, 0, 1));
      ctx.stroke();
      if (this.caught) {
        ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, 30, 0, Math.PI * 2); ctx.stroke();
      }
    } else {
      ctx.strokeStyle = PALETTE.pencil;
      ctx.lineWidth = 2;
      ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.arc(0, 0, 20, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
    }
    const size = open ? 1.25 + 0.12 * Math.sin(this.age * 9) : 1;
    ctx.scale(size, size);
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(10, 0); ctx.lineTo(0, 12); ctx.lineTo(-10, 0); ctx.closePath();
    ctx.fillStyle = open ? PALETTE.vermilion : PALETTE.paper; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }

  render(ctx) {
    if (!this.hp) return;
    ctx.save();
    if (this.turn === 'attack') this._renderWarning(ctx);
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = PALETTE.pencil;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(this.body.x, this.body.y); ctx.lineTo(this.heart.x, this.heart.y); ctx.stroke();
    ctx.setLineDash([]);
    this._renderBody(ctx);
    this._renderHeart(ctx);
    ctx.restore();
  }
}
