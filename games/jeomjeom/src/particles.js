import { PALETTE, getElementHex } from './rng.js';

/**
 * Fixed-capacity particle & ring pool (max 300 particles, §9.2).
 * Zero per-frame object allocations during gameplay.
 */
export class ParticlePool {
  constructor(cap = 300) {
    this.cap = cap;
    this.particles = [];
    for (let i = 0; i < cap; i++) {
      this.particles.push({
        active: false,
        x: 0, y: 0,
        vx: 0, vy: 0,
        life: 0, maxLife: 0.4,
        size: 3,
        color: PALETTE.ink,
        kind: 'dot', // dot | scrap | ring | text
        rot: 0, vrot: 0,
        text: '',
      });
    }
    this.cursor = 0;
  }

  clear() {
    for (let i = 0; i < this.cap; i++) {
      this.particles[i].active = false;
    }
  }

  _alloc() {
    for (let i = 0; i < this.cap; i++) {
      const idx = (this.cursor + i) % this.cap;
      if (!this.particles[idx].active) {
        this.cursor = (idx + 1) % this.cap;
        return this.particles[idx];
      }
    }
    const p = this.particles[this.cursor];
    this.cursor = (this.cursor + 1) % this.cap;
    return p;
  }

  burst(x, y, count, colorKey = 'ink', speed = 130, kind = 'dot', life = 0.4) {
    const hex = colorKey.startsWith('#') ? colorKey : getElementHex(colorKey);
    for (let i = 0; i < count; i++) {
      const p = this._alloc();
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.35 + Math.random() * 0.75);
      p.active = true;
      p.x = x;
      p.y = y;
      p.vx = Math.cos(a) * sp;
      p.vy = Math.sin(a) * sp;
      p.life = life * (0.7 + Math.random() * 0.5);
      p.maxLife = p.life;
      p.size = kind === 'scrap' ? 3 + Math.random() * 4 : 2 + Math.random() * 3;
      p.color = hex;
      p.kind = kind;
      p.rot = Math.random() * Math.PI * 2;
      p.vrot = (Math.random() - 0.5) * 10;
      p.text = '';
    }
  }

  ring(x, y, maxRadius, colorKey = 'ink', life = 0.45) {
    const p = this._alloc();
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = maxRadius; // store target radius in vx
    p.vy = 0;
    p.life = life;
    p.maxLife = life;
    p.size = 2.5;
    p.color = colorKey.startsWith('#') ? colorKey : getElementHex(colorKey);
    p.kind = 'ring';
    p.rot = 0;
    p.vrot = 0;
    p.text = '';
  }

  floatText(x, y, text, colorKey = 'ink', life = 0.75) {
    const p = this._alloc();
    p.active = true;
    p.x = x;
    p.y = y;
    p.vx = 0;
    p.vy = -38;
    p.life = life;
    p.maxLife = life;
    p.size = 14;
    p.color = colorKey.startsWith('#') ? colorKey : getElementHex(colorKey);
    p.kind = 'text';
    p.rot = 0;
    p.vrot = 0;
    p.text = text;
  }

  update(dt) {
    for (let i = 0; i < this.cap; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.life -= dt;
      if (p.life <= 0) {
        p.active = false;
        continue;
      }
      if (p.kind !== 'ring') {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        if (p.kind !== 'text') {
          const damp = Math.exp(-4.5 * dt);
          p.vx *= damp;
          p.vy *= damp;
          p.rot += p.vrot * dt;
        }
      }
    }
  }

  render(ctx) {
    for (let i = 0; i < this.cap; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = Math.max(0, p.life / p.maxLife);
      ctx.save();
      ctx.globalAlpha = t;
      if (p.kind === 'ring') {
        const rad = p.vx * (1 - t * 0.85);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(1, p.size * t);
        ctx.beginPath();
        ctx.arc(p.x, p.y, rad, 0, Math.PI * 2);
        ctx.stroke();
      } else if (p.kind === 'scrap') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.size * 0.6, -p.size * 0.35, p.size * 1.2, p.size * 0.7);
      } else if (p.kind === 'text') {
        ctx.fillStyle = p.color;
        ctx.font = '700 14px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(p.text, p.x, p.y);
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * t), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  activeCount() {
    let n = 0;
    for (let i = 0; i < this.cap; i++) if (this.particles[i].active) n++;
    return n;
  }
}
