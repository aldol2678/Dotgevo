import {
  PALETTE,
  pickDropColor,
  drawDropShape,
  drawWobbleLine,
  getElementHex,
  clamp,
} from './rng.js';

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.0001) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export class Stage1D {
  constructor(game) {
    this.game = game;
    this.b = game.balance.d1;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    this.x = this.W / 2;
    this.y = this.H / 2;
    this.vx = 0;
    this.vy = 0;
    this.angle = 0; // rad, forward muzzle is +angle
    this.halfLen = this.b.P1_LENGTH / 2;

    // Pivot axis state: -1 = tail end, 0 = center, +1 = head end
    this.pivotTarget = 0;
    this.pivotPos = 0;
    this.latchedAnchor = null;

    this.gauge = 0;
    this.elapsed = 0;
    this.lastProgressAt = 0;
    this.shotCd = 0;
    this.quillCd = 0;
    this.muzzleWarnTimer = 0;
    this.dropsRecoveredIn1D = 0;
    this.verticesPinned = 0;
    this.cutsCount = 0;
    this.shotsFired = 0;

    this.bullets = [];
    this.enemies = [];
    this.looseDrops = [];
    this.sparks = [];
    this.respawnQueue = [];
    this.done = false;
  }

  enter(startX, startY) {
    this.x = clamp(startX || this.W / 2, 120, this.W - 120);
    this.y = clamp(startY || this.H / 2, 120, this.H - 120);
    this.vx = 0;
    this.vy = 0;
    this.angle = 0;
    this.pivotTarget = 0;
    this.pivotPos = 0;
    this.latchedAnchor = null;
    this.gauge = 0;
    this.elapsed = 0;
    this.lastProgressAt = 0;
    this.shotCd = 0;
    this.quillCd = 0;
    this.muzzleWarnTimer = 0;
    this.dropsRecoveredIn1D = 0;
    this.verticesPinned = 0;
    this.cutsCount = 0;
    this.shotsFired = 0;
    this.bullets = [];
    this.enemies = [];
    this.looseDrops = [];
    this.sparks = [];
    this.respawnQueue = [];
    this.done = false;

    this.game.ensureValidSelectedColor();
    this.game.hud.setFrame('paint', 'PAINT_1D.BMP');
    this.game.hud.queueToast(
      'bullet',
      '탄환 — 1~4로 색 장전, 클릭/F 발사 · Q/E 회전 절단',
      this.game.timeMs / 1000,
      this.game.audio,
    );

    // §3.6 pacing: 2 gears in front of player (pick side with more room so never clamped on player!)
    const faceDir = this.x > this.W * 0.62 ? -1 : 1;
    this.angle = faceDir === 1 ? 0 : Math.PI;
    this._spawnGearAt(clamp(this.x + faceDir * 240, 120, this.W - 120), this.y, -faceDir);
    this._spawnGearAt(clamp(this.x + faceDir * 390, 140, this.W - 140), clamp(this.y - 90, 100, this.H - 100), faceDir);
    this._spawnGearAt(clamp(this.x - faceDir * 240, 120, this.W - 120), clamp(this.y + 120, 100, this.H - 100), faceDir);
    this._spawnAnchorAt(260, 240);
    this._spawnAnchorAt(this.W - 260, this.H - 220);
  }

  _spawnGearAt(x, y, dir = 1) {
    const color = pickDropColor(this.game.rand, this.game.balance.d0.P0_DROP_MIX);
    this.enemies.push({
      type: 'gear',
      x, y,
      homeX: x,
      dir,
      speed: 78 + this.game.rand() * 32,
      range: 130 + this.game.rand() * 60,
      r: 20,
      hp: 2,
      maxHp: 2,
      rot: 0,
      color,
      burnTimer: 0,
      burnTick: 0,
      slowTimer: 0,
      hitFlash: 0,
    });
  }

  _spawnAnchorAt(x, y) {
    const color = pickDropColor(this.game.rand, this.game.balance.d0.P0_DROP_MIX);
    this.enemies.push({
      type: 'anchor',
      x, y,
      r: 18,
      hp: 2,
      maxHp: 2,
      rot: 0,
      color,
      burnTimer: 0,
      burnTick: 0,
      slowTimer: 0,
      hitFlash: 0,
    });
  }

  _spawnReplacementEnemy(type) {
    for (let tries = 0; tries < 10; tries++) {
      const x = 130 + this.game.rand() * (this.W - 260);
      const y = 110 + this.game.rand() * (this.H - 220);
      if (Math.hypot(x - this.x, y - this.y) >= 200) {
        if (type === 'gear') this._spawnGearAt(x, y, this.game.rand() < 0.5 ? 1 : -1);
        else this._spawnAnchorAt(x, y);
        return;
      }
    }
    if (type === 'gear') this._spawnGearAt(this.W - 150, 200, -1);
    else this._spawnAnchorAt(240, 520);
  }

  getEndpoints() {
    const ca = Math.cos(this.angle);
    const sa = Math.sin(this.angle);
    return {
      x1: this.x - ca * this.halfLen,
      y1: this.y - sa * this.halfLen,
      x2: this.x + ca * this.halfLen,
      y2: this.y + sa * this.halfLen,
    };
  }

  _currentShotCd() {
    const rem = this.game.totalDropsRemaining;
    if (rem >= 25) return this.b.P1_SHOT_CD_HIGH;
    if (rem >= 10) return this.b.P1_SHOT_CD_MID;
    return this.b.P1_SHOT_CD_LOW;
  }

  update(dt, input) {
    if (this.done) return;
    this.elapsed += dt;
    if (this.shotCd > 0) this.shotCd = Math.max(0, this.shotCd - dt);
    if (this.quillCd > 0) this.quillCd = Math.max(0, this.quillCd - dt);
    if (this.muzzleWarnTimer > 0) this.muzzleWarnTimer = Math.max(0, this.muzzleWarnTimer - dt);

    // Gauge decay (§8.3: 0.3/s)
    if (this.gauge > 0) {
      this.gauge = Math.max(0, this.gauge - this.b.P1_DECAY * dt);
    }

    // Center movement with 0.25s inertia (§3.6, §8.3)
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (ix !== 0 || iy !== 0) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }
    const targetVx = ix * this.b.P1_MOVE_SPEED;
    const targetVy = iy * this.b.P1_MOVE_SPEED;
    const blend = clamp(dt / this.b.P1_INERTIA_S, 0, 1);
    this.vx += (targetVx - this.vx) * blend;
    this.vy += (targetVy - this.vy) * blend;

    // Pivot rotation: Q (CCW around tail -1), E (CW around head +1), or right-click drag (§3.6, §8.3)
    const rotRadPerSec = (this.b.P1_PIVOT_DPS * Math.PI) / 180;
    let dAngle = 0;
    if (input.q && !input.e) {
      this.pivotTarget = -1;
      dAngle = -rotRadPerSec * dt;
    } else if (input.e && !input.q) {
      this.pivotTarget = 1;
      dAngle = rotRadPerSec * dt;
    } else if (input.rightDown && (Math.abs(input.rightDragX) + Math.abs(input.rightDragY) > 0.1)) {
      this.pivotTarget = -1;
      dAngle = (input.rightDragX * 0.012 + input.rightDragY * 0.008);
    } else {
      this.pivotTarget = 0;
    }

    // Smooth axis swap (0.15s)
    const swapRate = dt / this.b.P1_AXIS_SWAP_S;
    if (this.pivotPos < this.pivotTarget) this.pivotPos = Math.min(this.pivotTarget, this.pivotPos + swapRate * 2);
    else if (this.pivotPos > this.pivotTarget) this.pivotPos = Math.max(this.pivotTarget, this.pivotPos - swapRate * 2);

    // Apply pivot rotation around the chosen end (or latched anchor!)
    if (Math.abs(dAngle) > 0.00001) {
      const pivotOffset = this.pivotPos * this.halfLen * 0.75;
      const px = this.x + Math.cos(this.angle) * pivotOffset;
      const py = this.y + Math.sin(this.angle) * pivotOffset;
      this.angle += dAngle;
      this.x = px - Math.cos(this.angle) * pivotOffset;
      this.y = py - Math.sin(this.angle) * pivotOffset;

      // Occasional ink drip from rotating tip (§3.6演出 포인트)
      if (Math.random() < dt * 4) {
        const ep = this.getEndpoints();
        this.game.particles.burst(ep.x2, ep.y2, 1, this.game.selectedColor, 35, 'dot', 0.3);
      }
    }

    // Apply translation
    this.x = clamp(this.x + this.vx * dt, 40, this.W - 40);
    this.y = clamp(this.y + this.vy * dt, 44, this.H - 44);

    // Firing Ink Bullets: F or Left Click (§3.6, §3.9.1)
    if ((input.fDown || input.mouseDown) && this.shotCd <= 0) {
      this._tryFireBullet(input.mouseDown, input.mouseX, input.mouseY);
    }

    // Update projectiles, enemies, cuts, loose drops
    this._updateBullets(dt);
    this._updateEnemiesAndCuts(dt);
    this._updateLooseDrops(dt);

    // Decay electric sparks
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      this.sparks[i].life -= dt;
      if (this.sparks[i].life <= 0) this.sparks.splice(i, 1);
    }

    // Respawn enemies to keep 5 active (§3.6: 3 gears + 2 anchors)
    for (let i = this.respawnQueue.length - 1; i >= 0; i--) {
      this.respawnQueue[i].timer -= dt;
      if (this.respawnQueue[i].timer <= 0) {
        const item = this.respawnQueue.splice(i, 1)[0];
        this._spawnReplacementEnemy(item.type);
      }
    }

    this.game.eyeX = this.x;
    this.game.eyeY = this.y;
  }

  _tryFireBullet(useMouseAim, mx, my) {
    const color = this.game.selectedColor;
    if ((this.game.dropsByColor[color] || 0) < this.b.P1_SHOT_COST) {
      // Auto-switch only if user hasn't explicitly chosen empty? GDD §5.4: blink warning dot!
      this.muzzleWarnTimer = 0.35;
      this.shotCd = 0.25;
      return;
    }

    this.game.dropsByColor[color] -= this.b.P1_SHOT_COST;
    this.shotCd = this._currentShotCd();
    this.shotsFired++;

    const ep = this.getEndpoints();
    let dirX = Math.cos(this.angle);
    let dirY = Math.sin(this.angle);
    let sx = ep.x2;
    let sy = ep.y2;

    if (useMouseAim) {
      const dx = mx - sx;
      const dy = my - sy;
      const d = Math.hypot(dx, dy);
      if (d > 8) {
        dirX = dx / d;
        dirY = dy / d;
        this.angle = Math.atan2(dy, dx);
        const ep2 = this.getEndpoints();
        sx = ep2.x2;
        sy = ep2.y2;
      }
    }

    this.bullets.push({
      x: sx,
      y: sy,
      vx: dirX * this.b.P1_SHOT_SPEED,
      vy: dirY * this.b.P1_SHOT_SPEED,
      r: this.b.P1_SHOT_R,
      life: this.b.P1_SHOT_LIFE,
      color,
      pierceLeft: color === 'ink' ? 1 : 0, // §2.5 ink pierces 1
      hitIds: new Set(),
    });

    this.game.audio.playShot(color);
    this.game.particles.burst(sx, sy, 3, color, 95, 'dot', 0.22);

    // If that color just emptied, keep selectedColor so empty bottle is visible, or auto-select?
    // Keeping selectedColor shows empty bottle warning (§5.4) and lets player switch 1-4 or cut!
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;

      if (b.life <= 0 || b.x < 24 || b.x > this.W - 24 || b.y < 26 || b.y > this.H - 28) {
        this.game.particles.burst(b.x, b.y, 4, b.color, 70, 'dot', 0.25);
        this.bullets.splice(i, 1);
        continue;
      }

      let removed = false;
      for (let j = this.enemies.length - 1; j >= 0; j--) {
        const e = this.enemies[j];
        if (b.hitIds.has(e)) continue;
        if (Math.hypot(b.x - e.x, b.y - e.y) <= b.r + e.r) {
          b.hitIds.add(e);
          this._hitEnemyWithBullet(e, j, b);
          if (b.pierceLeft > 0) {
            b.pierceLeft--;
          } else {
            this.bullets.splice(i, 1);
            removed = true;
            break;
          }
        }
      }
      if (removed) continue;
    }
  }

  _hitEnemyWithBullet(e, enemyIdx, bullet) {
    e.hp -= 1;
    e.hitFlash = 0.14;
    this.game.particles.burst(bullet.x, bullet.y, 6, bullet.color, 130, 'scrap', 0.3);

    // 4-color element effects (§2.5)
    if (bullet.color === 'vermilion') {
      e.burnTimer = 3.0;
      e.burnTick = 0.5;
    } else if (bullet.color === 'cobalt') {
      e.slowTimer = 2.0;
    } else if (bullet.color === 'ochre') {
      // Chain spark to up to 3 nearby enemies
      let chained = 0;
      for (let k = this.enemies.length - 1; k >= 0; k--) {
        const other = this.enemies[k];
        if (other === e) continue;
        if (Math.hypot(other.x - e.x, other.y - e.y) <= 260 && chained < 3) {
          other.hp -= 1;
          other.hitFlash = 0.18;
          this.sparks.push({ x1: e.x, y1: e.y, x2: other.x, y2: other.y, life: 0.22 });
          chained++;
          if (other.hp <= 0) {
            this._killEnemy(k, false);
          }
        }
      }
    }

    // Re-find index in case ochre chain killed earlier enemies
    const idxNow = this.enemies.indexOf(e);
    if (idxNow !== -1 && e.hp <= 0) {
      this._killEnemy(idxNow, false);
    }
  }

  _updateEnemiesAndCuts(dt) {
    const ep = this.getEndpoints();

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt);
      if (e.slowTimer > 0) e.slowTimer = Math.max(0, e.slowTimer - dt);

      // Vermilion burn DoT (§2.5: 1 dmg per 0.5s for 3s)
      if (e.burnTimer > 0) {
        e.burnTimer -= dt;
        e.burnTick -= dt;
        if (e.burnTick <= 0) {
          e.burnTick = 0.5;
          e.hp -= 1;
          e.hitFlash = 0.12;
          this.game.particles.burst(e.x, e.y, 4, 'vermilion', 80, 'dot', 0.25);
          if (e.hp <= 0) {
            this._killEnemy(i, false);
            continue;
          }
        }
      }

      const spMult = e.slowTimer > 0 ? 0.6 : 1.0;
      if (e.type === 'gear') {
        e.rot += dt * 2.4 * e.dir * spMult;
        e.x += e.dir * e.speed * spMult * dt;
        if (Math.abs(e.x - e.homeX) > e.range || e.x < 60 || e.x > this.W - 60) {
          e.dir *= -1;
          e.x = clamp(e.x, 60, this.W - 60);
        }
      } else {
        e.rot += dt * 0.8 * spMult;
      }

      // Only the 6px center black eye is the hurtbox (§0.1); blades outside center cut enemies!
      const eyeDist = Math.hypot(e.x - this.x, e.y - this.y);
      const segDist = distToSegment(e.x, e.y, ep.x1, ep.y1, ep.x2, ep.y2);
      if (segDist <= e.r + this.b.P1_THICKNESS * 0.55 && eyeDist > this.b.P1_EYE_R + 8) {
        this._killEnemy(i, true);
        if (this.done) return;
        continue;
      }

      if (eyeDist <= e.r * 0.5 + this.b.P1_EYE_R && this.game.invulnTimer <= 0) {
        this.game.damageEye(this.x, this.y, () => {
          this.gauge = Math.max(0, this.gauge - 8);
        });
      }
    }
  }

  _killEnemy(index, byCut) {
    const e = this.enemies[index];
    if (!e) return;
    this.enemies.splice(index, 1);
    this.respawnQueue.push({ type: e.type, timer: 2.0 });

    this.lastProgressAt = this.elapsed;
    this.game.addEnemyScore(e.x, e.y);
    this.game.particles.burst(e.x, e.y, 12, e.color, 165, 'scrap', 0.42);
    this.game.particles.burst(e.x, e.y, 6, 'pencil', 110, 'dot', 0.35);

    if (byCut) {
      this.cutsCount++;
      this.game.grantInvuln(this.b.P1_CUT_INVULN_S);
      this.game.hitstopTimer = Math.max(this.game.hitstopTimer, this.b.P1_CUT_HITSTOP_MS / 1000);
      this.game.audio.playCut();
      const ep = this.getEndpoints();
      this.game.recordLineStroke(ep.x1, ep.y1, ep.x2, ep.y2, this.game.selectedColor);

      // Quill drop on cut (cooldown 3.0s, §8.3)
      if (this.quillCd <= 0) {
        this.game.addQuills(this.b.P1_QUILL_PER_CUT);
        this.quillCd = this.b.P1_QUILL_CUT_CD;
      }

      // Return 1~2 drops that magnetize back after 0.5s (§3.6)
      const retCount = e.type === 'gear' ? this.b.P1_DROP_RETURN_MAX : this.b.P1_DROP_RETURN_MIN;
      for (let k = 0; k < retCount; k++) {
        const a = this.game.rand() * Math.PI * 2;
        this.looseDrops.push({
          x: e.x,
          y: e.y,
          vx: Math.cos(a) * 110,
          vy: Math.sin(a) * 110,
          color: k === 0 ? e.color : pickDropColor(this.game.rand, this.game.balance.d0.P0_DROP_MIX),
          age: 0,
        });
      }
      this.gauge += 2.0;
    } else {
      // Killed by ink bullet
      this.game.audio.playCut();
      this.looseDrops.push({
        x: e.x,
        y: e.y,
        vx: (this.game.rand() - 0.5) * 80,
        vy: (this.game.rand() - 0.5) * 80,
        color: e.color,
        age: 0,
      });
      this.gauge += 1.6;
    }

    if (this.gauge >= this.b.P1_PROTOTYPE_TO_2D) {
      this._complete1D();
    }
  }

  _updateLooseDrops(dt) {
    for (let i = this.looseDrops.length - 1; i >= 0; i--) {
      const d = this.looseDrops[i];
      d.age += dt;
      const dx = this.x - d.x;
      const dy = this.y - d.y;
      const dist = Math.hypot(dx, dy) || 0.001;

      if (d.age >= 0.45) {
        // Auto-return to player (§3.6: 0.5s after cut, sucked back)
        d.vx += (dx / dist) * 1100 * dt;
        d.vy += (dy / dist) * 1100 * dt;
      } else {
        d.vx *= Math.exp(-4 * dt);
        d.vy *= Math.exp(-4 * dt);
      }
      d.x = clamp(d.x + d.vx * dt, 24, this.W - 24);
      d.y = clamp(d.y + d.vy * dt, 26, this.H - 28);

      if (dist <= 24) {
        this.looseDrops.splice(i, 1);
        this.game.collectInkDrop(d.color, this.x, this.y);
        this.dropsRecoveredIn1D++;
        this.gauge += 0.5;
        this.lastProgressAt = this.elapsed;

        // Pin vertex every 8 drops up to 2 (3rd pinned on 1D completion, §8.6)
        if (this.verticesPinned < this.b.P1_VERTEX_CAP - 1 &&
            this.dropsRecoveredIn1D >= (this.verticesPinned + 1) * this.b.P1_VERTEX_PER_DROPS) {
          this.verticesPinned++;
          this.game.addVertex(this.x, this.y);
        }

        if (this.gauge >= this.b.P1_PROTOTYPE_TO_2D) {
          this._complete1D();
          return;
        }
      }
    }
  }

  /** Time cap (§3.3, v1.2.2): 2D opens without the circuit, so there is no circuit quill bonus. */
  completeByTimeCap() {
    this._complete1D(true);
  }

  _complete1D(byTimeCap = false) {
    if (this.done) return;
    this.done = true;
    // Pin final 1D vertex & award circuit-equivalent quill bonus
    if (this.verticesPinned < this.b.P1_VERTEX_CAP) {
      this.verticesPinned++;
      this.game.addVertex(this.x, this.y);
    }
    if (!byTimeCap) this.game.addQuills(this.b.P1_QUILL_PER_CIRCUIT);
    // Absorb remaining loose drops
    for (const d of this.looseDrops) {
      this.game.addDropToInventory(d.color, 1);
    }
    this.looseDrops.length = 0;
    this.game.on1DComplete();
  }

  getHudInfo() {
    let hint = 'F/클릭 탄환 · Q/E 피벗 회전 · 1~4 색';
    if (this.elapsed - this.lastProgressAt > 12) {
      hint = '적을 베면 방울이 돌아온다';
    } else if (this.game.totalDropsRemaining <= 0) {
      hint = '탄약 0 — 선으로 적을 베어 회수!';
    }
    return {
      gaugeText: `${Math.floor(this.gauge)}/${this.b.P1_PROTOTYPE_TO_2D}`,
      dimLabel: '1D · 선분',
      hint,
    };
  }

  getDebug() {
    return {
      x: Math.round(this.x),
      y: Math.round(this.y),
      angle: Number(this.angle.toFixed(2)),
      gauge: Number(this.gauge.toFixed(2)),
      enemies: this.enemies.length,
      bullets: this.bullets.length,
      cutsCount: this.cutsCount,
      shotsFired: this.shotsFired,
    };
  }

  getEntities() {
    return {
      player: { x: this.x, y: this.y, angle: this.angle },
      enemies: this.enemies.map((e) => ({ x: e.x, y: e.y, type: e.type, hp: e.hp })),
      drops: this.looseDrops.map((d) => ({ x: d.x, y: d.y, color: d.color })),
    };
  }

  render(ctx) {
    // 1D Horizontal ruled notebook paper (§2.4.2: 220px horizontal pencil lines)
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.28;
    ctx.lineWidth = 1.2;
    for (let y = 140; y < this.H - 40; y += 220) {
      drawWobbleLine(ctx, 26, y, this.W - 26, y, y, 0.8);
    }
    // Subtle secondary notebook guide lines
    ctx.globalAlpha = 0.11;
    for (let y = 30; y < this.H - 30; y += 55) {
      ctx.beginPath();
      ctx.moveTo(26, y);
      ctx.lineTo(this.W - 26, y);
      ctx.stroke();
    }
    ctx.restore();

    // Loose ink drops returning to player
    for (const d of this.looseDrops) {
      drawDropShape(ctx, d.x, d.y, 4.5, d.color, 0.95);
    }

    // Ochre chain sparks
    for (const sp of this.sparks) {
      ctx.save();
      ctx.strokeStyle = PALETTE.ochre;
      ctx.globalAlpha = sp.life / 0.22;
      ctx.lineWidth = 2.5;
      drawWobbleLine(ctx, sp.x1, sp.y1, sp.x2, sp.y2, Math.floor(this.elapsed * 60), 5);
      ctx.restore();
    }

    // 1D Enemies (pencil wireframe + hatching + colored ink core)
    for (const e of this.enemies) {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot);
      const colHex = getElementHex(e.color);

      if (e.type === 'gear') {
        ctx.strokeStyle = e.hitFlash > 0 ? PALETTE.vermilion : PALETTE.pencil;
        ctx.fillStyle = e.burnTimer > 0 ? 'rgba(228,69,31,0.16)' : e.slowTimer > 0 ? 'rgba(42,93,176,0.14)' : 'rgba(140,134,120,0.14)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        const teeth = 8;
        for (let k = 0; k < teeth * 2; k++) {
          const a = (k / (teeth * 2)) * Math.PI * 2;
          const rad = k % 2 === 0 ? e.r + 4 : e.r - 4;
          const px = Math.cos(a) * rad;
          const py = Math.sin(a) * rad;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        // Diagonal pencil hatching
        ctx.globalAlpha = 0.45;
        ctx.beginPath();
        ctx.moveTo(-10, -10); ctx.lineTo(10, 10);
        ctx.moveTo(-10, 0); ctx.lineTo(0, 10);
        ctx.moveTo(0, -10); ctx.lineTo(10, 0);
        ctx.stroke();
      } else {
        // Anchor: wireframe square + cross
        ctx.strokeStyle = e.hitFlash > 0 ? PALETTE.vermilion : PALETTE.pencil;
        ctx.fillStyle = 'rgba(140,134,120,0.16)';
        ctx.lineWidth = 2;
        ctx.strokeRect(-e.r, -e.r, e.r * 2, e.r * 2);
        ctx.fillRect(-e.r, -e.r, e.r * 2, e.r * 2);
        ctx.beginPath();
        ctx.moveTo(-e.r, -e.r); ctx.lineTo(e.r, e.r);
        ctx.moveTo(e.r, -e.r); ctx.lineTo(-e.r, e.r);
        ctx.stroke();
      }

      // Colored core drop showing recoverable ink color
      ctx.globalAlpha = 1;
      ctx.fillStyle = colHex;
      ctx.beginPath();
      ctx.arc(0, 0, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Ink bullets
    for (const b of this.bullets) {
      drawDropShape(ctx, b.x, b.y, b.r + 1, b.color, 1);
    }

    // Player: 140px Thick Ink Line Segment (§2.4.2)
    const ep = this.getEndpoints();
    const blinkHide = this.game.invulnTimer > 0 && Math.floor(this.game.invulnTimer * 12) % 2 === 0;
    if (!blinkHide) {
      ctx.save();
      ctx.lineCap = 'round';
      // Outer subtle ink bleed
      ctx.strokeStyle = 'rgba(20, 20, 20, 0.22)';
      ctx.lineWidth = 15;
      drawWobbleLine(ctx, ep.x1, ep.y1, ep.x2, ep.y2, 3, 1.3);
      // Core thick ink line
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 11;
      drawWobbleLine(ctx, ep.x1, ep.y1, ep.x2, ep.y2, 7, 0.9);

      // Pivot indicator ring when rotating
      if (Math.abs(this.pivotPos) > 0.15) {
        const pivX = this.x + Math.cos(this.angle) * (this.pivotPos * this.halfLen * 0.75);
        const pivY = this.y + Math.sin(this.angle) * (this.pivotPos * this.halfLen * 0.75);
        ctx.strokeStyle = PALETTE.pencil;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(pivX, pivY, 12, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Loaded color bead at forward muzzle tip (§2.5)
      const hasAmmo = (this.game.dropsByColor[this.game.selectedColor] || 0) > 0;
      if (hasAmmo) {
        drawDropShape(ctx, ep.x2, ep.y2, 5.5, this.game.selectedColor, 1);
      } else {
        // Empty ammo warning dot blink at muzzle (§5.4)
        const blinkOn = Math.floor(this.elapsed * 5) % 2 === 0 || this.muzzleWarnTimer > 0;
        if (blinkOn) {
          ctx.strokeStyle = PALETTE.vermilion;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(ep.x2, ep.y2, 6, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Pinned vertices along the line
      for (let v = 0; v < this.verticesPinned; v++) {
        const t = v === 0 ? -0.55 : v === 1 ? 0.55 : 0;
        const vx = this.x + Math.cos(this.angle) * (this.halfLen * t);
        const vy = this.y + Math.sin(this.angle) * (this.halfLen * t);
        ctx.fillStyle = PALETTE.paper;
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(vx, vy, 4.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      // Center black eye hurtbox + vermilion ember (§0.1)
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(this.x, this.y, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }
}
