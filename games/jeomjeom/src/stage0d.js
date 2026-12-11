import { PALETTE, pickDropColor, drawDropShape, getElementHex, clamp } from './rng.js';
import { KEY, legendKey, drawKeyTag } from './keys.js';
import { paperAim, paperBitmap } from './paper-assets.js';

export class Stage0D {
  constructor(game) {
    this.game = game;
    this.b = game.balance.d0;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    this.x = this.W / 2;
    this.y = this.H / 2;
    this.vx = 0;
    this.vy = 0;
    this.facingX = 1;
    this.facingY = 0;

    this.stage = 1; // 1: weak, 2: afterimage(dash), 3: magnet
    this.gauge = 0;
    this.stageFloor = 0;
    this.elapsed = 0;
    this.lastProgressAt = 0;

    // Dash state
    this.dashUses = 0;
    this.pullUses = 0;
    this.movedS = 0;
    this.dashTimer = 0;
    this.dashCd = 0;
    this.dashDirX = 1;
    this.dashDirY = 0;
    this.afterimages = [];

    // Magnet state
    this.magnetCharge = 0;
    this.magnetActive = 0;
    this.magnetCd = 0;

    // Tint & trail
    this.tintColor = null;
    this.tintTimer = 0;
    this.slowTimer = 0;
    this.trail = [];
    this.pathSampleTimer = 0;

    // Entities
    this.drops = [];
    this.respawnTimers = [];
    this.enemies = [];
    this.bullets = [];
    this.spitterSpawned = 0;
    this.stainSpawned = 0;

    // Ready intro animation
    this.readyPulse = 0;
    this.startAnim = 0; // 0..0.3s shrink from 28px start dot to gameplay dot
    this.done = false;
  }

  enter(fromReady = true) {
    this.x = this.W / 2;
    this.y = this.H / 2;
    this.vx = 0;
    this.vy = 0;
    this.stage = 1;
    this.gauge = 0;
    this.stageFloor = 0;
    this.elapsed = 0;
    this.lastProgressAt = 0;
    this.dashUses = 0;
    this.pullUses = 0;
    this.movedS = 0;
    this.dashTimer = 0;
    this.dashCd = 0;
    this.afterimages = [];
    this.magnetCharge = 0;
    this.magnetActive = 0;
    this.magnetCd = 0;
    this.tintColor = null;
    this.tintTimer = 0;
    this.slowTimer = 0;
    this.trail = [];
    this.drops = [];
    this.respawnTimers = [];
    this.enemies = [];
    this.bullets = [];
    this.spitterSpawned = 0;
    this.stainSpawned = 0;
    this.startAnim = fromReady ? 0.3 : 0;
    this.done = false;

    this._spawnInitialSemicircle();
    this.game.hud.setFrame('terminal', 'UNTITLED.TXT');
  }

  _spawnInitialSemicircle() {
    // §3.5: 0:00 — 12 drops in a semicircle in front of the dot, plus 6 extra spread
    const cx = this.W / 2;
    const cy = this.H / 2;
    for (let i = 0; i < 12; i++) {
      const a = -Math.PI * 0.65 + (i / 11) * Math.PI * 1.3;
      const r = i < 3 ? 85 + i * 38 : 140 + (i % 3) * 58;
      const dx = clamp(cx + Math.cos(a) * r, 80, this.W - 80);
      const dy = clamp(cy + Math.sin(a) * r, 80, this.H - 80);
      const color = i < 3 ? 'ink' : pickDropColor(this.game.rand, this.b.P0_DROP_MIX);
      this.drops.push({ x: dx, y: dy, vx: 0, vy: 0, color, r: 3.5, born: 0 });
    }
    for (let i = 0; i < 6; i++) {
      this._spawnDropRandom();
    }
  }

