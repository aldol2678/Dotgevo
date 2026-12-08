import {
  ELEMENT_LIST,
  PALETTE,
  pickDropColor,
  drawDropShape,
  drawWobbleLine,
  getElementHex,
  clamp,
} from './rng.js';
import { AUGMENT } from './augments.js';
import { Circuit } from './circuit.js';
import { KEY, legendKey, drawKeyTag } from './keys.js';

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
    const base = game.balance.d1;
    const legacy = game.balance.legacy;
    this.style = legacy?.LEGACY_ENABLED && ['blade', 'whip'].includes(game.style0D) ? game.style0D : null;
    this.b = base;
    if (this.style === 'blade') {
      this.b = { ...base, P1_LENGTH: legacy.L1_BLADE_LENGTH, P1_THICKNESS: legacy.L1_BLADE_THICK,
        P1_MOVE_SPEED: legacy.L1_BLADE_SPEED, P1_PIVOT_DPS: legacy.L1_BLADE_PIVOT,
        P1_CIRCUIT_TOUCH_R: Math.max(0, base.P1_CIRCUIT_TOUCH_R + legacy.L1_BLADE_CIRCUIT_TOUCH) };
    } else if (this.style === 'whip') {
      this.b = { ...base, P1_LENGTH: legacy.L1_WHIP_LENGTH, P1_THICKNESS: legacy.L1_WHIP_THICK,
        P1_MOVE_SPEED: legacy.L1_WHIP_SPEED, P1_PIVOT_DPS: legacy.L1_WHIP_PIVOT,
        P1_CIRCUIT_TOUCH_R: base.P1_CIRCUIT_TOUCH_R + legacy.L1_WHIP_CIRCUIT_TOUCH,
        P1_CIRCUIT_SEQ_S: legacy.L1_WHIP_CIRCUIT_SEQ_S, P1_QUILL_PER_CIRCUIT: legacy.L1_WHIP_QUILL_PER_CIRCUIT };
    }
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    this.halfLen = this.b.P1_LENGTH / 2;
    this.x = this.W / 2;
    this.y = this.H / 2;
    this._reset();
  }

  _reset() {
    this.vx = 0;
    this.vy = 0;
    this.angle = 0; // rad, forward muzzle is +angle
    this.tailBend = 0;
    this.boostLeft = 0;
    this.smudgeLeft = 0;
    this.returnDropCd = 0;
    this.pads = this.style ? (this.game.dashMarks || [])
      .slice(-this.game.balance.legacy.L0_ACCEL_PAD_COUNT).map(mark => ({ ...mark, cooldown: 0 })) : [];

    // What the line points at: the pointer once the mouse has been used, the way it moves until then.
    this.aimBy = 'keys';

    // 1: line, 2: elastic (Space launch), 3: circuit (terminals on stage). The gauge never drops below an unlock.
    this.stage = 1;
    this.stageFloor = 0;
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
    this.echo = null;
    this.echoCooldown = 0;

    // Elastic launch: `pull` seconds of Space held, then `launchTimer` seconds of flight.
    this.pull = 0;
    this.launchTimer = 0;
    this.launchVx = 0;
    this.launchVy = 0;
    this.launchBounced = false;
    this.launches = 0;
    this.snaps = 0;

    // An anchor holding the line: { anchor, t, along } (along = grip point, px from the centre).
    this.latch = null;
    this.circuit = this._makeCircuit();
    this.circuitFlash = 0;

    this.bullets = [];
    this.enemies = [];
    this.looseDrops = [];
    this.sparks = [];
    this.respawnQueue = [];
    this.done = false;
  }

  _makeCircuit() {
    const [px, py] = this.b.P1_TERMINAL_PLUS;
    const [mx, my] = this.b.P1_TERMINAL_MINUS;
    return new Circuit({
      plus: { x: px, y: py },
      minus: { x: mx, y: my },
      touchR: this.b.P1_CIRCUIT_TOUCH_R,
      seqS: this.b.P1_CIRCUIT_SEQ_S,
      guideS: this.b.P1_CIRCUIT_GUIDE_S,
      guideShowS: this.b.P1_CIRCUIT_GUIDE_SHOW_S,
      autoS: this.b.P1_CIRCUIT_AUTO_S,
      holdPause: this.b.P1_CIRCUIT_HOLD_PAUSE,
    });
  }

  enter(startX, startY) {
    this._reset();
    this.x = clamp(startX || this.W / 2, 120, this.W - 120);
    this.y = clamp(startY || this.H / 2, 120, this.H - 120);

    this.game.ensureValidSelectedColor();
    this.game.hud.setFrame('paint', 'PAINT_1D.BMP');

    // §3.6 pacing: 2 gears in front of player (pick side with more room so never clamped on player!)
    const faceDir = this.x > this.W * 0.62 ? -1 : 1;
    this.angle = faceDir === 1 ? 0 : Math.PI;
    this._spawnGearAt(clamp(this.x + faceDir * 240, 120, this.W - 120), this.y, -faceDir);
    this._spawnGearAt(clamp(this.x + faceDir * 390, 140, this.W - 140), clamp(this.y - 90, 100, this.H - 100), faceDir);
    this._spawnGearAt(clamp(this.x - faceDir * 240, 120, this.W - 120), clamp(this.y + 120, 100, this.H - 100), faceDir);
    // The two anchors arrive with the terminals they guard (§8.6).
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

  /** Where the anchor of a terminal stands: on the far side from the other terminal, so the way across stays open. */
  _anchorHome(side) {
    const t = side === 'plus' ? this.circuit.plus : this.circuit.minus;
    const o = side === 'plus' ? this.circuit.minus : this.circuit.plus;
    const d = Math.hypot(t.x - o.x, t.y - o.y) || 1;
    const off = this.b.P1_ANCHOR_OFFSET;
    return { x: t.x + ((t.x - o.x) / d) * off, y: t.y + ((t.y - o.y) / d) * off };
  }

  _spawnAnchor(side) {
    const { x, y } = this._anchorHome(side);
    const color = pickDropColor(this.game.rand, this.game.balance.d0.P0_DROP_MIX);
    this.enemies.push({
      type: 'anchor',
      side,
      x, y,
      spawnT: this.b.P1_ANCHOR_SPAWN_S, // fades in; cannot grab or be cut until it has landed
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

  _spawnReplacementGear() {
    for (let tries = 0; tries < 10; tries++) {
      const x = 130 + this.game.rand() * (this.W - 260);
      const y = 110 + this.game.rand() * (this.H - 220);
      if (Math.hypot(x - this.x, y - this.y) >= 200) {
        this._spawnGearAt(x, y, this.game.rand() < 0.5 ? 1 : -1);
        return;
      }
    }
    this._spawnGearAt(this.W - 150, 200, -1);
  }

  getEndpoints() {
    return {
      x1: this.x - Math.cos(this.angle + this.tailBend) * this.halfLen,
      y1: this.y - Math.sin(this.angle + this.tailBend) * this.halfLen,
      x2: this.x + Math.cos(this.angle) * this.halfLen,
      y2: this.y + Math.sin(this.angle) * this.halfLen,
    };
  }

  /** The body as segments, for anything that tests contact with it. */
  getSegments() {
    const ends = this.getEndpoints();
    if (this.style !== 'whip') return [ends];
    return [
      { x1: ends.x1, y1: ends.y1, x2: this.x, y2: this.y },
      { x1: this.x, y1: this.y, x2: ends.x2, y2: ends.y2 },
    ];
  }

  _terrainSpeed(dt) {
    if (!this.style) return 1;
    const b = this.game.balance.legacy;
    this.boostLeft = Math.max(0, this.boostLeft - dt);
    this.smudgeLeft = Math.max(0, this.smudgeLeft - dt);
    for (const pad of this.pads) {
      pad.cooldown = Math.max(0, pad.cooldown - dt);
      if (pad.cooldown === 0 && Math.abs(this.x - pad.x) <= b.L0_ACCEL_PAD_W / 2 &&
          Math.abs(this.y - pad.y) <= b.L0_ACCEL_PAD_H / 2) {
        this.boostLeft = b.L0_ACCEL_PAD_S;
        pad.cooldown = b.L0_ACCEL_PAD_CD;
      }
    }
    const smudges = this.game.legacyMarks?.smudges || [];
    if (smudges.some(mark => Math.hypot(this.x - mark.x, this.y - mark.y) <= 16)) {
      this.smudgeLeft = b.L0_SMUDGE_SLOW_S;
    }
    return (this.boostLeft > 0 ? b.L0_ACCEL_PAD_BOOST : 1) * (this.smudgeLeft > 0 ? b.L0_SMUDGE_SLOW : 1);
  }

  _addGauge(amount) {
    this.gauge += amount;
    this.lastProgressAt = this.elapsed;
    if (this.stage === 1 && this.gauge >= this.b.P1_EVOLVE_2) this._unlockElastic();
    if (this.stage === 2 && this.gauge >= this.b.P1_EVOLVE_3) this._unlockCircuit();
  }

  _unlockElastic() {
    this.stage = 2;
    this.stageFloor = this.b.P1_EVOLVE_2;
    this.game.triggerEvolution('A4', null, this.x, this.y);
    this.game.track('evolve_1d', { stage: 2, timeMs: Math.round(this.game.timeMs) });
  }

  _unlockCircuit() {
    this.stage = 3;
    this.stageFloor = this.b.P1_EVOLVE_3;
    this.circuit.activate();
    this._spawnAnchor('plus');
    this._spawnAnchor('minus');
    this.game.triggerEvolution('C5', null, this.x, this.y);
    this.game.particles.ring(this.circuit.plus.x, this.circuit.plus.y, 90, 'vermilion', 0.6);
    this.game.particles.ring(this.circuit.minus.x, this.circuit.minus.y, 90, 'cobalt', 0.6);
    this.game.hud.showNotice('Circuit — Touch +, then reach −', this.game.timeMs / 1000, this.game.audio, 'Unlocked');
    this.game.track('evolve_1d', { stage: 3, timeMs: Math.round(this.game.timeMs) });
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
    this.returnDropCd = Math.max(0, this.returnDropCd - dt);
    if (this.shotCd > 0) this.shotCd = Math.max(0, this.shotCd - dt);
    if (this.quillCd > 0) this.quillCd = Math.max(0, this.quillCd - dt);
    if (this.muzzleWarnTimer > 0) this.muzzleWarnTimer = Math.max(0, this.muzzleWarnTimer - dt);

    if (this.circuitFlash > 0) this.circuitFlash = Math.max(0, this.circuitFlash - dt);

    // Gauge decay (§8.3: 0.3/s), never below what is already unlocked
    if (this.gauge > this.stageFloor) {
      this.gauge = Math.max(this.stageFloor, this.gauge - this.b.P1_DECAY * dt);
    }

    if (this.latch && !this.enemies.includes(this.latch.anchor)) this.latch = null;
    const charging = this.stage >= 2 && input.spaceDown && this.launchTimer <= 0;

    // Center movement with 0.25s inertia (§3.6, §8.3)
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (ix !== 0 || iy !== 0) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }
    // An anchor holds the body in place; pulling back for a launch slows it.
    const terrainSpeed = this._terrainSpeed(dt);
    const moveMul = this.latch ? 0 : (charging ? this.b.P1_PULL_MOVE_MUL : 1) * terrainSpeed;
    const moveSpeed = this.b.P1_MOVE_SPEED * (this.game.hasAugment?.('velocity') ? AUGMENT.velocity.move1d : 1);
    const targetVx = ix * moveSpeed * moveMul;
    const targetVy = iy * moveSpeed * moveMul;
    const blend = clamp(dt / this.b.P1_INERTIA_S, 0, 1);
    this.vx += (targetVx - this.vx) * blend;
    this.vy += (targetVy - this.vy) * blend;

    // Auto-aim (§3.6): the line turns about its centre towards the pointer, or along the way it moves when
    // only the keyboard is in use. An anchor's grip holds the angle until the line snaps free.
    if (input.mouseMoved || input.mouseDown || input.mousePressed) this.aimBy = 'mouse';
    else if (input.fPressed) this.aimBy = 'keys';
    let aimAt = null;
    if (this.aimBy === 'mouse') {
      if (Math.hypot(input.mouseX - this.x, input.mouseY - this.y) > 14) {
        aimAt = Math.atan2(input.mouseY - this.y, input.mouseX - this.x);
      }
    } else if (ix !== 0 || iy !== 0) {
      aimAt = Math.atan2(iy, ix);
    }
    let dAngle = 0;
    if (aimAt !== null && !this.latch && this.launchTimer <= 0) {
      const turn = Math.atan2(Math.sin(aimAt - this.angle), Math.cos(aimAt - this.angle));
      const step = ((this.b.P1_PIVOT_DPS * this.b.P1_AIM_TURN_MUL * Math.PI) / 180) * dt;
      dAngle = clamp(turn, -step, step);
    }

    if (this.style === 'whip' && !this.latch) {
      const legacy = this.game.balance.legacy;
      const limit = legacy.L1_WHIP_CURVE_MAX_DEG * Math.PI / 180;
      const lag = legacy.L1_WHIP_CURVE_LAG_S;
      // The trailing half follows sideways motion and lags behind a pivot, within the same 35° arc.
      const sideways = iy * Math.cos(this.angle) - ix * Math.sin(this.angle);
      const target = clamp(sideways * limit - (dAngle / dt) * lag, -limit, limit);
      this.tailBend += (target - this.tailBend) * (1 - Math.exp(-dt / lag));
    }

    if (Math.abs(dAngle) > 0.00001) {
      this.angle += dAngle;

      // Occasional ink drip from the turning tip (§3.6)
      if (Math.random() < dt * 4) {
        const ep = this.getEndpoints();
        this.game.particles.burst(ep.x2, ep.y2, 1, this.game.selectedColor, 35, 'dot', 0.3);
      }
    }

    this._updateLatch(dt, input.spacePressed);
    this._updateLaunch(dt, charging, ix, iy);
    const flyingThisStep = this.launchTimer > 0;

    // Apply translation
    if (this.latch) {
      this.vx = 0;
      this.vy = 0;
    } else if (flyingThisStep) {
      this._flyLaunch(dt);
    } else {
      this.x = clamp(this.x + this.vx * dt, 40, this.W - 40);
      this.y = clamp(this.y + this.vy * dt, 44, this.H - 44);
    }

    // Firing Ink Bullets: the ink action, left click or F (§3.6, §3.9.1). A click shorter than a frame still fires.
    const byMouse = input.mouseDown || input.mousePressed;
    if ((byMouse || input.fDown || input.fPressed) && this.shotCd <= 0) {
      this._tryFireBullet(byMouse, input.mouseX, input.mouseY);
    }

    // Update projectiles, enemies, cuts, loose drops
    this.echoCooldown = Math.max(0, this.echoCooldown - dt);
    this._updateEcho(dt);
    this._updateBullets(dt);
    this._updateEnemiesAndCuts(dt, flyingThisStep);
    if (this.done) return;
    this._updateLooseDrops(dt);
    this._updateCircuit(dt);
    if (this.done) return;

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
        if (item.type === 'gear') this._spawnReplacementGear();
        else this._spawnAnchor(item.side);
      }
    }

    this.game.eyeX = this.x;
    this.game.eyeY = this.y;
  }

  /** One press of Space snaps the anchor at once; otherwise it gives way after P1_ANCHOR_HOLD_S. Nobody stays stuck. */
  _updateLatch(dt, snap) {
    const l = this.latch;
    if (!l) return;
    l.t += dt;
    if (snap) this.snaps++;
    if (snap || l.t >= this.b.P1_ANCHOR_HOLD_S) {
      this.latch = null;
      this._killEnemy(this.enemies.indexOf(l.anchor), true);
    }
  }

  /** Space: hold to pull back (up to P1_PULL_MAX_S), release to fly. The whole body is the blade while it flies. */
  _updateLaunch(dt, charging, ix, iy) {
    if (charging) {
      this.pull = Math.min(this.b.P1_PULL_MAX_S, this.pull + dt);
      return;
    }
    if (this.pull <= 0) return;
    const power = this.pull / this.b.P1_PULL_MAX_S;
    this.pull = 0;
    if (this.stage < 2 || this.launchTimer > 0) return;

    // Towards the held direction, or straight ahead along the line.
    const dx = ix || iy ? ix : Math.cos(this.angle);
    const dy = ix || iy ? iy : Math.sin(this.angle);
    this.launchVx = dx * this.b.P1_LAUNCH_SPEED;
    this.launchVy = dy * this.b.P1_LAUNCH_SPEED;
    this.launchTimer = this.b.P1_LAUNCH_S * (this.b.P1_LAUNCH_MIN_POWER + (1 - this.b.P1_LAUNCH_MIN_POWER) * power);
    this.launchBounced = false;
    this.launches++;
    this.game.audio.playLunge();
    this.game.particles.burst(this.x, this.y, 6, 'pencil', 120, 'dot', 0.25);
    if (this.latch) {
      // Tearing free takes the anchor with it.
      const anchor = this.latch.anchor;
      this.latch = null;
      this._killEnemy(this.enemies.indexOf(anchor), true);
    }
  }

  _flyLaunch(dt) {
    const flightDt = Math.min(dt, this.launchTimer);
    this.launchTimer -= flightDt;
    if (this.launchTimer < 1e-9) this.launchTimer = 0; // avoid an extra flight step at exact landings
    let nx = this.x + this.launchVx * flightDt;
    let ny = this.y + this.launchVy * flightDt;
    const hitX = nx < 40 || nx > this.W - 40;
    const hitY = ny < 44 || ny > this.H - 44;
    if (hitX || hitY) {
      if (this.launchBounced) {
        this.launchTimer = 0; // one bounce only (§3.6)
      } else {
        this.launchBounced = true;
        if (hitX) this.launchVx = -this.launchVx;
        if (hitY) this.launchVy = -this.launchVy;
      }
      nx = clamp(nx, 40, this.W - 40);
      ny = clamp(ny, 44, this.H - 44);
    }
    this.x = nx;
    this.y = ny;
    if (Math.random() < flightDt * 40) this.game.particles.burst(this.x, this.y, 1, 'pencil', 30, 'dot', 0.22);
    if (this.launchTimer <= 0) {
      // Land with ordinary walking speed in the same direction.
      const k = this.b.P1_MOVE_SPEED / this.b.P1_LAUNCH_SPEED;
      this.vx = this.launchVx * k;
      this.vy = this.launchVy * k;
    }
  }

  _updateCircuit(dt) {
    const c = this.circuit;
    const ev = c.update(dt, this.getSegments(), !!this.latch);
    if (!ev) return;
    if (ev === 'armed') {
      this.circuitFlash = 0.3;
      this.game.audio.playMagnet();
      this.game.particles.ring(c.plus.x, c.plus.y, 60, 'vermilion', 0.4);
    } else if (ev === 'expired') {
      this.game.particles.burst(c.plus.x, c.plus.y, 4, 'pencil', 60, 'dot', 0.3);
    } else {
      this._closeCircuit(ev === 'auto');
    }
  }

  /** The circuit is the only gate into 2D (§3.3). The assist closes it for a smaller reward. */
  _closeCircuit(auto) {
    const c = this.circuit;
    this.gauge += this.b.P1_GATE_PER_CIRCUIT;
    this.game.addQuills(auto ? this.b.P1_CIRCUIT_AUTO_REWARD : this.b.P1_QUILL_PER_CIRCUIT);
    this.game.particles.burst(c.plus.x, c.plus.y, 12, 'ochre', 170, 'scrap', 0.5);
    this.game.particles.burst(c.minus.x, c.minus.y, 12, 'ochre', 170, 'scrap', 0.5);
    this.game.recordLineStroke(c.plus.x, c.plus.y, c.minus.x, c.minus.y, 'ochre');
    if (auto) {
      this.game.hud.showNotice('Circuit closed automatically', this.game.timeMs / 1000, this.game.audio, 'Assist');
    }
    this.game.track('circuit', {
      by: auto ? 'auto' : 'direct',
      attempts: c.attempts,
      sinceUnlockMs: Math.round(c.sinceOn * 1000),
      timeMs: Math.round(this.game.timeMs),
    });
    this._complete1D();
  }

  _tryFireBullet(useMouseAim, mx, my) {
    // An empty bottle hands over to the next colour that still has ink; the muzzle only warns when all are dry.
    const stock = this.game.dropsByColor;
    if ((stock[this.game.selectedColor] || 0) < this.b.P1_SHOT_COST) {
      const at = ELEMENT_LIST.indexOf(this.game.selectedColor);
      const next = ELEMENT_LIST.map((_, i) => ELEMENT_LIST[(at + 1 + i) % ELEMENT_LIST.length])
        .find(c => (stock[c] || 0) >= this.b.P1_SHOT_COST);
      if (!next) {
        this.muzzleWarnTimer = 0.35;
        this.shotCd = 0.25;
        return;
      }
      this.game.selectedColor = next;
    }
    const color = this.game.selectedColor;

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
        if (!this.latch) {
          this.angle = Math.atan2(dy, dx);
          const ep2 = this.getEndpoints();
          sx = ep2.x2;
          sy = ep2.y2;
        }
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

  _updateEnemiesAndCuts(dt, launching) {
    const segments = this.getSegments();

    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      if (e.spawnT > 0) e.spawnT = Math.max(0, e.spawnT - dt);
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

      if (e.spawnT > 0 || (this.latch && this.latch.anchor === e)) continue;

      // Only the 6px center black eye is the hurtbox (§0.1); blades outside center cut enemies!
      const eyeDist = Math.hypot(e.x - this.x, e.y - this.y);
      const touching = segments.some(s =>
        distToSegment(e.x, e.y, s.x1, s.y1, s.x2, s.y2) <= e.r + this.b.P1_THICKNESS * 0.55);

      if (e.type === 'anchor') {
        // An anchor grabs the line instead of being cut (§3.6). A launch cuts it, and it cannot hold a line that is already held.
        if (!touching) continue;
        if (launching || this.latch) {
          this._killEnemy(i, true);
        } else {
          const dx = e.x - this.x;
          const dy = e.y - this.y;
          const ahead = dx * Math.cos(this.angle) + dy * Math.sin(this.angle);
          const gripAngle = this.angle + (ahead < 0 ? this.tailBend : 0);
          const along = clamp(dx * Math.cos(gripAngle) + dy * Math.sin(gripAngle), -this.halfLen, this.halfLen);
          this.latch = { anchor: e, t: 0, along };
          this.game.audio.playRollBeat();
          this.game.particles.burst(e.x, e.y, 5, 'pencil', 80, 'dot', 0.3);
        }
        continue;
      }

      if (touching && (launching || eyeDist > this.b.P1_EYE_R + 8)) {
        this._killEnemy(i, true);
        continue;
      }

      if (!launching && eyeDist <= e.r * 0.5 + this.b.P1_EYE_R && this.game.invulnTimer <= 0) {
        this.game.damageEye(this.x, this.y, () => {
          this.gauge = Math.max(this.stageFloor, this.gauge - 8);
        });
        if (this.game.mode === 'result') {
          this.done = true;
          return;
        }
      }
    }
  }

  _updateEcho(dt) {
    const echo = this.echo;
    if (!echo) return;
    if (!echo.hit) {
      const index = this.enemies.findIndex(e => e.type === 'gear' &&
        distToSegment(e.x, e.y, echo.x1, echo.y1, echo.x2, echo.y2) <= e.r + this.b.P1_THICKNESS * 0.55);
      if (index !== -1) {
        const target = this.enemies[index];
        echo.hit = true;
        target.hp -= 1;
        target.hitFlash = AUGMENT.double_stroke.echoSeconds;
        if (target.hp <= 0) this._killEnemy(index, false);
        this.game.track('augment_effect', { id: 'double_stroke', dimension: '1D' });
      }
    }
    echo.time -= dt;
    if (echo.time <= 0) this.echo = null;
  }

  _killEnemy(index, byCut) {
    const e = this.enemies[index];
    if (!e) return;
    if (this.latch?.anchor === e) this.latch = null;
    this.enemies.splice(index, 1);
    this.respawnQueue.push({ type: e.type, side: e.side, timer: e.type === 'anchor' ? this.b.P1_ANCHOR_RESPAWN_S : 2.0 });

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
      if (this.echoCooldown === 0 && this.game.hasAugment?.('double_stroke')) {
        const dx = Math.sin(this.angle) * this.b.P1_THICKNESS;
        const dy = -Math.cos(this.angle) * this.b.P1_THICKNESS;
        this.echo = { x1: ep.x1 + dx, y1: ep.y1 + dy, x2: ep.x2 + dx, y2: ep.y2 + dy, time: AUGMENT.double_stroke.echoSeconds, hit: false };
        this.echoCooldown = AUGMENT.double_stroke.cooldown;
      }

      // Quill drop on cut (cooldown 3.0s, §8.3)
      if (this.quillCd <= 0) {
        this.game.addQuills(this.b.P1_QUILL_PER_CUT);
        this.quillCd = this.b.P1_QUILL_CUT_CD;
      }

      // Return 1~2 drops that magnetize back after 0.5s (§3.6)
      let retCount = e.type === 'gear' ? this.b.P1_DROP_RETURN_MAX : this.b.P1_DROP_RETURN_MIN;
      if (this.style && e.type === 'gear') {
        if (this.returnDropCd > 0) retCount = this.b.P1_DROP_RETURN_MIN;
        else this.returnDropCd = this.style === 'blade'
          ? this.game.balance.legacy.L1_BLADE_DROP_RETURN_CD : this.game.balance.legacy.L1_BASE_DROP_RETURN_CD;
      }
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

      // A vertex is pinned on every second cut, up to two; the third comes from the circuit (§8.6).
      if (this.verticesPinned < this.b.P1_VERTEX_CAP - 1 &&
          this.cutsCount >= (this.verticesPinned + 1) * this.b.P1_VERTEX_PER_CUTS) {
        this.verticesPinned++;
        this.game.addVertex(this.x, this.y);
      }
      this._addGauge(this.b.P1_GATE_PER_CUT);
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
      // A shot kill adds nothing by itself: the drop it leaves does when it comes back (§3.3).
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

      const radius = 24 + (this.game.hasAugment?.('magnetism') ? AUGMENT.magnetism.pickup : 0);
      if (dist <= radius) {
        this.looseDrops.splice(i, 1);
        this.game.collectInkDrop(d.color, this.x, this.y);
        this.dropsRecoveredIn1D++;
        this._addGauge(this.b.P1_GATE_PER_DROP);
      }
    }
  }

  /** Time cap (§3.3, v1.2.2): 2D opens without the circuit, so there is no circuit quill bonus. */
  completeByTimeCap() {
    this._complete1D();
  }

  _complete1D() {
    if (this.done) return;
    this.done = true;
    this.latch = null;
    // Every live transition adds one vertex; the other two are earned from cuts.
    if (this.verticesPinned < this.b.P1_VERTEX_CAP) {
      this.verticesPinned++;
      this.game.addVertex(this.x, this.y);
    }
    // Absorb remaining loose drops
    for (const d of this.looseDrops) {
      this.game.addDropToInventory(d.color, 1);
    }
    this.looseDrops.length = 0;
    this.game.on1DComplete();
  }

  getHudInfo() {
    const c = this.circuit;
    const dry = this.game.totalDropsRemaining <= 0;
    let hint = 'Shoot or cut the gears to grow';
    if (this.latch) {
      hint = 'Caught! Press Space to snap free';
    } else if (c.state === 'armed') {
      hint = 'Reach −';
    } else if (c.state === 'idle') {
      hint = 'Touch +, then reach −';
    } else if (dry) {
      hint = 'Out of ink. Cut enemies for drops.';
    } else if (this.stage === 2 && this.launches === 0) {
      hint = 'Hold Space to charge. Release to launch.';
    } else if (this.elapsed - this.lastProgressAt > 12) {
      hint = 'Cut enemies to recover drops';
    }
    const keys = [
      legendKey(KEY.move, 'Move'),
      legendKey(KEY.ink, 'Shoot', { fresh: this.shotsFired === 0, off: dry }),
    ];
    if (this.latch) keys.push(legendKey(KEY.burst, 'Snap free', { fresh: true }));
    else if (this.stage >= 2) keys.push(legendKey(KEY.burst, 'Hold: Launch', { fresh: this.launches === 0 }));
    if (ELEMENT_LIST.filter(col => (this.game.dropsByColor[col] || 0) > 0).length > 1) {
      keys.push(legendKey(KEY.color, 'Color'));
    }
    let gaugeText = `${Math.floor(this.gauge)}/${this.stage === 1 ? this.b.P1_EVOLVE_2 : this.b.P1_EVOLVE_3}`;
    if (c.state === 'armed') gaugeText = `${c.timeLeft.toFixed(1)}s`;
    else if (this.stage === 3) gaugeText = '＋→－';
    return {
      gaugeText,
      circuitStep: c.state === 'armed' ? 'minus' : c.state === 'idle' ? 'plus' : null,
      dimLabel: ['', '1D · Line', '1D · Elastic', '1D · Circuit'][this.stage],
      hint,
      keys,
    };
  }

  /** The move to try next, as a tag riding over the line. Being caught outranks everything else. */
  _freshTag() {
    if (this.latch) return { keys: KEY.burst, text: 'Snap free' };
    if (this.launchTimer > 0 || this.pull > 0) return null;
    if (this.stage >= 2 && this.launches === 0) return { keys: KEY.burst, text: 'Hold, then release to launch' };
    if (this.shotsFired === 0 && this.game.totalDropsRemaining > 0) return { keys: KEY.ink, text: 'Shoot' };
    return null;
  }

  getDebug() {
    return {
      x: Math.round(this.x),
      y: Math.round(this.y),
      angle: Number(this.angle.toFixed(2)),
      gauge: Number(this.gauge.toFixed(2)),
      stage: this.stage,
      circuit: this.circuit.state,
      circuitBy: this.circuit.closedBy,
      circuitTimeLeft: Number(this.circuit.timeLeft.toFixed(2)),
      latched: !!this.latch,
      aimBy: this.aimBy,
      launches: this.launches,
      snaps: this.snaps,
      launching: this.launchTimer > 0,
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
      terminals: this.circuit.state === 'off' ? null : { plus: this.circuit.plus, minus: this.circuit.minus },
    };
  }

  /** Terminals, the guide line and the live `+ → −` window (§3.6). */
  _renderCircuit(ctx) {
    const c = this.circuit;
    if (c.state === 'off') return;
    const armed = c.state === 'armed';
    const pulse = (this.elapsed * 1.6) % 1;

    ctx.save();
    ctx.lineCap = 'round';

    // Guide: a dotted line from `+` to `−` that blinks without getting in the way
    if (c.guideOn && Math.floor(this.elapsed * 4) % 2 === 0) {
      ctx.strokeStyle = PALETTE.pencil;
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 10]);
      ctx.beginPath();
      ctx.moveTo(c.plus.x, c.plus.y);
      ctx.lineTo(c.minus.x, c.minus.y);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Current running from `+` to the body while the window is open
    if (armed) {
      ctx.strokeStyle = PALETTE.ochre;
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 2.5;
      drawWobbleLine(ctx, c.plus.x, c.plus.y, this.x, this.y, Math.floor(this.elapsed * 30), 5);
      ctx.globalAlpha = 1;
    }

    const drawTerminal = (t, sign, hex, isTarget, isDone) => {
      if (isTarget) {
        // Contact radius of the terminal to touch next, breathing outwards
        ctx.strokeStyle = hex;
        ctx.globalAlpha = 0.55 * (1 - pulse);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(t.x, t.y, 15 + (c.touchR - 15) * pulse + 6, 0, Math.PI * 2);
        ctx.stroke();
        ctx.globalAlpha = 1;
      }
      ctx.fillStyle = isDone ? hex : PALETTE.paper;
      ctx.strokeStyle = hex;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(t.x, t.y, 15, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = isDone ? PALETTE.paper : hex;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(t.x - 7, t.y);
      ctx.lineTo(t.x + 7, t.y);
      if (sign === '+') {
        ctx.moveTo(t.x, t.y - 7);
        ctx.lineTo(t.x, t.y + 7);
      }
      ctx.stroke();
    };
    drawTerminal(c.plus, '+', PALETTE.vermilion, !armed, armed);
    drawTerminal(c.minus, '-', PALETTE.cobalt, armed, false);

    // The order to touch them in, readable without the toast
    ctx.fillStyle = PALETTE.pencil;
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('1', c.plus.x, c.plus.y - 26);
    ctx.fillText('2', c.minus.x, c.minus.y - 26);

    // Time left to reach `−`, as a ring that empties around it
    if (armed) {
      ctx.strokeStyle = PALETTE.ochre;
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(c.minus.x, c.minus.y, 23, -Math.PI / 2, -Math.PI / 2 + (c.timeLeft / c.seqS) * Math.PI * 2);
      ctx.stroke();
    }
    if (this.circuitFlash > 0) {
      ctx.strokeStyle = PALETTE.ochre;
      ctx.globalAlpha = this.circuitFlash / 0.3;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.plus.x, c.plus.y, 15 + (1 - this.circuitFlash / 0.3) * 30, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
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

    if (this.style) {
      const b = this.game.balance.legacy;
      ctx.save();
      ctx.fillStyle = PALETTE.ink;
      for (const mark of this.game.legacyMarks?.smudges || []) {
        ctx.globalAlpha = 0.18;
        ctx.beginPath();
        ctx.ellipse(mark.x, mark.y, 16, 11, -0.3, 0, 2 * Math.PI);
        ctx.fill();
      }
      for (const pad of this.pads) {
        ctx.globalAlpha = pad.cooldown > 0 ? 0.13 : 0.42;
        ctx.fillRect(pad.x - b.L0_ACCEL_PAD_W / 2, pad.y - b.L0_ACCEL_PAD_H / 2, b.L0_ACCEL_PAD_W, b.L0_ACCEL_PAD_H);
      }
      ctx.restore();
    }

    // Loose ink drops returning to player
    for (const d of this.looseDrops) {
      drawDropShape(ctx, d.x, d.y, 4.5, d.color, 0.95);
    }

    if (this.echo) {
      ctx.save();
      ctx.strokeStyle = PALETTE.cobalt;
      ctx.globalAlpha = this.echo.time / AUGMENT.double_stroke.echoSeconds;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(this.echo.x1, this.echo.y1);
      ctx.lineTo(this.echo.x2, this.echo.y2);
      ctx.stroke();
      ctx.restore();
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

    this._renderCircuit(ctx);

    // 1D Enemies (pencil wireframe + hatching + colored ink core)
    for (const e of this.enemies) {
      const held = !!this.latch && this.latch.anchor === e;
      const landed = e.spawnT > 0 ? 1 - e.spawnT / this.b.P1_ANCHOR_SPAWN_S : 1;
      ctx.save();
      ctx.translate(e.x, e.y);
      if (held) {
        // How long until the anchor lets go by itself
        const twist = clamp(this.latch.t / this.b.P1_ANCHOR_HOLD_S, 0, 1);
        ctx.strokeStyle = PALETTE.vermilion;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(0, 0, e.r + 12, -Math.PI / 2, -Math.PI / 2 + Math.max(0.05, twist) * Math.PI * 2);
        ctx.stroke();
      }
      ctx.rotate(e.rot);
      ctx.globalAlpha = landed;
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
        ctx.globalAlpha = 0.45 * landed;
        ctx.beginPath();
        ctx.moveTo(-10, -10); ctx.lineTo(10, 10);
        ctx.moveTo(-10, 0); ctx.lineTo(0, 10);
        ctx.moveTo(0, -10); ctx.lineTo(10, 0);
        ctx.stroke();
      } else {
        // Anchor: wireframe square + cross
        ctx.strokeStyle = e.hitFlash > 0 || held ? PALETTE.vermilion : PALETTE.pencil;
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
      ctx.globalAlpha = landed;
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
      if (this.launchTimer > 0) {
        // Afterimages trailing the launch
        ctx.strokeStyle = PALETTE.pencil;
        ctx.lineWidth = 9;
        for (let g = 1; g <= 3; g++) {
          const ox = -this.launchVx * 0.018 * g;
          const oy = -this.launchVy * 0.018 * g;
          ctx.globalAlpha = 0.3 - g * 0.08;
          ctx.beginPath();
          ctx.moveTo(ep.x1 + ox, ep.y1 + oy);
          ctx.lineTo(this.x + ox, this.y + oy);
          ctx.lineTo(ep.x2 + ox, ep.y2 + oy);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      // Outer subtle ink bleed
      ctx.strokeStyle = 'rgba(20, 20, 20, 0.22)';
      ctx.lineWidth = this.b.P1_THICKNESS + 5;
      const body = this.getSegments();
      for (const s of body) drawWobbleLine(ctx, s.x1, s.y1, s.x2, s.y2, 3, 1.3);
      // Core thick ink line
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = this.b.P1_THICKNESS + (this.style ? 0 : 1);
      for (const s of body) drawWobbleLine(ctx, s.x1, s.y1, s.x2, s.y2, 7, 0.9);

      // Pull gauge: the ring closes as Space is held
      if (this.pull > 0) {
        const power = this.pull / this.b.P1_PULL_MAX_S;
        ctx.strokeStyle = PALETTE.vermilion;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(this.x, this.y, 17, -Math.PI / 2, -Math.PI / 2 + power * Math.PI * 2);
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

    const tag = !this.done && this._freshTag();
    if (tag) {
      const above = this.y > 150;
      const lift = this.halfLen * Math.abs(Math.sin(this.angle)) + 34;
      drawKeyTag(ctx, this.x, this.y + (above ? -lift : lift), tag.keys, tag.text, 0.95, this.elapsed, this.W, this.H);
    }
  }
}
