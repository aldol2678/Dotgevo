import { PALETTE, clamp } from './rng.js';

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
  constructor(stage) {
    this.rules = stage.compB;
    this.hp = this.rules.BOSS_HP;
    this.elapsed = 0;
    this.opensAt = 0.9;
    this.misses = 0;
    this.struck = false;
    this.heart = findHeart(stage);
    this.body = { x: stage.W + 70, y: this.heart.y - 62 };
    this._beginSweep();
  }

  chooseHeart(stage) {
    this.heart = findHeart(stage);
  }

  get exposed() {
    return this.hp > 0 && !this.struck && this.elapsed >= this.opensAt &&
      this.elapsed < this.opensAt + this.rules.BOSS_WEAK_WINDOW_S;
  }

  _beginSweep() {
    this.pattern = 'sweep';
    this.attackAge = 0;
    this.from = { ...this.body };
    this.to = { x: this.heart.x + 70, y: this.heart.y - 62 };
  }

  _moveBody(t) {
    const progress = clamp(t, 0, 1);
    this.body.x = this.from.x + (this.to.x - this.from.x) * progress;
    this.body.y = this.from.y + (this.to.y - this.from.y) * progress;
  }

  _sweep(stage, previous) {
    // Keep only the still-connected suffix. Rejoining separated points would draw a phantom edge.
    let cut = -1;
    for (let i = 0; i < stage.trail.length; i++) {
      const p = stage.trail[i];
      if (distanceToSegment(p.x, p.y, previous, this.body) < 34) cut = i;
    }
    if (cut >= 0) {
      stage.trail.splice(0, cut + 1);
      if (!stage.trail.length) stage.trail.push({ x: stage.x, y: stage.y, age: 0 });
      stage.trailLen = 0;
      for (let i = 1; i < stage.trail.length; i++) {
        stage.trailLen += Math.hypot(stage.trail[i].x - stage.trail[i - 1].x,
          stage.trail[i].y - stage.trail[i - 1].y);
      }
    }
    if (stage.ward && distanceToSegment(stage.ward.x, stage.ward.y, previous, this.body) < stage.ward.r + 32) {
      stage.ward = null;
    }
  }

  update(dt, stage) {
    if (!this.hp) return;
    this.elapsed += dt;
    if (this.elapsed >= this.opensAt + this.rules.BOSS_WEAK_WINDOW_S) {
      this.misses = this.struck ? 0 : this.misses + 1;
      this.opensAt += this.misses >= 2 ? this.rules.BOSS_ASSIST_CYCLE_S : this.rules.BOSS_WEAK_CYCLE_S;
      this.struck = false;
    }
    // The eraser itself stops while the heart is exposed. The charge warning remains visible.
    if (this.elapsed >= this.opensAt && this.elapsed < this.opensAt + this.rules.BOSS_WEAK_WINDOW_S) {
      if (this.pattern === 'charge' && this.attackAge < 0.8) this.attackAge = Math.min(0.8, this.attackAge + dt);
      return;
    }
    this.attackAge += dt;
    const previous = { ...this.body };
    if (this.pattern === 'sweep') {
      this._moveBody(this.attackAge / 0.72);
      this._sweep(stage, previous);
      if (this.attackAge >= 0.72) {
        this.pattern = 'charge';
        this.attackAge = 0;
        this.from = { ...this.body };
        this.to = { x: stage.x, y: stage.y }; // lock the aim before the 0.8 s warning
      }
    } else if (this.pattern === 'charge') {
      if (this.attackAge < 0.8) return;
      this._moveBody((this.attackAge - 0.8) / 0.36);
      if (distanceToSegment(stage.x, stage.y, previous, this.body) <= stage.b.P2_EYE_R + 25) {
        stage._damageEye();
      }
      if (this.attackAge >= 1.16) {
        this.pattern = 'crumbs';
        this.attackAge = 0;
        for (let i = 0; i < 8; i++) {
          const a = i * Math.PI / 4;
          stage.bullets.push({ x: this.body.x, y: this.body.y, vx: 110 * Math.cos(a),
            vy: 110 * Math.sin(a), r: 5, life: 3.4, crumb: true });
        }
      }
    } else if (this.attackAge >= 0.9) {
      this._beginSweep();
    }
  }

  hit(stage) {
    if (!this.exposed) return false;
    this.struck = true;
    this.hp -= 1;
    const { x, y } = this.heart;
    stage.game.particles.ring(x, y, 68, 'vermilion', 0.45);
    stage.game.particles.floatText(x, y - 20, this.hp ? 'Heart ' + (this.rules.BOSS_HP - this.hp) + '/3' : 'Eraser cleared',
      'vermilion', 0.9);
    stage.game.track('eraser_hit', { hp: this.hp, timeMs: Math.round(stage.game.timeMs) });
    if (this.hp) this.chooseHeart(stage);
    return true;
  }

  hint() {
    if (this.exposed) return 'Heart open! Close a loop around it';
    if (this.opensAt - this.elapsed <= this.rules.BOSS_WEAK_TELEGRAPH_S && !this.struck) {
      return 'Heart opening — finish your loop';
    }
    if (this.pattern === 'charge') return 'Dodge the dashed charge line. Draw around the heart';
    if (this.pattern === 'crumbs') return 'Dodge the paper crumbs. Draw around the heart';
    return 'Keep your trail clear of the eraser. Loop the heart';
  }

  state() {
    return { hp: this.hp, pattern: this.pattern, exposed: this.exposed, heart: { ...this.heart },
      misses: this.misses, opensIn: Math.max(0, this.opensAt - this.elapsed) };
  }

  render(ctx) {
    if (!this.hp) return;
    const { x, y } = this.heart;
    const warning = !this.struck && this.elapsed >= this.opensAt - this.rules.BOSS_WEAK_TELEGRAPH_S;
    ctx.save();
    if (this.pattern === 'charge' && this.attackAge <= 0.8) {
      ctx.strokeStyle = '#9b3b32';
      ctx.lineWidth = 5;
      ctx.setLineDash([12, 8]);
      ctx.beginPath(); ctx.moveTo(this.from.x, this.from.y); ctx.lineTo(this.to.x, this.to.y); ctx.stroke();
    }
    ctx.setLineDash([4, 5]);
    ctx.strokeStyle = PALETTE.pencil;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(this.body.x, this.body.y); ctx.lineTo(x, y); ctx.stroke();
    ctx.setLineDash([]);
    ctx.save();
    ctx.translate(this.body.x, this.body.y);
    ctx.rotate(-0.15);
    ctx.fillStyle = '#d3b5ac';
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 3;
    ctx.fillRect(-52, -23, 104, 46); ctx.strokeRect(-52, -23, 104, 46);
    ctx.fillStyle = PALETTE.paperShade; ctx.fillRect(12, -22, 39, 44);
    ctx.strokeRect(12, -23, 40, 46);
    for (let i = 0; i < this.rules.BOSS_HP; i++) {
      ctx.fillStyle = i < this.hp ? PALETTE.vermilion : PALETTE.pencil;
      ctx.fillRect(-43 + i * 16, -4, 10, 8);
    }
    ctx.restore();
    ctx.translate(x, y);
    ctx.strokeStyle = warning ? PALETTE.vermilion : PALETTE.pencil;
    ctx.lineWidth = warning ? 4 : 2;
    if (!this.exposed) ctx.setLineDash([5, 4]);
    ctx.beginPath();
    ctx.arc(0, 0, this.exposed ? 24 : 20, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(10, 0); ctx.lineTo(0, 12); ctx.lineTo(-10, 0); ctx.closePath();
    ctx.fillStyle = this.exposed ? PALETTE.vermilion : PALETTE.paper; ctx.fill();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 2; ctx.stroke();
    ctx.restore();
  }
}
