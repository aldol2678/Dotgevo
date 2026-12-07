import { PALETTE, clamp } from './rng.js';

const PERIOD = { triangle: 18, square: 20, poly: 15 };
const AIR_WARNING = 1.2;
const AIR_FLIGHT = 1.1;
const WALL_LIFE = 5;
const CRANE_LIFE = 12;

export class LegacySupport {
  constructor(shape) {
    this.shape = shape;
    this.cooldown = PERIOD[shape];
    this.active = null;
  }

  update(stage, dt) {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.cooldown <= 0) {
      this.cooldown += PERIOD[this.shape];
      if (!this.activate(stage)) this.cooldown = 0;
    }
    const a = this.active;
    if (!a) return;
    a.age += dt;
    if (this.shape === 'square') {
      this.updateWall(stage, a);
      if (a.age >= WALL_LIFE || a.charges <= 0) this.active = null;
    } else if (this.shape === 'poly') {
      const target = stage._nearestEnemy(a.x, a.y, a.z, Infinity);
      if (!target || a.age >= CRANE_LIFE) { this.active = null; return; }
      const dx = target.x - a.x, dy = target.y + 0.35 - a.y, dz = target.z - a.z;
      const distance = Math.hypot(dx, dy, dz);
      const step = Math.min(1, dt * 3.3 / (distance || 1));
      a.x += dx * step; a.y += dy * step; a.z += dz * step;
      a.angle = Math.atan2(dx, dz);
      if (distance < 0.38) {
        stage._killEnemy(target, 'none');
        this.active = null;
      }
    } else if (a.age >= AIR_WARNING) {
      const t = clamp((a.age - AIR_WARNING) / AIR_FLIGHT, 0, 1);
      for (const plane of a.planes) {
        if (plane.spent) continue;
        plane.x = plane.startX + (a.targetX + a.dirX * 0.9 - plane.startX) * t;
        plane.y = a.startY + (a.targetY - a.startY) * t;
        plane.z = plane.startZ + (a.targetZ + a.dirZ * 0.9 - plane.startZ) * t;
        const enemy = stage._nearestEnemy(plane.x, plane.y, plane.z, 0.45);
        if (enemy) { stage._killEnemy(enemy, 'none'); plane.spent = true; }
      }
      if (t >= 1 || a.planes.every(p => p.spent)) this.active = null;
    }
  }

  activate(stage) {
    const p = stage.player;
    if (this.shape === 'square') {
      this.active = { age: 0, x: p.x + p.faceX * 1.2, z: p.z + p.faceZ * 1.2,
        y: p.y, dirX: p.faceX, dirZ: p.faceZ, charges: 3, pushed: new Set() };
    } else {
      const target = stage._nearestEnemy(p.x, p.y, p.z, Infinity);
      if (!target) return false;
      if (this.shape === 'poly') {
        this.active = { age: 0, x: p.x, y: p.y + 1.1, z: p.z, angle: 0 };
      } else {
        const dx = target.x - p.x, dz = target.z - p.z;
        const length = Math.hypot(dx, dz) || 1;
        const dirX = dx / length, dirZ = dz / length;
        const planes = [-0.35, 0, 0.35].map(offset => ({
          startX: p.x + dirZ * offset, startZ: p.z - dirX * offset, spent: false,
        }));
        this.active = { age: 0, planes, startY: p.y + 0.9, targetX: target.x,
          targetY: target.y + 0.35, targetZ: target.z, dirX, dirZ };
      }
    }
    stage.game.track('legacy_support', { shape: this.shape, timeMs: Math.round(stage.game.timeMs) });
    return true;
  }

  touchesWall(x, y, z, radius) {
    const a = this.active;
    if (this.shape !== 'square' || !a || a.charges <= 0 || y < a.y - radius || y > a.y + 0.9 + radius) return false;
    const dx = x - a.x, dz = z - a.z;
    return Math.abs(dx * a.dirX + dz * a.dirZ) <= 0.06 + radius &&
      Math.abs(dx * a.dirZ - dz * a.dirX) <= 1 + radius;
  }

  blockBullet(bullet) {
    if (!this.touchesWall(bullet.x, bullet.y, bullet.z, 0.13)) return false;
    this.active.charges--;
    return true;
  }

  updateWall(stage, a) {
    for (const enemy of stage.enemies) {
      if (!enemy.alive || a.pushed.has(enemy.id) || !this.touchesWall(enemy.x, enemy.y + 0.3, enemy.z, 0.4)) continue;
      a.pushed.add(enemy.id);
      const x = clamp(enemy.x + a.dirX * 0.7, -stage.halfW + 0.4, stage.xMax - 0.4);
      const z = clamp(enemy.z + a.dirZ * 0.7, -stage.halfD + 0.4, stage.halfD - 0.4);
      if (stage._groundAt(x, z) <= enemy.y + 0.2) { enemy.x = x; enemy.z = z; }
      enemy.stun = Math.max(enemy.stun, 0.25);
    }
  }

  // Draw the folded paper silhouettes in world space on the shared cue canvas.
  draw(ctx, stage) {
    const a = this.active;
    if (!a) return;
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.fillStyle = PALETTE.paper;
    ctx.lineWidth = 1.8;
    const polygon = points => {
      ctx.beginPath();
      points.forEach(([x, y, z], i) => {
        const q = stage.toScreen(x, y, z);
        if (i) ctx.lineTo(q.x, q.y);
        else ctx.moveTo(q.x, q.y);
      });
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    if (this.shape === 'square') {
      const vx = a.dirZ, vz = -a.dirX;
      for (let i = 0; i < 4; i++) {
        const u = -1 + i * 0.5, v = u + 0.5;
        const offset = i % 2 ? 0.06 : 0;
        polygon([[a.x + u*vx, a.y, a.z + u*vz], [a.x + v*vx, a.y, a.z + v*vz],
          [a.x + v*vx + offset*a.dirX, a.y+0.9, a.z + v*vz + offset*a.dirZ],
          [a.x + u*vx, a.y+0.9, a.z + u*vz]]);
      }
    } else if (this.shape === 'triangle' && a.age < AIR_WARNING) {
      const q = stage.toScreen(a.targetX, a.targetY, a.targetZ);
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.arc(q.x, q.y, 8 + 12 * (1 - a.age / AIR_WARNING), 0, Math.PI * 2); ctx.stroke();
    } else {
      const crane = this.shape === 'poly';
      const dx = crane ? Math.sin(a.angle) : a.dirX, dz = crane ? Math.cos(a.angle) : a.dirZ;
      const span = crane ? 0.43 : 0.17;
      for (const p of crane ? [a] : a.planes.filter(plane => !plane.spent)) {
        const wingY = p.y + (crane ? 0.13 * Math.sin(8 * a.age) : 0);
        const tip = [p.x + dx * 0.36, p.y + (crane ? 0.13 : 0), p.z + dz * 0.36];
        const tail = [p.x - dx * 0.21, p.y - 0.08, p.z - dz * 0.21];
        for (const side of [-1, 1]) {
          polygon([tip, [p.x - dx * 0.1 + dz * span * side, wingY, p.z - dz * 0.1 - dx * span * side], tail]);
        }
      }
    }
    ctx.restore();
  }
}