  _spawnDropRandom() {
    const m = this.b.P0_SPAWN_WALL_MARGIN;
    const minDist = this.b.P0_SPAWN_NO_PLAYER_R;
    let x = m + this.game.rand() * (this.W - m * 2);
    let y = m + this.game.rand() * (this.H - m * 2);
    for (let tries = 0; tries < 12; tries++) {
      if (Math.hypot(x - this.x, y - this.y) >= minDist) break;
      x = m + this.game.rand() * (this.W - m * 2);
      y = m + this.game.rand() * (this.H - m * 2);
    }
    const color = pickDropColor(this.game.rand, this.b.P0_DROP_MIX);
    this.drops.push({ x, y, vx: 0, vy: 0, color, r: 3.5, born: this.elapsed });
  }

  _spawnLineWave() {
    // §3.5: 0:07 — 4 drops in a line
    const dirX = Math.abs(this.facingX) + Math.abs(this.facingY) > 0.1 ? this.facingX : 1;
    const dirY = Math.abs(this.facingX) + Math.abs(this.facingY) > 0.1 ? this.facingY : 0;
    const len = Math.hypot(dirX, dirY) || 1;
    const nx = dirX / len;
    const ny = dirY / len;
    for (let i = 1; i <= 4; i++) {
      const x = clamp(this.x + nx * (90 + i * 52), 70, this.W - 70);
      const y = clamp(this.y + ny * (90 + i * 52), 70, this.H - 70);
      this.drops.push({
        x, y, vx: 0, vy: 0,
        color: pickDropColor(this.game.rand, this.b.P0_DROP_MIX),
        r: 3.5, born: this.elapsed,
      });
    }
  }

  _spawnWideWave() {
    // §3.5: 0:15 — 12 drops spread wide for magnet showcase
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + this.game.rand() * 0.25;
      const dist = 150 + this.game.rand() * 140;
      const x = clamp(this.x + Math.cos(a) * dist, 70, this.W - 70);
      const y = clamp(this.y + Math.sin(a) * dist, 70, this.H - 70);
      this.drops.push({
        x, y, vx: 0, vy: 0,
        color: i % 4 === 0 ? 'ochre' : pickDropColor(this.game.rand, this.b.P0_DROP_MIX),
        r: 3.5, born: this.elapsed,
      });
    }
  }

  _spawnSpitter(index) {
    const fromRight = index === 0;
    const x = fromRight ? this.W - 70 : 70;
    const y = fromRight ? 220 + this.game.rand() * 280 : 180 + this.game.rand() * 360;
    this.enemies.push({
      type: 'spitter',
      x, y,
      vx: fromRight ? -48 : 48,
      vy: (this.game.rand() - 0.5) * 60,
      r: 14,
      fireTimer: this.b.P0_SPITTER_FIRE_S,
      telegraph: 0,
      // Unit direction of the next shot, fixed when the telegraph starts (§8.2): the line shown is the shot fired.
      aimX: 0,
      aimY: 0,
      aimLocked: false,
    });
  }

  _spawnStain() {
    // One stain at a time (§3.5): the 0:18 one replaces the 0:08 one.
    const max = this.b.P0_STAIN_MAX ?? 1;
    if (max <= 0) return;
    while (this.enemies.filter((e) => e.type === 'stain').length >= max) {
      const old = this.enemies.findIndex((e) => e.type === 'stain');
      const gone = this.enemies.splice(old, 1)[0];
      this.game.particles.burst(gone.x, gone.y, 6, 'pencil', 60, 'dot', 0.4);
    }
    const side = this.x > this.W / 2 ? 80 : this.W - 80;
    const y = this.y > this.H / 2 ? 120 : this.H - 120;
    this.enemies.push({
      type: 'stain',
      x: side,
      y,
      vx: 0,
      vy: 0,
      r: 22,
      wobble: 0,
    });
  }

  updateReady(dt) {
    this.readyPulse += dt;
  }

  update(dt, input) {
    if (this.done) return;
    this.elapsed += dt;
    if (this.startAnim > 0) this.startAnim = Math.max(0, this.startAnim - dt);
    if (this.tintTimer > 0) this.tintTimer = Math.max(0, this.tintTimer - dt);
    if (this.slowTimer > 0) this.slowTimer = Math.max(0, this.slowTimer - dt);
    if (this.dashCd > 0) this.dashCd = Math.max(0, this.dashCd - dt);
    if (this.magnetCd > 0) this.magnetCd = Math.max(0, this.magnetCd - dt);

    // Pacing enemy spawns (§3.5, §8.6)
    // No spitter during the first P0_SPITTER_EXEMPT_S seconds, whatever the spawn table says (v1.3.1).
    while (this.spitterSpawned < this.b.P0_SPITTER_TIMES.length &&
           this.elapsed >= Math.max(this.b.P0_SPITTER_TIMES[this.spitterSpawned], this.b.P0_SPITTER_EXEMPT_S ?? 0)) {
      const alive = this.enemies.filter((e) => e.type === 'spitter').length;
      if (alive < (this.b.P0_SPITTER_MAX ?? 2)) this._spawnSpitter(this.spitterSpawned);
      this.spitterSpawned++;
    }
    while (this.stainSpawned < this.b.P0_STAIN_TIMES.length &&
           this.elapsed >= this.b.P0_STAIN_TIMES[this.stainSpawned]) {
      this._spawnStain();
      this.stainSpawned++;
    }

    // Gauge decay (§3.2, §8.2: 0.35/s, never below evolved stage floor)
    if (this.gauge > this.stageFloor) {
      this.gauge = Math.max(this.stageFloor, this.gauge - this.b.P0_DECAY * dt);
    }

    // Directional input (8-dir WASD + Arrows)
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (ix !== 0 || iy !== 0) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
      this.facingX = ix;
      this.facingY = iy;
      this.movedS += dt;
    }

    // Stage 2: Dash (Space). A click never dashes, so holding it for the magnet cannot fire both.
    if (this.stage >= 2 && this.dashCd <= 0 && this.dashTimer <= 0 && input.spacePressed) {
      this.dashUses++;
      if (this.game.dashMarks) {
        this.game.dashMarks.push({ x: this.x, y: this.y });
        if (this.game.dashMarks.length > 8) this.game.dashMarks.shift();
      }
      this.dashTimer = this.b.P0_DASH_S;
      this.dashCd = this.b.P0_DASH_CD;
      if (ix !== 0 || iy !== 0) {
        this.dashDirX = ix;
        this.dashDirY = iy;
      } else {
        this.dashDirX = this.facingX;
        this.dashDirY = this.facingY;
      }
      this.game.grantInvuln(this.b.P0_DASH_INVULN_S);
      this.game.audio.playDash();
      this.game.particles.burst(this.x, this.y, 6, 'ink', 110, 'dot', 0.25);
      this.game.eyeExpression = 'dash';
      this.game.eyeExprTimer = 0.2;
    }

    // Stage 3: Magnet Wave (hold the ink action, left click or F, 0.5s -> 1.2s active)
    if (this.stage >= 3) {
      if (this.magnetActive > 0) {
        this.magnetActive = Math.max(0, this.magnetActive - dt);
      } else if (this.magnetCd <= 0 && (input.mouseDown || input.fDown)) {
        this.magnetCharge += dt;
        this.game.eyeExpression = 'charge';
        this.game.eyeExprTimer = 0.1;
        if (this.magnetCharge >= this.b.P0_MAGNET_CHARGE) {
          this.magnetCharge = 0;
          this.pullUses++;
          this.magnetActive = this.b.P0_MAGNET_S;
          this.magnetCd = this.b.P0_MAGNET_CD;
          this.game.audio.playMagnet();
          this.game.particles.ring(this.x, this.y, this.b.P0_MAGNET_R, 'ochre', 0.55);
        }
      } else {
        this.magnetCharge = Math.max(0, this.magnetCharge - dt * 2.5);
      }
    }

    // Movement physics
    const slowMult = this.slowTimer > 0 ? this.b.P0_STAIN_SLOW_FACTOR : 1.0;
    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.vx = this.dashDirX * this.b.P0_DASH_SPEED;
      this.vy = this.dashDirY * this.b.P0_DASH_SPEED;
      // Record up to 4 afterimages
      if (this.afterimages.length < this.b.P0_DASH_AFTERIMAGES || Math.random() < 0.5) {
        this.afterimages.push({ x: this.x, y: this.y, life: 0.22, maxLife: 0.22 });
        if (this.afterimages.length > 6) this.afterimages.shift();
      }
    } else {
      const maxSp = this.b.P0_SPEED * slowMult;
      if (ix !== 0 || iy !== 0) {
        this.vx += ix * this.b.P0_ACCEL * dt;
        this.vy += iy * this.b.P0_ACCEL * dt;
        const sp = Math.hypot(this.vx, this.vy);
        if (sp > maxSp) {
          this.vx = (this.vx / sp) * maxSp;
          this.vy = (this.vy / sp) * maxSp;
        }
      } else {
        const damp = Math.exp(-this.b.P0_FRICTION * dt);
        this.vx *= damp;
        this.vy *= damp;
        if (Math.hypot(this.vx, this.vy) < 4) {
          this.vx = 0;
          this.vy = 0;
        }
      }
    }

    const prevX = this.x;
    const prevY = this.y;
    this.x += this.vx * dt;
    this.y += this.vy * dt;

    // Wall clamp (dash stops at wall)
    const pad = 28;
    if (this.x < pad || this.x > this.W - pad) {
      this.x = clamp(this.x, pad, this.W - pad);
      this.vx = 0;
      if (this.dashTimer > 0) this.dashTimer = 0;
    }
    if (this.y < 32 || this.y > this.H - 34) {
      this.y = clamp(this.y, 32, this.H - 34);
      this.vy = 0;
      if (this.dashTimer > 0) this.dashTimer = 0;
    }

    // Pencil trail & Archive dotPath sampling (0.1s intervals, max 400 pts)
    if (Math.hypot(this.x - prevX, this.y - prevY) > 0.5) {
      this.trail.push({ x: this.x, y: this.y, life: 0.55 });
      if (this.trail.length > 32) this.trail.shift();
    }
    for (let i = this.trail.length - 1; i >= 0; i--) {
      this.trail[i].life -= dt;
      if (this.trail[i].life <= 0) this.trail.splice(i, 1);
    }
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }

    this.pathSampleTimer += dt;
    if (this.pathSampleTimer >= 0.1) {
      this.pathSampleTimer -= 0.1;
      this.game.recordDotPath(this.x, this.y);
    }

    // Drops update & pickup
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      const dx = this.x - d.x;
      const dy = this.y - d.y;
      const dist = Math.hypot(dx, dy) || 0.001;

      // Magnet wave pull
      if (this.magnetActive > 0 && dist < this.b.P0_MAGNET_R) {
        d.vx += (dx / dist) * this.b.P0_MAGNET_PULL_ACCEL * dt;
        d.vy += (dy / dist) * this.b.P0_MAGNET_PULL_ACCEL * dt;
      } else if (d.color === 'ochre' && dist < this.b.P0_OCHRE_PULL_R) {
        // Ochre drops crawl toward dot (§3.5)
        d.vx += (dx / dist) * 320 * dt;
        d.vy += (dy / dist) * 320 * dt;
      } else if (dist < this.b.P0_PICKUP_R * 2.1) {
        // Subtle pickup magnetism
        d.vx += (dx / dist) * 420 * dt;
        d.vy += (dy / dist) * 420 * dt;
      } else {
        d.vx *= Math.exp(-5 * dt);
        d.vy *= Math.exp(-5 * dt);
      }

      d.x = clamp(d.x + d.vx * dt, 30, this.W - 30);
      d.y = clamp(d.y + d.vy * dt, 34, this.H - 36);

      if (dist <= this.b.P0_PICKUP_R) {
        this.drops.splice(i, 1);
        this.respawnTimers.push(this.b.P0_DROP_RESPAWN_S);
        this._collectDrop(d);
        if (this.done) return;
      }
    }

    // Drop respawning (maintain 16~20 drops on field)
    for (let i = this.respawnTimers.length - 1; i >= 0; i--) {
      this.respawnTimers[i] -= dt;
      if (this.respawnTimers[i] <= 0) {
        this.respawnTimers.splice(i, 1);
        if (this.drops.length < this.b.P0_DROP_FIELD_MAX) {
          this._spawnDropRandom();
        }
      }
    }
    while (this.drops.length + this.respawnTimers.length < this.b.P0_DROP_FIELD_MIN) {
      this._spawnDropRandom();
    }

    // Update enemies
    this._updateEnemies(dt);
    this._updateBullets(dt);

    // Sync eye position for handoff & renderer
    this.game.eyeX = this.x;
    this.game.eyeY = this.y;
  }

  _collectDrop(d) {
    this.gauge += 1;
    this.lastProgressAt = this.elapsed;
    this.tintColor = d.color;
    this.tintTimer = this.b.P0_DROP_TINT_S;
    this.game.collectInkDrop(d.color, this.x, this.y);
    this.game.particles.burst(d.x, d.y, 3, d.color, 85, 'dot', 0.25);

    // Evolution thresholds (§3.3, §8.2: 6 / 14 / 24)
    if (this.stage === 1 && this.gauge >= this.b.P0_EVOLVE_2) {
      this.stage = 2;
      this.stageFloor = this.b.P0_EVOLVE_2;
      this.game.triggerEvolution('D4', 'DOTGEVO_01', this.x, this.y);
      this.game.hud.queueToast('dash', 'Dash · Space', this.game.timeMs / 1000, this.game.audio);
      this._spawnLineWave();
    } else if (this.stage === 2 && this.gauge >= this.b.P0_EVOLVE_3) {
      this.stage = 3;
      this.stageFloor = this.b.P0_EVOLVE_3;
      this.game.traits.add('magnet');
      this.game.triggerEvolution('E4', 'DOTGEVO_02', this.x, this.y);
      this.game.hud.queueToast('magnet', 'Magnet · Hold Click or F', this.game.timeMs / 1000, this.game.audio);
      this._spawnWideWave();
    } else if (this.gauge >= this.b.P0_EVOLVE_1D) {
      this._complete0D();
    }
  }

  /** Time cap (§3.3, v1.2.2): move on with only what was picked up; drops left on the field are lost. */
  completeByTimeCap() {
    if (this.done) return;
    this.done = true;
    this.drops.length = 0;
    this.game.on0DComplete();
  }

  _complete0D() {
    this.done = true;
    // Uncollected drops scatter. Only ink the player picked up becomes ammunition.
    for (const d of this.drops) {
      this.game.particles.burst(d.x, d.y, 2, d.color, 120, 'dot', 0.35);
    }
    this.drops.length = 0;
    this.game.on0DComplete();
  }

  _updateEnemies(dt) {
    for (const e of this.enemies) {
      if (e.type === 'spitter') {
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        if (e.x < 55 || e.x > this.W - 55) e.vx *= -1;
        if (e.y < 55 || e.y > this.H - 55) e.vy *= -1;

        e.fireTimer -= dt;
        // The aim follows the player until the telegraph starts, then stays put: moving during the
        // 0.35s warning gets you out of the shot, and the shot goes where the line pointed.
        if (!e.aimLocked) {
          const dx = this.x - e.x;
          const dy = this.y - e.y;
          const dist = Math.hypot(dx, dy) || 1;
          e.aimX = dx / dist;
          e.aimY = dy / dist;
        }
        if (e.fireTimer <= this.b.P0_SPITTER_TELEGRAPH_S && e.fireTimer > 0) {
          e.telegraph = 1 - e.fireTimer / this.b.P0_SPITTER_TELEGRAPH_S;
          e.aimLocked = true;
        } else if (e.fireTimer <= 0) {
          e.fireTimer = this.b.P0_SPITTER_FIRE_S;
          e.telegraph = 0;
          e.aimLocked = false;
          this.bullets.push({
            x: e.x,
            y: e.y,
            vx: e.aimX * this.b.P0_SPITTER_BULLET_SPEED,
            vy: e.aimY * this.b.P0_SPITTER_BULLET_SPEED,
            r: 5,
            life: 4.0,
          });
        }

        // Direct contact with spitter hurts eye
        if (Math.hypot(e.x - this.x, e.y - this.y) < e.r + this.b.P0_EYE_R) {
          this.game.damageEye(this.x, this.y, () => {
            this.gauge = Math.max(this.stageFloor, this.gauge - 8);
          });
        }
      } else if (e.type === 'stain') {
        e.wobble += dt * 3;
        const dx = this.x - e.x;
        const dy = this.y - e.y;
        const dist = Math.hypot(dx, dy) || 1;

        // Pushed away by magnet wave (§3.5)
        if (this.magnetActive > 0 && dist < this.b.P0_MAGNET_R) {
          e.vx -= (dx / dist) * 520 * dt;
          e.vy -= (dy / dist) * 520 * dt;
        } else {
          e.vx += (dx / dist) * 95 * dt;
          e.vy += (dy / dist) * 95 * dt;
        }
        const sp = Math.hypot(e.vx, e.vy);
        if (sp > 82) {
          e.vx = (e.vx / sp) * 82;
          e.vy = (e.vy / sp) * 82;
        }
        e.x = clamp(e.x + e.vx * dt, 40, this.W - 40);
        e.y = clamp(e.y + e.vy * dt, 44, this.H - 44);

        if (dist < e.r + this.b.P0_EYE_R) {
          this.slowTimer = this.b.P0_STAIN_SLOW_S;
        }
      }
    }
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < 10 || b.x > this.W - 10 || b.y < 10 || b.y > this.H - 10) {
        this.bullets.splice(i, 1);
        continue;
      }
      if (Math.hypot(b.x - this.x, b.y - this.y) < b.r + this.b.P0_EYE_R) {
        this.bullets.splice(i, 1);
        this.game.damageEye(this.x, this.y, () => {
          this.gauge = Math.max(this.stageFloor, this.gauge - 8);
        });
      }
    }
  }

  getHudInfo() {
    const nextGoal = this.stage === 1
      ? this.b.P0_EVOLVE_2
      : this.stage === 2
        ? this.b.P0_EVOLVE_3
        : this.b.P0_EVOLVE_1D;
    const stageNames = ['', '0D · Dot', '0D · Afterimage', '0D · Magnet'];
    // The hint names the goal; the keys live in the legend and on the tag over the dot.
    let hint = 'Collect ink drops to grow';
    if (this.elapsed - this.lastProgressAt > 16) {
      hint = 'Move with WASD into the ink drops';
    } else if (this.stage === 3) {
      hint = 'Collect drops to become a line';
    }
    const keys = [legendKey(KEY.move, 'Move', { fresh: this.movedS < 0.4 })];
    if (this.stage >= 2) keys.push(legendKey(KEY.burst, 'Dash', { fresh: this.dashUses === 0 }));
    if (this.stage >= 3) keys.push(legendKey(KEY.ink, 'Hold: Magnet', { fresh: this.pullUses === 0 }));
    return {
      gaugeText: `${Math.floor(this.gauge)}/${nextGoal}`,
      dimLabel: stageNames[this.stage],
      hint,
      keys,
    };
  }

  /** The newest move the player has not tried yet, as a tag riding over the dot. */
  _freshTag() {
    if (this.stage >= 3 && this.pullUses === 0) return { keys: KEY.ink, text: 'Hold to pull drops in' };
    if (this.stage >= 2 && this.dashUses === 0) return { keys: KEY.burst, text: 'Dash' };
    if (this.movedS < 0.4 && this.elapsed > 1.2) return { keys: KEY.move, text: 'Move' };
    return null;
  }

  renderReady(ctx) {
    const cx = this.W / 2;
    const cy = this.H / 2;
    const t = this.readyPulse;

    // 4 pencil concentric rings fading over 3.6s (§2.4.1)
    for (let i = 0; i < 4; i++) {
      const phase = ((t / 3.6) + i * 0.25) % 1;
      const rad = 36 + phase * 180;
      const alpha = phase < 0.2 ? 0.15 + phase : 0.35 * (1 - phase);
      ctx.save();
      ctx.strokeStyle = PALETTE.pencil;
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let k = 0; k <= 48; k++) {
        const a = (k / 48) * Math.PI * 2;
        const wob = Math.sin(a * 5 + i * 2 + t * 0.4) * 1.4;
        const px = cx + Math.cos(a) * (rad + wob);
        const py = cy + Math.sin(a) * (rad + wob);
        if (k === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    // Breathing 56px diameter ink dot (2-stage irregular alpha)
    const breath = 1 + Math.sin(t * 2.4) * 0.045;
    const baseR = 28 * breath;
    this._drawIrregularInkDot(ctx, cx, cy, baseR, t, null);

    // 6px vermilion ember pulsing every 0.8s
    const emberPulse = 1 + 0.22 * Math.sin((t * Math.PI * 2) / 0.8);
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.arc(cx, cy, 3 * emberPulse, 0, Math.PI * 2);
    ctx.fill();
  }

  render(ctx, showEye = true) {
    // Corner pencil lines growing with progress (§3.5 foreshadowing 1D)
    const prog = clamp(this.gauge / this.b.P0_EVOLVE_1D, 0, 1);
    if (prog > 0.02) {
      const len = prog * 180;
      ctx.save();
      ctx.strokeStyle = PALETTE.pencil;
      ctx.globalAlpha = 0.22 + prog * 0.25;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(30, 36); ctx.lineTo(30 + len, 36);
      ctx.moveTo(this.W - 30, 36); ctx.lineTo(this.W - 30 - len, 36);
      ctx.moveTo(30, this.H - 36); ctx.lineTo(30 + len, this.H - 36);
      ctx.moveTo(this.W - 30, this.H - 36); ctx.lineTo(this.W - 30 - len, this.H - 36);
      ctx.stroke();
      ctx.restore();
    }

    // Stuck emphasis (§5.5: 8s without progress -> pulse nearest drop)
    if (this.elapsed - this.lastProgressAt > 8 && this.drops.length > 0) {
      let best = this.drops[0];
      let bestD = Infinity;
      for (const d of this.drops) {
        const dd = Math.hypot(d.x - this.x, d.y - this.y);
        if (dd < bestD) { bestD = dd; best = d; }
      }
      const p = (this.elapsed * 2) % 1;
      ctx.save();
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.globalAlpha = 0.55 * (1 - p);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(best.x, best.y, 8 + p * 24, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Magnet wave field
    if (this.magnetActive > 0) {
      const t = this.magnetActive / this.b.P0_MAGNET_S;
      ctx.save();
      ctx.strokeStyle = PALETTE.ochre;
      ctx.globalAlpha = 0.25 + 0.25 * Math.sin(this.elapsed * 18);
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(this.x, this.y, this.b.P0_MAGNET_R * (0.85 + 0.15 * t), 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else if (this.magnetCharge > 0.02) {
      const ratio = clamp(this.magnetCharge / this.b.P0_MAGNET_CHARGE, 0, 1);
      ctx.save();
      ctx.strokeStyle = PALETTE.ochre;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 18, -Math.PI / 2, -Math.PI / 2 + ratio * Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Pencil trail
    if (this.trail.length > 1) {
      ctx.save();
      ctx.strokeStyle = PALETTE.pencil;
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < this.trail.length; i++) {
        const p = this.trail[i];
        if (i === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      }
      ctx.globalAlpha = 0.35;
      ctx.stroke();
      ctx.restore();
    }

    // Ink drops
    for (const d of this.drops) {
      const size = (d.r + 1.2) * 2.6;
      if (d.color !== 'ink' || !paperBitmap(ctx, 'ink-drop.png', d.x - size / 2, d.y - size / 2, size, size)) {
        drawDropShape(ctx, d.x, d.y, d.r + 1.2, d.color, 0.95);
      }
    }

    // Enemies
    for (const e of this.enemies) {
      if (e.type === 'spitter') {
        // Aim line during the telegraph (§8.2): dotted, from the rim of the body along the fixed shot direction.
        if (this.b.P0_SPITTER_AIM_LINE && e.aimLocked && e.telegraph > 0) {
          const length = e.r + this.b.P0_SPITTER_AIM_LINE_LEN;
          const from = { x: e.x + e.aimX * e.r, y: e.y + e.aimY * e.r };
          const to = { x: e.x + e.aimX * length, y: e.y + e.aimY * length };
          if (!paperAim(ctx, from, to, e.telegraph)) {
            ctx.save();
            ctx.globalAlpha = this.b.P0_SPITTER_AIM_LINE_ALPHA ?? 0.45;
            ctx.strokeStyle = PALETTE.vermilion;
            ctx.lineWidth = 2;
            ctx.lineCap = 'round';
            ctx.setLineDash([6, 6]);
            ctx.beginPath();
            ctx.moveTo(from.x, from.y);
            ctx.lineTo(to.x, to.y);
            ctx.stroke();
            ctx.restore();
          }
        }
        ctx.save();
        const swell = 1 + e.telegraph * 0.4;
        ctx.strokeStyle = e.telegraph > 0.1 ? PALETTE.vermilion : PALETTE.pencil;
        ctx.fillStyle = e.telegraph > 0.1 ? 'rgba(228,69,31,0.14)' : 'rgba(140,134,120,0.12)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + this.elapsed * 0.7;
          const px = e.x + Math.cos(a) * e.r * swell;
          const py = e.y + Math.sin(a) * e.r * swell;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Telegraph dot
        if (e.telegraph > 0.1) {
          ctx.fillStyle = PALETTE.vermilion;
          ctx.beginPath();
          ctx.arc(e.x, e.y, 3 + e.telegraph * 3, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.restore();
      } else if (e.type === 'stain') {
        ctx.save();
        ctx.fillStyle = 'rgba(20, 20, 20, 0.24)';
        ctx.strokeStyle = 'rgba(20, 20, 20, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let k = 0; k <= 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const rad = e.r + Math.sin(a * 4 + e.wobble) * 4;
          const px = e.x + Math.cos(a) * rad;
          const py = e.y + Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Spitter bullets
    for (const b of this.bullets) {
      ctx.save();
      ctx.fillStyle = PALETTE.ink;
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Dash afterimages
    for (const af of this.afterimages) {
      const a = (af.life / af.maxLife) * 0.42;
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(af.x, af.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Player dot (shrinks from 28px start dot into gameplay dot over 0.3s)
    const shrinkT = this.startAnim / 0.3;
    const visR = 8 + shrinkT * 20;
    const blinkHide = this.game.invulnTimer > 0 && Math.floor(this.game.invulnTimer * 12) % 2 === 0;
    if (showEye && !blinkHide) {
      const tint = this.tintTimer > 0 ? getElementHex(this.tintColor) : null;
      this._drawIrregularInkDot(ctx, this.x, this.y, visR, this.elapsed, tint);

      // Slow visual ring
      if (this.slowTimer > 0) {
        ctx.save();
        ctx.strokeStyle = PALETTE.pencil;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(this.x, this.y, visR + 7, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Center vermilion ember (2px gameplay, larger during start shrink)
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 2.2 + shrinkT * 2, 0, Math.PI * 2);
      ctx.fill();
    }

    const tag = showEye && !this.done && this._freshTag();
    if (tag) {
      const above = this.y > 90;
      drawKeyTag(ctx, this.x, this.y + (above ? -42 : 46), tag.keys, tag.text, 0.95, this.elapsed, this.W, this.H);
    }
  }

  _drawIrregularInkDot(ctx, x, y, r, t, tintHex) {
    ctx.save();
    // Outer soft bleed ring
    ctx.fillStyle = tintHex || 'rgba(20, 20, 20, 0.25)';
    ctx.globalAlpha = tintHex ? 0.55 : 0.25;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const rr = r * 1.18 + Math.sin(a * 5 + t * 2) * (r * 0.08);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();

    // Inner core ink dot
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    for (let i = 0; i <= 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      const rr = r + Math.cos(a * 3 - t * 1.5) * (r * 0.06);
      const px = x + Math.cos(a) * rr;
      const py = y + Math.sin(a) * rr;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
