import { BossFight } from './boss.js';
import { LIFT_SECONDS, fitImprint, makeFlap, drawFlap } from './paper-motion.js';
import { findCorners } from './shape.js';
import { AUGMENT } from './augments.js';
import {
  ELEMENT_LIST,
  PALETTE,
  pickDropColor,
  drawDropShape,
  drawWobbleLine,
  getElementHex,
  clamp,
} from './rng.js';
import { drawClosingStroke, measureFaceOutline } from './editor-marks.js';
import { inkSpread, spreadReach, heartbeat, guideLoop, guideAt, guideDots } from './loop-feel.js';
import { KEY, legendKey, drawKeyTag } from './keys.js';

/** Reach of the ward: a shot this close to the eye raises it, and it soaks up shots inside the same ring. */
const WARD_R = 58;

function segIntersect(ax, ay, bx, by, cx, cy, dx, dy) {
  const rX = bx - ax;
  const rY = by - ay;
  const sX = dx - cx;
  const sY = dy - cy;
  const denom = rX * sY - rY * sX;
  if (Math.abs(denom) < 1e-6) return null;
  const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
  const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
  if (t >= 0 && t <= 1 && u >= 0 && u <= 1) {
    return { x: ax + t * rX, y: ay + t * rY };
  }
  return null;
}

// Reflect motion on the first crossed edge of an open trail or a closed paper face.
function firstEdgeCrossing(from, to, points, closed) {
  let nearest = null;
  let distance = Infinity;
  for (let i = closed ? 0 : 1; i < points.length; i++) {
    const a = points[(i + points.length - 1) % points.length], b = points[i];
    const hit = segIntersect(from.x, from.y, to.x, to.y, a.x, a.y, b.x, b.y);
    if (!hit) continue;
    const d = Math.hypot(hit.x - from.x, hit.y - from.y);
    if (d >= distance) continue;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    nearest = { ...hit, nx: (b.y - a.y) / length, ny: (a.x - b.x) / length };
    distance = d;
  }
  return nearest;
}

function polygonAreaAndCentroid(pts) {
  let area2 = 0;
  let cx = 0;
  let cy = 0;
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    const cross = a.x * b.y - b.x * a.y;
    area2 += cross;
    cx += (a.x + b.x) * cross;
    cy += (a.y + b.y) * cross;
  }
  const area = Math.abs(area2) * 0.5;
  if (Math.abs(area2) < 1e-4) {
    let sx = 0, sy = 0;
    for (const p of pts) { sx += p.x; sy += p.y; }
    return { area: 0, cx: sx / n, cy: sy / n };
  }
  return { area, cx: cx / (3 * area2), cy: cy / (3 * area2) };
}

function pointInPolygon(px, py, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i].x, yi = pts[i].y;
    const xj = pts[j].x, yj = pts[j].y;
    const intersect = ((yi > py) !== (yj > py)) &&
      (px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function nearFaceEdge(x, y, pts, radius) {
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[j], b = pts[i];
    const distance = distToWall(x, y, { x1: a.x, y1: a.y, x2: b.x, y2: b.y });
    if (distance.dist <= radius) return true;
  }
  return false;
}

function simplifyPolygon(pts, maxVerts = 8) {
  if (pts.length <= maxVerts) return pts.map((p) => ({ x: p.x, y: p.y }));
  const step = pts.length / maxVerts;
  const out = [];
  for (let i = 0; i < maxVerts; i++) {
    const p = pts[Math.floor(i * step)];
    out.push({ x: p.x, y: p.y });
  }
  return out;
}

function distToWall(px, py, w) {
  const dx = w.x2 - w.x1;
  const dy = w.y2 - w.y1;
  const lenSq = dx * dx + dy * dy || 1;
  const t = clamp(((px - w.x1) * dx + (py - w.y1) * dy) / lenSq, 0, 1);
  const cx = w.x1 + t * dx;
  const cy = w.y1 + t * dy;
  return { dist: Math.hypot(px - cx, py - cy), cx, cy };
}

function residueLength(pts) {
  let length = 0;
  for (let i = 1; i < pts.length; i++) length += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  return length;
}

function tracePath(ctx, pts) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
}

// The enclosing face can be long or concave. Distance to its centre would miss objects at a tip.
function nearestToOutline(objects, points, radius, limit) {
  const candidates = [];
  for (const object of objects) {
    let distance = Infinity;
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const a = points[j], b = points[i];
      const hit = distToWall(object.x, object.y, { x1: a.x, y1: a.y, x2: b.x, y2: b.y });
      distance = Math.min(distance, hit.dist);
    }
    if (distance <= radius) candidates.push({ object, distance });
  }
  candidates.sort((a, b) => a.distance - b.distance);
  return candidates.slice(0, limit).map((candidate) => candidate.object);
}

export class Stage2D {
  constructor(game) {
    this.game = game;
    this.b = game.balance.d2;
    this.compB = game.balance.completeness;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    this.x = this.W / 2;
    this.y = this.H / 2;
    this.vx = 0;
    this.vy = 0;
    this.angle = -Math.PI / 2;
    this.facingX = 1;
    this.facingY = 0;

    // Rolling cadence (3-beat triangle)
    this.rollPhase = 0;
    this.rollLockTimer = 0;
    this.rollDirX = 1;
    this.rollDirY = 0;
    this.squashTimer = 0;

    // Lunge (Space)
    this.lungeTimer = 0;
    this.lungeCd = 0;
    this.lungeDirX = 1;
    this.lungeDirY = 0;
    this.lungePierceLeft = 1;
    this.afterimages = [];

    // Line-fragment abilities (optional)
    this.slashCd = 0;
    this.slashes = [];
    this.ward = null;
    this.lungeUnlockedAt = null;
    this.slashUnlockedAt = null;
    this.lunges = 0;
    this.slashUses = 0;
    this.wardUses = 0;
    this.shortTipAt = -Infinity;
    this.quillCutCd = 0;

    // Trail & closed faces
    this.trail = []; // [{ x, y, age }]
    this.trailLen = 0;
    this.closedPolys = []; // visual rendered faces on the graph paper
    // Occupancy grid of already-closed area (4px cells) for the overlap rule (§3.7.2-2).
    this.maskCell = 4;
    this.maskW = Math.ceil(this.W / this.maskCell);
    this.maskH = Math.ceil(this.H / this.maskCell);
    this.closedMask = new Uint8Array(this.maskW * this.maskH);
    // Settled faces are flattened into one layer so overlaps never stack into a dark blob.
    this.settledLayer = document.createElement('canvas');
    this.settledLayer.width = this.W;
    this.settledLayer.height = this.H;
    this.settledDirty = true;
    this.settledGen = 0;

    // Enemies, bullets, field drops
    this.enemies = [];
    this.bullets = [];
    this.drops = [];
    this.watcherCount = 0;
    this.grayCount = 0;
    this.dropSpawnTimer = 2.0;

    this.elapsed = 0;
    this.lastFaceAt = 0;
    this.redDotActive = false;
    this.done = false;

    // Rubbed-out trail the eraser leaves behind, and the run of faces closed in quick succession.
    this.residues = [];
    this.chain = 0;
    this.lastChainAt = -Infinity;
    this.chainSaidAt = -Infinity;
  }

  enter(startX, startY) {
    const legacy = this.game.balance.legacy;
    const style = legacy && legacy.LEGACY_ENABLED !== false ? this.game.style1D : null;
    const spike = style === 'spike';
    const ward = style === 'ward';
    this.legacyStyle = style;
    const lungeSpeed = spike ? legacy.L2_SPIKE_LUNGE_SPEED : this.b.P2_LUNGE_SPEED;
    this.lungeSpeed = this.game.hasAugment?.('double_stroke')
      ? Math.min(AUGMENT.double_stroke.maxThrustSpeed, lungeSpeed * AUGMENT.double_stroke.thrustSpeed)
      : lungeSpeed;
    this.lungeCooldown = spike ? legacy.L2_SPIKE_LUNGE_CD : this.b.P2_LUNGE_CD;
    this.lungePierce = spike ? legacy.L2_SPIKE_LUNGE_PIERCE : 1;
    this.wardUnlocked = !spike;
    this.wardSeconds = ward ? legacy.L2_WARD_S : this.b.P2_WARD_S;
    this.wardAbsorb = ward ? legacy.L2_WARD_ABSORB : this.b.P2_WARD_ABSORB;
    this.wardAbsorbCobalt = ward ? legacy.L2_WARD_ABSORB_COBALT : this.b.P2_WARD_ABSORB_COBALT;
    this.damageCompleteness = ward ? legacy.L2_WARD_HIT_COMPLETE : this.compB.COMPLETE_HIT;
    this.moveMultiplier = this.game.hasAugment?.('velocity') ? AUGMENT.velocity.move2d : 1;
    this.trailSeconds = this.game.hasAugment?.('long_memory') ? AUGMENT.long_memory.trailSeconds : this.b.P2_TRAIL_LIFE;
    this.closeSnap = this.game.hasAugment?.('precision') ? AUGMENT.precision.snap : this.b.P2_CLOSE_SNAP;
    this.cleanseAwarded = false;
    this.reverberateReadyAt = 0;
    this.reportedAugments = new Set();
    this.x = clamp(startX || this.W / 2, 120, this.W - 120);
    this.y = clamp(startY || this.H / 2, 120, this.H - 120);
    this.vx = 0;
    this.vy = 0;
    this.angle = -Math.PI / 2;
    this.facingX = 1;
    this.facingY = 0;
    this.rollPhase = 0;
    this.rollLockTimer = 0;
    this.squashTimer = 0;
    this.lungeTimer = 0;
    this.lungeCd = 0;
    this.afterimages = [];
    this.slashCd = 0;
    this.slashes = [];
    this.ward = null;
    // Moves arrive one at a time: roll first, the lunge after the first face, the slash after the second.
    this.lungeUnlockedAt = null;
    this.slashUnlockedAt = null;
    this.lunges = 0;
    this.slashUses = 0;
    this.wardUses = 0;
    this.shortTipAt = -Infinity;
    this.quillCutCd = 0;
    this.trail = [{ x: this.x, y: this.y, age: 0 }];
    this.trailLen = 0;
    // The first loop is shown, not told: half a dotted loop from where the plane opened (§3.7.6).
    this.guide = guideLoop({ x: this.x, y: this.y }, { W: this.W, H: this.H, walls: this.b.P2_WALLS });
    this.guideEndedAt = null;
    this.closable = null;
    this.closableCheckIn = 0;
    this.closedPolys = [];
    this.firstFlap = null;
    this.boss = null;
    this.enteredAtMs = this.game.timeMs;
    this.lastAssistTip = null;
    this.colorEffects = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0 };
    const marks = this.game.legacyMarks;
    // Earlier dimensions let the eye travel farther into the margins. Leave enough room
    // to draw around a mark earned at the edge, without changing its recorded source.
    const onPaper = (p, kind) => ({
      x: clamp(p.x, 70, this.W - 70),
      y: clamp(p.y, 72, this.H - 72),
      kind,
    });
    this.legacyMarks = [
      ...(marks?.pins || []).map(p => onPaper(p, 'pin')),
      ...(marks?.smudges || []).map(p => onPaper(p, 'smudge')),
    ];
    this.closedMask.fill(0);
    this.settledDirty = true;
    this.enemies = [];
    this.bullets = [];
    this.drops = [];
    this.watcherCount = 0;
    this.grayCount = 0;
    this.dropSpawnTimer = 1.5;
    this.elapsed = 0;
    this.lastFaceAt = 0;
    this.redDotActive = false;
    this.done = false;
    this.residues = [];
    this.chain = 0;
    this.lastChainAt = -Infinity;
    this.chainSaidAt = -Infinity;

    this.game.generation = 1;
    this.game.completeness = 0;
    this.game.traits.add('pierce');
    this.game.ensureValidSelectedColor();
    this.game.hud.setFrame('photoshop', 'CANVAS_2D.PSD');
    this.game.hud.queueToast(
      'face',
      'Plane — Roll in a loop to fill a face',
      this.game.timeMs / 1000,
      this.game.audio,
    );
    // Nothing to erase yet: the eraser notices a clean page.
    if ((this.game.hitCount || 0) === 0) this.game.eraserExe?.say('clean');

    // Seed 5 field drops on the graph paper + 2 initial gray dots so the arena feels alive
    for (let i = 0; i < 5; i++) this._spawnFieldDrop();
    this._spawnGrayDot();
    this._spawnGrayDot();
  }

  _spawnFieldDrop() {
    const x = 90 + this.game.rand() * (this.W - 180);
    const y = 80 + this.game.rand() * (this.H - 160);
    this.drops.push({
      x, y,
      color: pickDropColor(this.game.rand, this.game.balance.d0.P0_DROP_MIX),
    });
  }

  _reportPassiveAugment(id) {
    if (this.reportedAugments.has(id)) return;
    this.reportedAugments.add(id);
    this.game.track('augment_effect', { id, stage: '2d' });
  }

  _spawnWatcher() {
    const pos = this.watcherCount === 0
      ? { x: 220, y: 520 }
      : { x: 920, y: 180 };
    this.watcherCount++;
    this.enemies.push({
      type: 'watcher',
      x: pos.x,
      y: pos.y,
      r: 22,
      coneAngle: this.game.rand() * Math.PI * 2,
      coneSpeed: 0.75,
      coneSpread: 0.42,
      coneLen: 260,
      telegraph: 0,
      cooldown: 0,
    });
  }

  _spawnGrayDot() {
    this.grayCount++;
    const x = this.x > this.W / 2 ? 140 + this.game.rand() * 240 : this.W - 380 + this.game.rand() * 240;
    const y = 120 + this.game.rand() * (this.H - 240);
    this.enemies.push({
      type: 'gray',
      x, y,
      r: 12,
      stuck: false,
      offX: 0,
      offY: 0,
    });
  }

  update(dt, input) {
    if (this.done) return;
    this.elapsed += dt;
    if (this.lungeCd > 0) this.lungeCd = Math.max(0, this.lungeCd - dt);
    if (this.slashCd > 0) this.slashCd = Math.max(0, this.slashCd - dt);
    if (this.quillCutCd > 0) this.quillCutCd = Math.max(0, this.quillCutCd - dt);
    if (this.squashTimer > 0) this.squashTimer = Math.max(0, this.squashTimer - dt);

    // Closed faces sink into the paper over P2_CLOSE_SETTLE_S, then join the flattened layer.
    for (const poly of this.closedPolys) {
      if (poly.settled) continue;
      poly.age += dt;
      if (poly.age >= this.b.P2_CLOSE_SETTLE_S) {
        poly.settled = true;
        this.settledDirty = true;
      }
    }

    // Gentle 2D completeness decay (§8.4: 0.2/s) without dropping below gen floor
    const genFloor = this.game.generation >= 4 ? 48 : this.game.generation >= 3 ? 24 : this.game.generation >= 2 ? 10 : 0;
    if (this.game.completeness > genFloor && !this.redDotActive && !this.boss?.beaten &&
        (this.boss || this.game.completeness < this.compB.BOSS_ENTER_COMPLETE)) {
      this.game.completeness = Math.max(genFloor, this.game.completeness - this.b.P2_DECAY * dt);
    }

    // Staggered 2D enemy spawns (§8.6)
    if (!this.boss) {
      if (this.watcherCount === 0 && this.elapsed >= 5) this._spawnWatcher();
      if (this.watcherCount === 1 && this.elapsed >= 30) this._spawnWatcher();
      if (this.enemies.filter((e) => e.type === 'gray').length < 3 && this.elapsed >= 15 && this.game.rand() < dt * 0.25) {
        this._spawnGrayDot();
      }
    }

    // Periodic drop replenishment
    this.dropSpawnTimer -= dt;
    if (this.dropSpawnTimer <= 0) {
      this.dropSpawnTimer = 3.2;
      if (this.drops.length < 7) this._spawnFieldDrop();
    }

    // Input direction (8-dir)
    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iy = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (ix !== 0 || iy !== 0) {
      const l = Math.hypot(ix, iy);
      ix /= l;
      iy /= l;
    }

    // Roll momentum lock (0.06s on vertex land, §3.7.1 & §8.4)
    if (this.rollLockTimer > 0) {
      this.rollLockTimer = Math.max(0, this.rollLockTimer - dt);
      ix = this.rollDirX;
      iy = this.rollDirY;
    } else if (ix !== 0 || iy !== 0) {
      this.rollDirX = ix;
      this.rollDirY = iy;
      this.facingX = ix;
      this.facingY = iy;
    }

    this._updateUnlocks();

    // Triangle Lunge: Space, along the held direction (§3.7.3, §8.4)
    if (this.lungeUnlocked && this.lungeCd <= 0 && this.lungeTimer <= 0 && input.spacePressed) {
      this.lungeTimer = this.b.P2_LUNGE_S;
      this.lungeCd = this.lungeCooldown;
      this.lungePierceLeft = this.lungePierce;
      this.lunges++;
      if (this.game.hasAugment?.('double_stroke')) this._reportPassiveAugment('double_stroke');
      this.lungeDirX = ix !== 0 || iy !== 0 ? ix : this.facingX;
      this.lungeDirY = ix !== 0 || iy !== 0 ? iy : this.facingY;
      this.angle = Math.atan2(this.lungeDirY, this.lungeDirX);
      this.game.audio.playLunge();
      this.game.eyeExpression = 'dash';
      this.game.eyeExprTimer = 0.25;
      this.game.particles.burst(this.x, this.y, 7, this.game.selectedColor, 130, 'scrap', 0.28);
    }

    // Line-fragment abilities (§3.7.4, §3.9.2)
    // Ink action, left click or F: Slash (2 fragments, 300x40 beam). A click slashes towards the pointer.
    if (this.slashUnlocked && (input.fPressed || input.mousePressed) && this.slashCd <= 0) {
      if (this.game.quills >= this.b.P2_SLASH_COST) {
        let dirX = this.facingX;
        let dirY = this.facingY;
        const dx = input.mouseX - this.x;
        const dy = input.mouseY - this.y;
        const d = Math.hypot(dx, dy);
        if (input.mousePressed && d > 8) {
          dirX = dx / d;
          dirY = dy / d;
        }
        this._doSlash(dirX, dirY);
      } else if (this.elapsed - this.shortTipAt > 1.5) {
        this.shortTipAt = this.elapsed;
        this.game.showTip?.(`Slash needs ${this.b.P2_SLASH_COST} line fragments ╱`);
      }
    }
    // Ward (1 fragment, 3s, absorbs 3 shots / 6 if cobalt): it raises itself when a shot comes within reach.
    if (this.wardUnlocked && !this.ward && this.game.quills >= this.b.P2_WARD_COST &&
        this.bullets.some(b => !b.deflected && Math.hypot(b.x - this.x, b.y - this.y) <= WARD_R) &&
        this.game.spendQuills(this.b.P2_WARD_COST)) {
      this.game.traits.add('ward');
      this.wardUses++;
      this.ward = {
        x: this.x,
        y: this.y,
        r: WARD_R,
        life: this.wardSeconds,
        absorbLeft: this.game.selectedColor === 'cobalt' ? this.wardAbsorbCobalt : this.wardAbsorb,
        color: this.game.selectedColor,
      };
      this.game.particles.ring(this.x, this.y, WARD_R, this.game.selectedColor, 0.35);
      this.game.particles.floatText(this.x, this.y - 30, 'Ward!', this.game.selectedColor, 0.9);
    }

    // Calculate speed (Gray dots attached slow player 15% each)
    const attachedGrays = this.enemies.filter((e) => e.type === 'gray' && e.stuck).length;
    const weightMult = Math.max(0.55, 1 - attachedGrays * 0.15);

    const prevX = this.x;
    const prevY = this.y;

    if (this.lungeTimer > 0) {
      this.lungeTimer = Math.max(0, this.lungeTimer - dt);
      this.vx = this.lungeDirX * this.lungeSpeed;
      this.vy = this.lungeDirY * this.lungeSpeed;
      this.afterimages.push({ x: this.x, y: this.y, angle: this.angle, life: 0.18, maxLife: 0.18 });
      if (this.afterimages.length > 5) this.afterimages.shift();
    } else if (ix !== 0 || iy !== 0) {
      const moveSpeed = this.b.P2_TRI_SPEED * weightMult * this.moveMultiplier;
      this.vx = ix * moveSpeed;
      this.vy = iy * moveSpeed;
      if (this.moveMultiplier !== 1) this._reportPassiveAugment('velocity');

      // 3-beat rolling rotation (§3.7.1: P2_ROLL_DPS ~ 5.7 rad/s)
      const sign = ix >= 0 ? 1 : -1;
      const dRot = this.b.P2_ROLL_DPS * weightMult * dt;
      this.angle += sign * dRot;
      this.rollPhase += dRot;
      const beatStep = (Math.PI * 2) / 3;
      if (this.rollPhase >= beatStep) {
        this.rollPhase -= beatStep;
        this.rollLockTimer = this.b.P2_ROLL_LOCK_S;
        this.squashTimer = 0.09;
        this.game.audio.playRollBeat();
        this.game.particles.burst(this.x, this.y + 10, 2, 'pencil', 45, 'dot', 0.22);
      }
    } else {
      this.vx *= Math.exp(-16 * dt);
      this.vy *= Math.exp(-16 * dt);
    }

    this.x = clamp(this.x + this.vx * dt, 44, this.W - 44);
    this.y = clamp(this.y + this.vy * dt, 46, this.H - 48);

    // Smooth wall collision & auto-pushout (no damage, §3.4 & §8.6)
    const wallR = this.b.P2_TRI_R * 0.72;
    const speed = Math.hypot(this.vx, this.vy);
    for (const w of this.b.P2_WALLS) {
      const hit = distToWall(this.x, this.y, w);
      if (hit.dist < wallR) {
        const push = wallR - hit.dist + 1;
        const dx = this.x - hit.cx;
        const dy = this.y - hit.cy;
        const d = Math.hypot(dx, dy) || 1;
        const nx = dx / d;
        const ny = dy / d;
        let sx = 0;
        let sy = 0;
        if (speed > 1) {
          // Pushing straight into a wall would stand still for ever (nothing to slide on).
          // Slip sideways instead: the way the push already leans, or else towards the nearer end.
          const tx = -ny;
          const ty = nx;
          const along = (this.vx * tx + this.vy * ty) / speed;
          if (Math.abs(along) < this.b.P2_WALL_SLIDE_MIN) {
            const toEnd1 = (w.x1 - hit.cx) * tx + (w.y1 - hit.cy) * ty;
            const toEnd2 = (w.x2 - hit.cx) * tx + (w.y2 - hit.cy) * ty;
            const nearer = Math.abs(toEnd1) <= Math.abs(toEnd2) ? toEnd1 : toEnd2;
            const dir = Math.abs(along) > 0.01 ? Math.sign(along) : Math.sign(nearer) || 1;
            const slip = speed * this.b.P2_WALL_SLIDE_MUL * dt * dir;
            sx = tx * slip;
            sy = ty * slip;
          }
        }
        this.x = clamp(this.x + nx * push + sx, 44, this.W - 44);
        this.y = clamp(this.y + ny * push + sy, 46, this.H - 48);
      }
    }

    // Update trail & detect face closing!
    this._updateTrailAndClose(dt, prevX, prevY);
    this._updateLoopCues(dt);
    this._updateResidues(dt);

    // Update afterimages, slashes, ward
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      this.afterimages[i].life -= dt;
      if (this.afterimages[i].life <= 0) this.afterimages.splice(i, 1);
    }
    for (let i = this.slashes.length - 1; i >= 0; i--) {
      this.slashes[i].life -= dt;
      if (this.slashes[i].life <= 0) this.slashes.splice(i, 1);
    }
    if (this.ward) {
      this.ward.life -= dt;
      if (this.ward.life <= 0 || this.ward.absorbLeft <= 0) this.ward = null;
    }

    // Update drops, enemies, bullets
    this._updateDrops();
    this._updateEnemies(dt);
    this._updateBullets(dt);

    // A fatal bullet always ends this run, including on the chapter's final tick.
    if (this.game.mode !== '2d') return;
    if (this.game.facesTotal === 0 && !this.boss &&
        this.game.timeMs - this.enteredAtMs >= this.b.P2_AUTO_CLOSE_S * 1000) {
      this._assistFirstFace();
    }
    if (!this.boss && (this.game.completeness >= this.compB.BOSS_ENTER_COMPLETE ||
        this.game.timeMs >= this.compB.BOSS_ENTER_GRACE_S * 1000)) {
      const by = this.game.completeness >= this.compB.BOSS_ENTER_COMPLETE ? 'completeness' : 'time';
      this.game.completeness = Math.max(this.game.completeness, this.compB.BOSS_ENTER_COMPLETE);
      this.game.bossEnteredBy = by;
      this.boss = new BossFight(this, by);
      this.game.track('eraser_start', { by, timeMs: Math.round(this.game.timeMs) });
    }
    this.boss?.update(dt, this);
    if (this.game.mode !== '2d') return;

    if (this.redDotActive && this.game.completeness >= this.b.P2_GEN5_COMPLETE) {
      const rd = this.b.P2_RED_DOT_POS;
      if (Math.hypot(this.x - rd.x, this.y - rd.y) <= this.b.P2_TRI_R + 18) {
        this.done = true;
        this.game.audio.playEvolve('A5');
        this.game.on2DComplete();
        return;
      }
    }

    this.game.eyeX = this.x;
    this.game.eyeY = this.y;
  }

  _updateTrailAndClose(dt, prevX, prevY) {
    // Age existing trail points (P2_TRAIL_LIFE, §8.4)
    for (let i = 0; i < this.trail.length; i++) {
      this.trail[i].age += dt;
    }
    // A stroke ages from when it is drawn. Standing still at its first point (reading the guide,
    // or just after a face) must not use up the trail's life before the loop has begun.
    if (this.trail.length === 1) this.trail[0].age = 0;
    while (this.trail.length > 2 && this.trail[0].age > this.trailSeconds) {
      const p0 = this.trail.shift();
      this.trailLen = Math.max(0, this.trailLen - Math.hypot(this.trail[0].x - p0.x, this.trail[0].y - p0.y));
    }
    if (this.trail.length > 2 && this.trail[0].age > this.b.P2_TRAIL_LIFE) this._reportPassiveAugment('long_memory');

    const last = this.trail[this.trail.length - 1];
    const stepDist = last ? Math.hypot(this.x - last.x, this.y - last.y) : 999;
    if (stepDist < 12) return;

    const newPt = { x: this.x, y: this.y, age: 0 };
    if (last) {
      this.trailLen += stepDist;
      // Enforce max trail length 2400px (§8.4)
      while (this.trail.length > 2 && this.trailLen > this.b.P2_TRAIL_MAX) {
        const p0 = this.trail.shift();
        this.trailLen = Math.max(0, this.trailLen - Math.hypot(this.trail[0].x - p0.x, this.trail[0].y - p0.y));
      }

      // 1) Check exact segment self-intersection against older trail segments
      const n = this.trail.length;
      if (n >= 5) {
        for (let i = 0; i < n - 3; i++) {
          const hit = segIntersect(
            last.x, last.y, newPt.x, newPt.y,
            this.trail[i].x, this.trail[i].y, this.trail[i + 1].x, this.trail[i + 1].y,
          );
          if (hit) {
            const loop = [hit, ...this.trail.slice(i + 1)];
            if (this._tryCommitFace(loop, { closedBy: 'cross' })) {
              this.trail = [{ x: this.x, y: this.y, age: 0 }];
              this.trailLen = 0;
              return;
            }
          }
        }

        // 2) Endpoint auto-snap within P2_CLOSE_SNAP (40px, §3.7.2 & §8.4)
        for (let i = 0; i < n - 5; i++) {
          const gap = Math.hypot(newPt.x - this.trail[i].x, newPt.y - this.trail[i].y);
          if (gap <= this.closeSnap) {
            const loop = [...this.trail.slice(i), newPt];
            const result = this._tryCommitFace(loop, { closedBy: 'snap' });
            if (result) {
              if (result === true && gap > this.b.P2_CLOSE_SNAP) this._reportPassiveAugment('precision');
              this.trail = [{ x: this.x, y: this.y, age: 0 }];
              this.trailLen = 0;
              return;
            }
          }
        }
      }
    }

    this.trail.push(newPt);
  }

  /** The trail's tail, when rolling back onto it would close a face that counts (§3.7.6). */
  _closableStart() {
    if (this.done || this.redDotActive) return null;
    const tail = this.trail[0];
    // Same reach as the snap close: it looks at points at least five back from the tip.
    if (this.trail.length < 6 || Math.hypot(this.x - tail.x, this.y - tail.y) <= this.closeSnap) return null;
    const { area, newArea } = this._measureLoop([...this.trail, { x: this.x, y: this.y }]);
    if (!(area >= this.b.P2_CLOSE_MIN)) return null;
    return newArea >= this.b.P2_CLOSE_MIN || this.boss?.heart?.traceOnly ? tail : null;
  }

  _updateLoopCues(dt) {
    this.closableCheckIn -= dt;
    if (this.closableCheckIn <= 0) {
      this.closableCheckIn = 0.1;
      this.closable = this._closableStart();
    }
    if (this.guide && this.guideEndedAt === null) {
      // The guide ends at the point where a loop closes. Once the trail's tail has left it, it would mislead.
      const start = this.guide.points[0];
      const tail = this.trail[0];
      if (this.game.facesTotal > 0 || this.boss ||
          Math.hypot(tail.x - start.x, tail.y - start.y) > this.closeSnap) this.guideEndedAt = this.elapsed;
    }
  }

  get guideShowing() { return !!this.guide && this.guideEndedAt === null; }

  _assistFirstFace() {
    // Use the trail actually drawn. A stationary eye or a straight line has no area;
    // keep the assist available until a later movement provides a real loop.
    const tip = this.trail.at(-1);
    if (this.trail.length < 3 || tip === this.lastAssistTip) return;
    this.lastAssistTip = tip;
    if (this._tryCommitFace(this.trail, { closedBy: 'auto' }) !== true) return;
    this.trail = [{ x: this.x, y: this.y, age: 0 }];
    this.trailLen = 0;
    this.game.hud.showNotice('Your trail joined into a face', this.game.timeMs / 1000, this.game.audio, 'Assist');
    this.game.track('first_face_assist', { closedBy: 'auto', timeMs: Math.round(this.game.timeMs) });
  }

  /**
   * The eraser took these trail points. They stay on the page as a faint rubbed-out mark; rolling
   * back over most of it restores the line ("Nothing was lost"). A piece rubbed out right after the
   * previous one, as a sweep does frame by frame, continues the same mark.
   */
  rubOut(points) {
    if (!points?.length) return;
    this.game.linesErased = (this.game.linesErased || 0) + 1;
    const pts = points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
      .map(p => ({ x: p.x, y: p.y, restored: false }));
    const last = this.residues.at(-1);
    if (last && !last.restored && last.age < 1 && pts.length) {
      const tail = last.pts.at(-1);
      if (Math.hypot(tail.x - pts[0].x, tail.y - pts[0].y) <= 30) {
        last.pts.push(...pts);
        last.length = residueLength(last.pts);
        return;
      }
    }
    const length = residueLength(pts);
    if (pts.length < 2) return;
    this.residues.push({ pts, length, age: 0, restored: false, restoredAt: null, traced: 0 });
    while (this.residues.length > this.b.P2_RESIDUE_MAX) {
      const oldest = this.residues.findIndex(r => r.restored);
      this.residues.splice(oldest >= 0 ? oldest : 0, 1);
    }
  }

  _updateResidues(dt) {
    const b = this.b;
    for (let i = this.residues.length - 1; i >= 0; i--) {
      const r = this.residues[i];
      r.age += dt;
      if (r.restored) continue;
      if (r.age >= b.P2_RESIDUE_LIFE_S) {
        this.residues.splice(i, 1);
        continue;
      }
      if (r.length < b.P2_RESIDUE_MIN_LEN) continue; // a speck: shown, but not worth tracing
      for (const p of r.pts) {
        if (!p.restored && Math.hypot(p.x - this.x, p.y - this.y) <= b.P2_RESIDUE_TRACE_R) {
          p.restored = true;
          r.traced += 1;
        }
      }
      if (r.traced / r.pts.length >= b.P2_RESIDUE_RESTORE_FRAC) this._restoreResidue(r);
    }
  }

  _restoreResidue(r) {
    const b = this.b;
    const g = this.game;
    r.restored = true;
    r.restoredAt = this.elapsed;
    for (const p of r.pts) p.restored = true;
    g.residuesRestored = (g.residuesRestored || 0) + 1;
    g.score += b.P2_RESIDUE_SCORE;
    if (g.scoreBreakdown) g.scoreBreakdown.bonuses = (g.scoreBreakdown.bonuses || 0) + b.P2_RESIDUE_SCORE;
    g.addQuills(b.P2_RESIDUE_QUILLS);
    g.completeness = clamp((g.completeness || 0) + b.P2_RESIDUE_COMPLETE, 0, 100);
    const mid = r.pts[Math.floor(r.pts.length / 2)];
    g.particles.ring(mid.x, mid.y, 46, 'ink', 0.4);
    g.particles.floatText(mid.x, mid.y - 22, 'Restored', 'ink', 0.9);
    g.audio.playPickup?.(3);
    g.eraserExe?.say('restored');
    g.track('residue_restored', { points: r.pts.length, timeMs: Math.round(g.timeMs || 0) });
  }

  get lungeUnlocked() { return this.lungeUnlockedAt !== null; }
  get slashUnlocked() { return this.slashUnlockedAt !== null; }

  /** The lunge arrives with the first face (or after a while); the slash with the second face or the boss. */
  _updateUnlocks() {
    const faces = this.game.facesTotal || 0;
    if (!this.lungeUnlocked && (faces >= 1 || this.boss || this.elapsed >= this.b.P2_LUNGE_UNLOCK_S)) {
      this.lungeUnlockedAt = this.elapsed;
    }
    if (!this.slashUnlocked && (faces >= this.b.P2_SLASH_UNLOCK_FACES || this.boss)) {
      this.slashUnlockedAt = this.elapsed;
    }
  }

  /** The newest move the player has not tried yet, shown over the triangle for a while after it unlocks. */
  _freshTag() {
    const shownFor = at => at !== null && this.elapsed - at < 20;
    if (this.lungeTimer > 0) return null;
    if (this.slashUses === 0 && shownFor(this.slashUnlockedAt) && this.game.quills >= this.b.P2_SLASH_COST) {
      return { keys: KEY.ink, text: 'Slash' };
    }
    if (this.lunges === 0 && shownFor(this.lungeUnlockedAt)) return { keys: KEY.burst, text: 'Lunge' };
    // The half-drawn loop on the paper replaces this sentence; it stays for a plane with no room for the guide.
    if (!this.guideShowing && !this.lungeUnlocked && (this.game.facesTotal || 0) === 0 && this.elapsed < 8) {
      return { keys: KEY.move, text: 'Roll a loop back onto your trail' };
    }
    return null;
  }

  /** Cells of the loop that are not covered by an earlier face, and how many cells the loop covers in all. */
  _freeCells(loopPts) {
    const stride = Math.max(1, Math.ceil(loopPts.length / 64));
    const pts = stride === 1 ? loopPts : loopPts.filter((_, i) => i % stride === 0);
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const c = this.maskCell;
    const x0 = Math.max(0, Math.floor(minX / c));
    const x1 = Math.min(this.maskW - 1, Math.floor(maxX / c));
    const y0 = Math.max(0, Math.floor(minY / c));
    const y1 = Math.min(this.maskH - 1, Math.floor(maxY / c));
    const free = [];
    let inside = 0;
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        if (!pointInPolygon((gx + 0.5) * c, (gy + 0.5) * c, pts)) continue;
        inside++;
        const idx = gy * this.maskW + gx;
        if (!this.closedMask[idx]) free.push(idx);
      }
    }
    return { free, inside };
  }

  /** Closed area minus the part already covered by earlier faces (capped like the closed area). */
  _measureLoop(loopPts, minimum = this.b.P2_CLOSE_MIN) {
    const { area, cx, cy } = polygonAreaAndCentroid(loopPts);
    const closedArea = Math.min(area, this.b.P2_CLOSE_MAX);
    if (!this.b.P2_CLOSE_OVERLAP_EXCLUDE || area < minimum) {
      return { area, cx, cy, closedArea, newArea: closedArea, free: null };
    }
    const { free, inside } = this._freeCells(loopPts);
    // Multiply before dividing: `area * (free / inside)` lands a hair under the minimum for a strip of exactly 4,000px².
    const uncovered = inside > 0 ? (area * free.length) / inside : area;
    // Take the overlap out first, then cap: a huge loop that adds a real strip must not be scaled below the minimum.
    return { area, cx, cy, closedArea, newArea: Math.min(uncovered, this.b.P2_CLOSE_MAX), free };
  }

  /**
   * Returns true when a face was closed, 'rejected' when the loop was big enough but mostly re-covers
   * earlier faces (no ink spent; the caller still clears the trail), false when it is not a loop at all.
   * `closedBy` is how the loop was shut: 'cross' (the trail crossed itself), 'snap' (its end came within
   * P2_CLOSE_SNAP of an earlier point), 'quill' (closed for the player at a cost), 'auto' (first-face assist) or
   * 'direct' (QA polygon).
   */
  _tryCommitFace(loopPts, { closedBy = 'direct' } = {}) {
    if (loopPts.length < 3) return false;
    if (closedBy === 'auto' && (this.game.facesTotal > 0 || this.boss ||
        this.game.timeMs - this.enteredAtMs < this.b.P2_AUTO_CLOSE_S * 1000)) return false;
    // Never commit a face from malformed points: a NaN area would poison score and completeness.
    for (const pt of loopPts) if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y)) return false;
    const minimum = closedBy === 'auto' ? this.b.P2_AUTO_CLOSE_MIN : this.b.P2_CLOSE_MIN;
    const { area, cx, cy, closedArea, newArea, free } = this._measureLoop(loopPts, minimum);
    if (!Number.isFinite(area) || !Number.isFinite(cx) || !Number.isFinite(cy)) return false;
    if (area < minimum) return false;
    if (newArea < minimum) {
      // On a saturated page the boss carries its own blank heart. A successful trace
      // consumes the trail only; the existing area's score, pigment and parts stay unchanged.
      if (closedBy !== 'direct' && closedBy !== 'auto' && this.boss?.heart?.traceOnly && this._strikeHeart(loopPts, false)) return 'rejected';
      this.game.particles.burst(cx, cy, 6, 'pencil', 70, 'scrap', 0.3);
      this.game.particles.floatText(cx, cy - 10, 'Already filled', 'pencil', 0.8);
      return 'rejected';
    }
    if (free) for (const idx of free) this.closedMask[idx] = 1;

    const purifiedMarks = this.legacyMarks.filter(mark => !mark.purified && pointInPolygon(mark.x, mark.y, loopPts));
    const purified = purifiedMarks.length > 0;
    const effArea = closedArea;
    // Two separate things (§3.7.2): `simplePts` is the reduced outline that gets drawn and handed over,
    // `corners` is what the player actually drew. A snap close leaves a gap that is not a drawn edge.
    const simplePts = simplifyPolygon(loopPts, 8);
    const corners = findCorners(loopPts, {
      snapClosed: closedBy === 'snap',
      minAreaFrac: this.b.P2_VERTEX_MIN_AREA_FRAC,
      minTurnDeg: this.b.P2_VERTEX_MIN_TURN_DEG,
      cornerGapPx: this.b.P2_VERTEX_CORNER_GAP,
      closeGapPx: this.b.P2_VERTEX_CLOSE_GAP,
    });

    // Use the generation at closure. A face that unlocks paint is still a pencil outline (§3.7.2, §4.1.3).
    let faceColor = 'none';
    if (this.game.generation >= 3 && this.game.totalDropsRemaining > 0) {
      this.game.ensureValidSelectedColor();
      faceColor = this.game.selectedColor;
      const cost = effArea > this.b.P2_PAINT_LARGE_AREA ? this.b.P2_PAINT_COST_LARGE : this.b.P2_PAINT_COST;
      this.game.dropsByColor[faceColor] = Math.max(0, this.game.dropsByColor[faceColor] - cost);
      this.game.ensureValidSelectedColor();
    }

    // Score formula (§3.7.2 & §6.1): floor(area / 100) * 3 * multiplier
    this.game.addCombo(3);
    const rawPoints = Math.floor(effArea / 100) * 3 * this.game.multiplier;
    const basePoints = Math.round(rawPoints);
    const facePts = Math.round(rawPoints * (purified ? this.b.PURIFY_SCORE_MULT : 1));
    this.game.score += facePts;
    this.game.scoreBreakdown.faces += basePoints;
    this.game.scoreBreakdown.purified += facePts - basePoints;
    // Completeness follows the newly covered area: floor(6 + area/5,000), capped at 16 (§3.7.2, v1.2.2).
    const compGain = Math.min(
      this.compB.COMPLETE_PER_CLOSE_MAX,
      Math.floor((this.compB.COMPLETE_PER_CLOSE_BASE + newArea / this.compB.COMPLETE_AREA_DIV) *
        (purified ? this.b.PURIFY_COMPLETE_MULT : 1)),
    );
    this.game.completeness = clamp(this.game.completeness + compGain, 0, 100);
    this.game.addQuills(this.b.P2_QUILL_FROM_CLOSE);

    this.game.facesTotal += 1;
    // Faces drawn in quick succession form a chain: each one after the first adds a little completeness.
    let chain = 0;
    if (closedBy === 'cross' || closedBy === 'snap') {
      chain = this.elapsed - this.lastChainAt <= this.b.P2_CHAIN_WINDOW_S ? this.chain + 1 : 1;
      this.chain = chain;
      this.lastChainAt = this.elapsed;
      this.game.faceChainMax = Math.max(this.game.faceChainMax || 0, chain);
      const bonus = Math.min(this.b.P2_CHAIN_COMPLETE_MAX, (chain - 1) * this.b.P2_CHAIN_COMPLETE_STEP);
      if (bonus > 0) this.game.completeness = clamp(this.game.completeness + bonus, 0, 100);
      if (chain >= 2) this.game.track('face_chain', { chain, bonus, timeMs: Math.round(this.game.timeMs) });
      if (chain === 3 && !this.boss && this.elapsed - this.chainSaidAt > 12) {
        this.chainSaidAt = this.elapsed;
        this.game.eraserExe?.say('chain');
      }
    }
    this.game.facesByColor[faceColor] = (this.game.facesByColor[faceColor] || 0) + 1;
    if (this.game.firstFaceCloseMs === null) {
      this.game.firstFaceCloseMethod = closedBy;
      this.game.firstFaceCloseMs = this.game.timeMs;
      this.firstFlap = makeFlap(loopPts, faceColor);
      this.game.firstImprint = fitImprint(loopPts, faceColor);
      this.game.firstFaceOutline = measureFaceOutline(simplePts, faceColor);
    }

    if (purified) {
      this.game.purifiedCount += purifiedMarks.length;
      for (const mark of purifiedMarks) {
        mark.purified = true;
        mark.clearedAt = this.elapsed;
        if (mark.kind === 'pin') {
          this.game.ink = Math.min(this.game.balance.common.INK_MAX, this.game.ink + this.b.PURIFY_PIN_INK);
        } else {
          this.game.addDropToInventory(faceColor === 'none' ? 'ink' : faceColor, this.b.PURIFY_SMUDGE_DROPS);
        }
      }
      this.game.particles.floatText(cx, cy - 21, 'Cleansed', 'vermilion', 0.9);
    }

    // Every 3 closed faces -> +1 Ink up to INK_MAX (§3.7.2)
    if (this.game.facesTotal % 3 === 0 && this.game.ink < this.game.balance.common.INK_MAX) {
      this.game.ink += 1;
    }
    // Every 5 closed faces -> +1 Vertex (§8.6)
    if (this.game.facesTotal % 5 === 0) {
      this.game.addVertex(cx, cy);
    }

    // Tier for 3D handoff (§3.9.3 & §7.2)
    const tier = effArea < 15000 ? 'shield' : effArea <= 30000 ? 'glider' : 'block';
    const faceRecord = {
      id: `f${this.game.facesTotal}`,
      areaPx2: Math.round(effArea),
      elementColor: faceColor,
      vertices: corners.vertices,
      closedBy,
      closedAtMs: Math.round(this.game.timeMs),
      pos: { x: Math.round(cx), y: Math.round(cy) },
      tier,
      outline: simplePts.map((p) => [Math.round(p.x), Math.round(p.y)]), // handoff/v2: ending-only
      points: simplePts, // kept for artwork archive rendering
    };
    if (purified) faceRecord.purified = true;
    this.game.recordLegacyFace?.(faceRecord);
    // Keep the 12 largest faces (ties: most recent first) — handoff/v2 ordering.
    this.game.collectedFaces.push(faceRecord);
    this.game.collectedFaces.sort((a, b) => b.areaPx2 - a.areaPx2 || b.closedAtMs - a.closedAtMs);
    if (this.game.collectedFaces.length > this.b.P2_FACE_CAP) {
      this.game.collectedFaces.length = this.b.P2_FACE_CAP;
    }

    // Visual polygon retained on graph paper. Ink spreads into it from where the loop was shut;
    // a ready-made QA polygon has no such point, so it spreads from its middle.
    const ox = closedBy === 'direct' ? cx : this.x;
    const oy = closedBy === 'direct' ? cy : this.y;
    this.closedPolys.push({
      pts: simplePts,
      color: faceColor,
      cx, cy,
      ox, oy,
      reach: spreadReach(simplePts, ox, oy),
      age: 0,
      settled: false,
      gen: this.game.generation,
    });
    if (this.closedPolys.length > 16) this.closedPolys.shift();

    // Consume all enemies inside polygon (plus attached gray dots!)
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const inside = pointInPolygon(e.x, e.y, loopPts) ||
        (e.type === 'gray' && e.stuck) ||
        (faceColor === 'vermilion' && nearFaceEdge(e.x, e.y, loopPts, 80));
      if (inside) {
        if (faceColor === 'vermilion') this.colorEffects.vermilion++;
        this.enemies.splice(i, 1);
        this.game.addEnemyScore(e.x, e.y);
        this.game.particles.burst(e.x, e.y, 10, faceColor, 160, 'scrap', 0.45);
      }
    }

    // Absorb all drops inside polygon (and 120px extra if ochre!)
    const extraPull = faceColor === 'ochre' ? 120 : 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      const inside = pointInPolygon(d.x, d.y, loopPts);
      if (inside || (extraPull > 0 && nearFaceEdge(d.x, d.y, loopPts, extraPull))) {
        if (!inside) this.colorEffects.ochre++;
        this.drops.splice(i, 1);
        this.game.collectInkDrop(d.color, d.x, d.y);
      }
    }

    this._applyFaceAugments(loopPts, faceRecord);

    // Graphic Generation upgrade (at most +1 generation per closed face per §4.2)
    this._checkGenerationUpgrade(cx, cy);

    this.lastFaceAt = this.elapsed;
    const steps = this.b.P2_CHAIN_PITCH_STEPS;
    this.game.audio.playFaceClose(effArea >= 20000, chain > 1 ? steps[Math.min(chain - 1, steps.length - 1)] : 0);
    this.game.audio.playPaperCue?.('faceClose', 0.27);
    const seal = corners.vertices === 3 ? 'triangle' : corners.vertices === 4 ? 'quad' : 'impact';
    this.game.paperEffects?.add(seal, ox, oy, 84);
    if (chain >= 2) this.game.particles.floatText(cx, cy + 20, `Chain ×${chain}`, 'vermilion', 0.8);
    this.game.particles.burst(cx, cy, 22, faceColor, 180, 'scrap', 0.5);
    this.game.particles.ring(cx, cy, Math.min(200, Math.sqrt(effArea) * 0.8), faceColor, 0.45);
    this.game.particles.floatText(cx, cy, `+${facePts}`, faceColor, 0.9);
    this.game.flashTimer = 0.14;
    this.game.flashColor = PALETTE.paper;
    // The page holds its breath for a beat when a loop shuts (§3.7.6). Keys pressed meanwhile are kept.
    if (closedBy !== 'direct') this.game.holdBeat?.(this.b.P2_CLOSE_HITSTOP_MS / 1000);
    if (closedBy !== 'direct' && closedBy !== 'auto') this._strikeHeart(loopPts);
    return true;
  }

  _applyFaceAugments(loop, face) {
    // 'direct' is the ready-made polygon injected by the QA API; actual drawn loops arrive as cross/snap.
    const drawn = face.closedBy === 'cross' || face.closedBy === 'snap';
    const played = drawn || face.closedBy === 'quill' || face.closedBy === 'auto';
    if (!played) return;
    if (drawn) this.game.recordFirstDirectFace?.();

    if (this.game.hasAugment?.('purification') && !this.cleanseAwarded &&
        (face.purified || (drawn && this.legacyMarks?.length === 0))) {
      this.cleanseAwarded = true;
      const color = face.elementColor === 'none' ? 'ink' : face.elementColor;
      if (this.game.stockBonusDrop(color)) {
        this.game.track('augment_effect', { id: 'purification', stage: '2d', face: face.id, color });
      }
    }

    // The normal face and ochre absorption have already removed their drops, so each world object pays once.
    if (this.game.hasAugment?.('magnetism')) {
      const { outside, maxDrops } = AUGMENT.magnetism;
      const attracted = nearestToOutline(this.drops, loop, outside, maxDrops);
      for (const drop of attracted) {
        this.drops.splice(this.drops.indexOf(drop), 1);
        this.game.collectInkDrop(drop.color, drop.x, drop.y);
      }
      if (attracted.length) this.game.track('augment_effect', { id: 'magnetism', stage: '2d', face: face.id, count: attracted.length });
    }

    if (drawn && this.game.hasAugment?.('reverberation') && this.elapsed >= this.reverberateReadyAt) {
      const card = AUGMENT.reverberation;
      const ordinary = this.enemies.filter((e) => e.type === 'gray' || e.type === 'watcher');
      const affected = nearestToOutline(ordinary, loop, card.range, card.maxEnemies);
      for (const enemy of affected) {
        enemy.stunLeft = Math.max(enemy.stunLeft || 0, card.stun);
        this.game.particles.ring(enemy.x, enemy.y, enemy.r + 7, 'cobalt', card.stun);
      }
      if (affected.length) {
        this.reverberateReadyAt = this.elapsed + card.cooldown;
        this.game.track('augment_effect', { id: 'reverberation', stage: '2d', face: face.id, count: affected.length });
      }
    }
  }

  /** The boss stage in play is the eraser. Kept for QA hooks and tests that name it. */
  get eraser() {
    return this.boss?.config.id === 'eraser' ? this.boss.actor : null;
  }

  /** A closed loop strikes the boss when its heart is inside. */
  _strikeHeart(loop, freshFace = true) {
    const heart = this.boss?.heart;
    if (!heart || !pointInPolygon(heart.x, heart.y, loop)) return false;
    return this.boss.strike(this, freshFace);
  }

  /** The last boss stage is down. The score and the finished picture are settled at the blow. */
  _onBossBeaten() {
    this.game.score += this.compB.BOSS_BONUS_SCORE;
    this.game.scoreBreakdown.boss += this.compB.BOSS_BONUS_SCORE;
    this.game.completeness = clamp(this.game.completeness + this.compB.COMPLETE_BOSS, this.b.P2_GEN5_COMPLETE, 100);
    this.game.generation = 5;
  }

  /** Its pieces have gathered at the corner where the page folds. */
  _openRedDot() {
    this.redDotActive = true;
    this.bullets.length = 0;
    const { x, y } = this.b.P2_RED_DOT_POS;
    this.game.particles.ring(x, y, 120, 'vermilion', 0.65);
    this.game.hud.queueToast('reddot', 'Reach the upper-right vermilion dot to enter 3D', this.game.timeMs / 1000, this.game.audio);
  }

  /** `fromBoss` marks a hit dealt by the boss stage in play, which may cost less than a stray shot. */
  _damageEye(fromBoss = false) {
    const rules = fromBoss ? this.boss?.hitRules() : null;
    const ink = this.game.ink;
    const hurt = this.game.damageEye(this.x, this.y, () => {
      this.game.completeness = Math.max(0, this.game.completeness + (this.damageCompleteness ?? this.compB.COMPLETE_HIT));
    }, rules ?? undefined);
    if (hurt) this.chain = 0;
    if (hurt && rules?.spareLastInk && this.game.ink === ink) this.boss.onSpared(this);
    return hurt;
  }

  _checkGenerationUpgrade(cx, cy) {
    const f = this.game.facesTotal;
    if (this.game.generation === 1 && f >= this.b.P2_GEN2) {
      this.game.generation = 2;
      this.game.triggerEvolution('E5', null, cx, cy);
    } else if (this.game.generation === 2 && f >= this.b.P2_GEN3) {
      this.game.generation = 3;
      this.game.triggerEvolution('G5', null, cx, cy);
      this.game.hud.queueToast('colorpencil', 'Colored pencil — Closed faces become paper parts', this.game.timeMs / 1000, this.game.audio);
    } else if (this.game.generation === 3 && f >= this.b.P2_GEN4) {
      this.game.generation = 4;
      this.game.triggerEvolution('A5', null, cx, cy);
      this.game.hud.queueToast('layer', 'Layers — Paper cutouts now cast shadows', this.game.timeMs / 1000, this.game.audio);
    } else if (this.game.generation === 4 && this.game.completeness >= this.b.P2_GEN5_COMPLETE) {
      this.game.generation = 5;
      this.game.triggerEvolution('A5', null, cx, cy);
    }
  }

  _doSlash(dirX = this.facingX, dirY = this.facingY) {
    if (!this.game.spendQuills(this.b.P2_SLASH_COST)) return;
    this.slashCd = this.b.P2_SLASH_CD;
    this.slashUses++;
    this.game.traits.add('slash');
    const x2 = this.x + dirX * this.b.P2_SLASH_RANGE;
    const y2 = this.y + dirY * this.b.P2_SLASH_RANGE;
    this.slashes.push({ x1: this.x, y1: this.y, x2, y2, life: 0.22, color: this.game.selectedColor });
    this.game.audio.playCut();

    // Damage enemies in 300x40 beam
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];
      const hit = distToWall(e.x, e.y, { x1: this.x, y1: this.y, x2, y2 });
      if (hit.dist <= this.b.P2_SLASH_WIDTH * 0.5 + e.r) {
        this.enemies.splice(i, 1);
        this.game.addEnemyScore(e.x, e.y);
        this.game.particles.burst(e.x, e.y, 10, this.game.selectedColor, 150, 'scrap', 0.35);
      }
    }
  }

  _inkEdge(from, to) {
    for (const poly of this.closedPolys) {
      if (poly.color !== 'ink') continue;
      const contact = firstEdgeCrossing(from, to, poly.pts, true);
      if (contact) return contact;
    }
    return null;
  }

  _updateDrops() {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      if (Math.hypot(d.x - this.x, d.y - this.y) <= this.b.P2_TRI_R + 6) {
        this.drops.splice(i, 1);
        this.game.collectInkDrop(d.color, d.x, d.y);
      }
    }
  }

  _updateEnemies(dt) {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const e = this.enemies[i];

      // Lunge pierce hit
      if (this.lungeTimer > 0 && this.lungePierceLeft > 0 &&
          Math.hypot(e.x - this.x, e.y - this.y) <= this.b.P2_TRI_R + e.r) {
        this.lungePierceLeft--;
        this.enemies.splice(i, 1);
        this.game.addEnemyScore(e.x, e.y);
        this.game.particles.burst(e.x, e.y, 10, 'ink', 150, 'scrap', 0.35);
        if (this.quillCutCd <= 0) {
          this.game.addQuills(this.b.P2_QUILL_FROM_CUT);
          this.quillCutCd = this.b.P2_QUILL_CUT_CD;
        }
        continue;
      }

      if (e.stunLeft > 0) {
        e.stunLeft = Math.max(0, e.stunLeft - dt);
        continue;
      }
      if (e.type === 'watcher') {
        if (e.cooldown > 0) e.cooldown = Math.max(0, e.cooldown - dt);
        const dx = this.x - e.x;
        const dy = this.y - e.y;
        const dist = Math.hypot(dx, dy);
        const angleToPlayer = Math.atan2(dy, dx);
        let diff = angleToPlayer - e.coneAngle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        const inCone = dist < e.coneLen && Math.abs(diff) < e.coneSpread;
        if (inCone && e.cooldown <= 0) {
          e.telegraph += dt;
          if (e.telegraph >= 0.8) {
            e.telegraph = 0;
            e.cooldown = 2.0;
            for (const spread of [-0.22, 0, 0.22]) {
              const a = angleToPlayer + spread;
              this.bullets.push({
                x: e.x,
                y: e.y,
                vx: Math.cos(a) * 280,
                vy: Math.sin(a) * 280,
                r: 5,
                life: 3.5,
              });
            }
          }
        } else {
          e.telegraph = Math.max(0, e.telegraph - dt * 2);
          e.coneAngle += e.coneSpeed * dt;
        }
      } else if (e.type === 'gray') {
        if (e.stuck) {
          e.x = this.x + e.offX;
          e.y = this.y + e.offY;
        } else if (e.reboundLeft > 0) {
          e.reboundLeft -= dt;
          e.x = clamp(e.x + e.reboundX * dt, 20, this.W - 20);
          e.y = clamp(e.y + e.reboundY * dt, 20, this.H - 20);
        } else {
          const dx = this.x - e.x;
          const dy = this.y - e.y;
          const d = Math.hypot(dx, dy) || 1;
          const vx = dx / d * 68, vy = dy / d * 68;
          const next = { x: e.x + vx * dt, y: e.y + vy * dt };
          const hit = this._inkEdge(e, next);
          if (hit) {
            const dot = vx * hit.nx + vy * hit.ny;
            e.reboundX = (vx - 2 * dot * hit.nx) * 2;
            e.reboundY = (vy - 2 * dot * hit.ny) * 2;
            e.reboundLeft = 0.28;
            this.colorEffects.ink++;
            this.game.particles.ring(hit.x, hit.y, 28, 'ink', 0.25);
            continue;
          }
          e.x = next.x; e.y = next.y;
          if (d < this.b.P2_TRI_R + e.r * 0.5) {
            e.stuck = true;
            const a = this.game.rand() * Math.PI * 2;
            e.offX = Math.cos(a) * (this.b.P2_TRI_R * 0.7);
            e.offY = Math.sin(a) * (this.b.P2_TRI_R * 0.7);
          }
        }
      }
    }
  }

  _updateBullets(dt) {
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      const from = { x: b.x, y: b.y };
      if (b.crumb && !b.deflected && b.life < b.homingBelow) {
        const current = Math.atan2(b.vy, b.vx);
        const target = Math.atan2(this.y - b.y, this.x - b.x);
        const delta = Math.atan2(Math.sin(target - current), Math.cos(target - current));
        const heading = current + clamp(delta, -dt * 1.35, dt * 1.35);
        b.vx = Math.cos(heading) * b.speed;
        b.vy = Math.sin(heading) * b.speed;
      }
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      if (b.life <= 0 || b.x < 20 || b.x > this.W - 20 || b.y < 20 || b.y > this.H - 20) {
        this.bullets.splice(i, 1);
        continue;
      }

      if (!b.deflected && this.game.selectedColor === 'cobalt' && this.game.dropsByColor.cobalt > 0) {
        const hit = firstEdgeCrossing(from, b, this.trail, false);
        if (hit) {
          const dot = b.vx * hit.nx + b.vy * hit.ny;
          b.vx -= 2 * dot * hit.nx;
          b.vy -= 2 * dot * hit.ny;
          b.x = hit.x; b.y = hit.y;
          b.deflected = true;
          this.colorEffects.cobalt++;
          this.game.particles.ring(hit.x, hit.y, 24, 'cobalt', 0.22);
        }
      }
      if (b.deflected) continue; // a returned shot travels out safely, even through the eye

      // Ward absorbs bullets & refunds +1 drop (§3.7.4)
      if (this.ward && Math.hypot(b.x - this.ward.x, b.y - this.ward.y) <= this.ward.r) {
        this.bullets.splice(i, 1);
        this.ward.absorbLeft--;
        this.game.addDropToInventory(this.ward.color, 1);
        this.game.particles.burst(b.x, b.y, 4, this.ward.color, 80, 'dot', 0.25);
        continue;
      }

      // Only the center 6px eye hurtbox takes damage (§0.1, §8.4)!
      if (Math.hypot(b.x - this.x, b.y - this.y) <= this.b.P2_EYE_R + b.r) {
        this.bullets.splice(i, 1);
        this._damageEye(!!b.crumb);
        if (this.game.mode !== '2d') return;
      }
    }
  }

  getHudInfo() {
    // The hint names the goal; the keys live in the legend and on the tag over the triangle.
    let hint = 'Roll in a loop to fill the paper';
    if (this.redDotActive) {
      hint = 'Reach the upper-right vermilion dot to enter 3D';
    } else if (this.boss) {
      hint = this.boss.hint();
    } else if (this.elapsed - this.lastFaceAt > 14) {
      hint = 'Roll across your trail to close a loop';
    }
    return {
      gaugeText: `${Math.floor(this.game.completeness)}%`,
      dimLabel: `2D · Triangle (G${this.game.generation})`,
      hint,
      keys: this._legend(),
    };
  }

  _legend() {
    const keys = [legendKey(KEY.move, 'Roll')];
    if (this.lungeUnlocked) keys.push(legendKey(KEY.burst, 'Lunge', { fresh: this.lunges === 0 }));
    if (this.slashUnlocked) {
      const cost = this.b.P2_SLASH_COST;
      keys.push(legendKey(KEY.ink, `Slash ╱${cost}`, { fresh: this.slashUses === 0, off: this.game.quills < cost }));
    }
    if (ELEMENT_LIST.filter(c => (this.game.dropsByColor?.[c] || 0) > 0).length > 1) {
      keys.push(legendKey(KEY.color, 'Color'));
    }
    return keys;
  }

  getDebug() {
    return {
      x: Math.round(this.x),
      y: Math.round(this.y),
      angle: Number(this.angle.toFixed(2)),
      trailPts: this.trail.length,
      closedFaces: this.game.facesTotal,
      closable: this.closable && this.closable === this.trail[0]
        ? { x: Math.round(this.closable.x), y: Math.round(this.closable.y) } : null,
      guide: this.guide ? {
        showing: this.guideShowing,
        drawn: Number(guideAt(this.elapsed, { still: !!this.game.reducedMotion?.matches }).drawn.toFixed(2)),
        start: { x: Math.round(this.guide.points[0].x), y: Math.round(this.guide.points[0].y) },
        centre: { x: Math.round(this.guide.cx), y: Math.round(this.guide.cy) },
        radius: this.guide.radius,
      } : null,
      completeness: Math.round(this.game.completeness),
      generation: this.game.generation,
      redDotActive: this.redDotActive,
      boss: this.boss?.state() ?? null,
      eraser: this.eraser?.state() ?? null,
      purifiedCount: this.game.purifiedCount,
      colorEffects: { ...this.colorEffects },
      enemies: this.enemies.length,
      lungeCd: Number(this.lungeCd.toFixed(2)),
      lungeUnlocked: this.lungeUnlocked,
      slashUnlocked: this.slashUnlocked,
      lunges: this.lunges,
      slashes: this.slashUses,
      wards: this.wardUses,
      chain: this.chain,
      residues: this.residues.map(r => ({ points: r.pts.length, length: Math.round(r.length),
        traced: r.traced, restored: r.restored })),
    };
  }

  getEntities() {
    return {
      player: { x: this.x, y: this.y },
      redDot: this.redDotActive ? this.b.P2_RED_DOT_POS : null,
      boss: this.boss?.state() ?? null,
      eraser: this.eraser?.state() ?? null,
      marks: this.legacyMarks.filter(mark => !mark.purified).map(({ x, y, kind }) => ({ x, y, kind })),
      drops: this.drops.map((d) => ({ x: d.x, y: d.y })),
      enemies: this.enemies.map((e) => ({ x: e.x, y: e.y, type: e.type })),
    };
  }

  render(ctx) {
    // 2D 40px Graph Paper Grid (§2.4.3)
    if (this.game.bgHiddenTimer <= 0) {
      ctx.save();
      ctx.strokeStyle = PALETTE.pencil;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 1;
      for (let x = 40; x < this.W; x += 40) {
        ctx.beginPath();
        ctx.moveTo(x, 22);
        ctx.lineTo(x, this.H - 24);
        ctx.stroke();
      }
      for (let y = 40; y < this.H; y += 40) {
        ctx.beginPath();
        ctx.moveTo(22, y);
        ctx.lineTo(this.W, y);
        ctx.stroke();
      }
      ctx.restore();
    }

    // The previous dimensions' pinholes and smudges are visible through the graph paper.
    ctx.save();
    for (const mark of this.legacyMarks) {
      const fade = mark.purified ? 1 - (this.elapsed - mark.clearedAt) / 0.4 : 1;
      if (fade <= 0) continue;
      ctx.globalAlpha = mark.purified ? fade : this.b.PURIFY_LAYER_ALPHA;
      ctx.strokeStyle = mark.purified ? PALETTE.vermilion : PALETTE.ink;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.lineWidth = 2;
      ctx.beginPath();
      if (mark.kind === 'pin') {
        ctx.arc(mark.x, mark.y, 14, 0, Math.PI * 2);
        ctx.moveTo(mark.x - 5, mark.y - 5); ctx.lineTo(mark.x + 5, mark.y + 5);
        ctx.moveTo(mark.x - 5, mark.y + 5); ctx.lineTo(mark.x + 5, mark.y - 5);
        ctx.stroke();
      } else {
        ctx.ellipse(mark.x, mark.y, 16, 9, -0.45, 0, Math.PI * 2); ctx.fill();
      }
    }
    ctx.restore();

    // Closed colored paper faces on the graph paper (§2.4.3 & §4)
    // Settled faces: one flattened layer at P2_CLOSE_SETTLE_ALPHA, so overlapping faces cannot pile up into
    // a black blob (later faces overwrite earlier ones inside the layer instead of multiplying).
    const gen = this.game.generation;
    const tracePoly = (c, pts, ox = 0, oy = 0) => {
      c.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) c.moveTo(p.x + ox, p.y + oy);
        else c.lineTo(p.x + ox, p.y + oy);
      });
      c.closePath();
    };
    const fillOf = (poly) => (gen >= 3 ? getElementHex(poly.color) : PALETTE.paperShade);
    if (this.settledDirty || this.settledGen !== gen) {
      const lc = this.settledLayer.getContext('2d');
      lc.clearRect(0, 0, this.W, this.H);
      for (const poly of this.closedPolys) {
        if (!poly.settled || poly.color === 'none') continue; // `none` is pencil outline only (§3.7.2)
        if (gen >= 4) {
          // Gen 4 papercut drop shadow (solid, no blur)
          lc.fillStyle = 'rgba(20, 20, 20, 0.7)';
          tracePoly(lc, poly.pts, 4, 4);
          lc.fill();
        }
        lc.fillStyle = fillOf(poly);
        tracePoly(lc, poly.pts);
        lc.fill();
      }
      this.settledDirty = false;
      this.settledGen = gen;
    }
    ctx.save();
    ctx.globalAlpha = this.b.P2_CLOSE_SETTLE_ALPHA;
    ctx.drawImage(this.settledLayer, 0, 0);
    ctx.restore();

    const still = !!this.game.reducedMotion?.matches;
    for (const poly of this.closedPolys) {
      const uncolored = poly.color === 'none';
      const hex = uncolored ? PALETTE.pencil : getElementHex(poly.color);
      // Ink spreads from the closing point for a moment; with reduced motion the face is simply there.
      const spread = !poly.settled && !still && poly.reach > 0 ? inkSpread(poly.age) : null;
      const wet = spread && spread.k < 1 ? spread : null;
      // Fill the face, or only as much of it as the ink has reached.
      const fillFace = (dx = 0, dy = 0) => {
        tracePoly(ctx, poly.pts, dx, dy);
        if (!wet) { ctx.fill(); return; }
        ctx.save();
        ctx.clip();
        ctx.beginPath();
        ctx.arc(poly.ox + dx, poly.oy + dy, poly.reach * wet.reach, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      };
      ctx.save();
      if (!poly.settled && !uncolored) {
        // Fresh face: full colour at the moment of closing, sinking to the settled alpha.
        const k = clamp(poly.age / this.b.P2_CLOSE_SETTLE_S, 0, 1);
        const alpha = 1 + (this.b.P2_CLOSE_SETTLE_ALPHA - 1) * k;
        if (gen >= 4) {
          ctx.fillStyle = 'rgba(20, 20, 20, 0.7)';
          ctx.globalAlpha = alpha;
          fillFace(4, 4);
        }
        ctx.fillStyle = fillOf(poly);
        ctx.globalAlpha = gen < 3 ? Math.min(alpha, 0.6) : alpha;
        fillFace();
      } else if (wet) {
        // A pencil face keeps no fill: a grey wash runs across it and dries away, leaving the outline.
        ctx.fillStyle = PALETTE.pencil;
        ctx.globalAlpha = 0.3 * wet.wet;
        fillFace();
        ctx.save();
        tracePoly(ctx, poly.pts);
        ctx.clip();
        ctx.strokeStyle = PALETTE.pencil;
        ctx.globalAlpha = 0.42 * wet.wet;
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.arc(poly.ox, poly.oy, poly.reach * wet.reach, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }
      // Outline stays as a thin trace; uncoloured faces are pencil outline only.
      tracePoly(ctx, poly.pts);
      ctx.globalAlpha = poly.settled ? 0.5 : 0.72;
      ctx.strokeStyle = gen >= 2 ? hex : PALETTE.pencil;
      ctx.lineWidth = uncolored || poly.settled ? 1.6 : gen >= 2 ? 2.4 : 1.5;
      ctx.stroke();
      ctx.restore();
      // Colour stamp (○△□☆) marks what the face was painted with; `none` has no stamp.
      if (!uncolored) drawDropShape(ctx, poly.cx, poly.cy, 5, poly.color, 0.9);
    }

    if (this.game.firstFaceOutline && !this.game.reducedMotion?.matches) {
      const age = (this.game.timeMs - this.game.firstFaceCloseMs) / 1000;
      drawFlap(ctx, this.firstFlap, age / LIFT_SECONDS);
      drawClosingStroke(ctx, this.game.firstFaceOutline, age);
    }

    // Fixed sketch walls (§8.6, v1.3.1): thin grey dashes, so they never read as the player's own ink trail
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.lineWidth = this.b.P2_WALL_WIDTH;
    ctx.globalAlpha = this.b.P2_WALL_ALPHA;
    ctx.setLineDash(this.b.P2_WALL_DASH);
    for (const w of this.b.P2_WALLS) {
      ctx.beginPath();
      ctx.moveTo(w.x1, w.y1);
      ctx.lineTo(w.x2, w.y2);
      ctx.stroke();
    }
    ctx.restore();

    // Ward circle
    if (this.ward) {
      ctx.save();
      ctx.strokeStyle = getElementHex(this.ward.color);
      ctx.fillStyle = getElementHex(this.ward.color);
      ctx.globalAlpha = 0.1;
      ctx.beginPath();
      ctx.arc(this.ward.x, this.ward.y, this.ward.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 0.65;
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.restore();
    }

    this._renderGuide(ctx, still);

    // Rubbed-out marks: faint and dashed until rolled over, then a settled pencil line.
    for (const r of this.residues) {
      const fade = r.restored ? 1 : clamp((this.b.P2_RESIDUE_LIFE_S - r.age) / 2, 0, 1);
      if (fade <= 0 || r.pts.length < 2) continue;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      if (r.restored) {
        const pop = clamp((this.elapsed - r.restoredAt) / 0.35, 0, 1);
        ctx.strokeStyle = PALETTE.ink;
        ctx.globalAlpha = 0.45 + 0.35 * (1 - pop);
        ctx.lineWidth = 2.4 + 2 * (1 - pop);
        tracePath(ctx, r.pts);
        ctx.stroke();
      } else {
        ctx.strokeStyle = PALETTE.pencil;
        ctx.globalAlpha = 0.34 * fade;
        ctx.lineWidth = 2;
        ctx.setLineDash([3, 6]);
        tracePath(ctx, r.pts);
        ctx.stroke();
        ctx.setLineDash([]);
        // The part already rolled over is back in pencil.
        ctx.globalAlpha = 0.6 * fade;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        for (let i = 1; i < r.pts.length; i++) {
          const a = r.pts[i - 1], p = r.pts[i];
          if (!a.restored || !p.restored) continue;
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(p.x, p.y);
        }
        ctx.stroke();
      }
      ctx.restore();
    }

    // Multi-stroke pencil trail (§2.4.3)
    if (this.trail.length > 1) {
      const trailHex = this.game.totalDropsRemaining > 0 && (this.game.generation >= 3 || this.game.selectedColor === 'cobalt')
        ? getElementHex(this.game.selectedColor)
        : PALETTE.pencil;
      ctx.save();
      ctx.strokeStyle = trailHex;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let pass = 0; pass < 3; pass++) {
        ctx.globalAlpha = pass === 0 ? 0.55 : 0.24;
        ctx.lineWidth = pass === 0 ? 2.2 : 1.2;
        ctx.beginPath();
        const ox = (pass - 1) * 1.4;
        const oy = (pass === 2 ? 1.2 : -0.8);
        for (let i = 0; i < this.trail.length; i++) {
          const p = this.trail[i];
          if (i === 0) ctx.moveTo(p.x + ox, p.y + oy);
          else ctx.lineTo(p.x + ox, p.y + oy);
        }
        ctx.stroke();
      }
      ctx.restore();
    }
    this._renderClosable(ctx, still);

    // Slashes
    for (const s of this.slashes) {
      ctx.save();
      ctx.strokeStyle = getElementHex(s.color);
      ctx.globalAlpha = s.life / 0.22;
      ctx.lineWidth = this.b.P2_SLASH_WIDTH * (s.life / 0.22);
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(s.x1, s.y1);
      ctx.lineTo(s.x2, s.y2);
      ctx.stroke();
      ctx.restore();
    }

    // Field ink drops
    for (const d of this.drops) {
      drawDropShape(ctx, d.x, d.y, 4.5, d.color, 0.95);
    }

    // 2D Enemies
    for (const e of this.enemies) {
      if (e.type === 'watcher') {
        ctx.save();
        // Vision cone
        ctx.fillStyle = e.telegraph > 0.05 ? 'rgba(228,69,31,0.22)' : 'rgba(140,134,120,0.14)';
        ctx.strokeStyle = e.telegraph > 0.05 ? PALETTE.vermilion : PALETTE.pencil;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(e.x, e.y);
        ctx.arc(e.x, e.y, e.coneLen, e.coneAngle - e.coneSpread, e.coneAngle + e.coneSpread);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        // Hexagonal sketch body
        ctx.strokeStyle = PALETTE.ink;
        ctx.fillStyle = PALETTE.paper;
        ctx.lineWidth = 2;
        ctx.beginPath();
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2 + e.coneAngle;
          const px = e.x + Math.cos(a) * e.r;
          const py = e.y + Math.sin(a) * e.r;
          if (k === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = e.telegraph > 0.05 ? PALETTE.vermilion : PALETTE.ink;
        ctx.beginPath();
        ctx.arc(e.x, e.y, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      } else if (e.type === 'gray') {
        ctx.save();
        ctx.fillStyle = 'rgba(140, 134, 120, 0.55)';
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(e.x, e.y, e.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }
    }

    // Enemy bullets
    for (const b of this.bullets) {
      ctx.save();
      ctx.fillStyle = b.deflected ? PALETTE.cobalt : b.crumb ? PALETTE.pencil : PALETTE.ink;
      ctx.strokeStyle = b.crumb ? PALETTE.ink : PALETTE.vermilion;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    this.boss?.render(ctx, this);

    // Vermilion Dot (2D -> 3D Gate, §3.8)
    if (this.redDotActive) {
      const rd = this.b.P2_RED_DOT_POS;
      const pulse = 1 + 0.18 * Math.sin(this.elapsed * 5);
      ctx.save();
      for (let r = 0; r < 2; r++) {
        const ph = (this.elapsed * 0.9 + r * 0.5) % 1;
        ctx.strokeStyle = PALETTE.vermilion;
        ctx.globalAlpha = (1 - ph) * 0.65;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(rd.x, rd.y, 14 + ph * 46, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = PALETTE.vermilion;
      ctx.beginPath();
      ctx.arc(rd.x, rd.y, 12 * pulse, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Lunge afterimages
    for (const af of this.afterimages) {
      this._drawTriangle(ctx, af.x, af.y, af.angle, this.b.P2_TRI_R, (af.life / af.maxLife) * 0.3, true);
    }

    // Player Triangle (visual evolution Gen 1..4!)
    const blinkHide = this.game.invulnTimer > 0 && Math.floor(this.game.invulnTimer * 12) % 2 === 0;
    if (!blinkHide) {
      this._drawTriangle(ctx, this.x, this.y, this.angle, this.b.P2_TRI_R, 1, false);
    }

    this.boss?.renderOverlay(ctx, this);

    const tag = !this.done && this._freshTag();
    if (tag) {
      const above = this.y > 110;
      drawKeyTag(ctx, this.x, this.y + (above ? -52 : 56), tag.keys, tag.text, 0.95, this.elapsed, this.W, this.H);
    }
  }

  /** Half a dotted loop that draws itself from the entry point and stops: the player closes the rest. */
  _renderGuide(ctx, still) {
    if (!this.guide) return;
    const endedFor = this.guideEndedAt === null ? -1 : this.elapsed - this.guideEndedAt;
    const { drawn, alpha } = guideAt(this.elapsed, { still, endedFor });
    if (alpha <= 0) return;
    const { dots, tip } = guideDots(this.guide, drawn);
    const start = this.guide.points[0];
    ctx.save();
    // Round ink dots: the grey dashes on this paper are walls.
    ctx.fillStyle = PALETTE.ink;
    ctx.strokeStyle = PALETTE.ink;
    ctx.globalAlpha = 0.58 * alpha;
    for (const dot of dots) {
      ctx.beginPath();
      ctx.arc(dot.x, dot.y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(start.x, start.y, 7, 0, Math.PI * 2);
    ctx.stroke();
    if (dots.length > 1) {
      ctx.globalAlpha = 0.62 * alpha;
      ctx.lineWidth = 2;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.translate(tip.x, tip.y);
      ctx.rotate(tip.angle);
      ctx.beginPath();
      ctx.moveTo(-7, -6);
      ctx.lineTo(3, 0);
      ctx.lineTo(-7, 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  /** The start point beats like a pulse while rolling back onto it would close a face. */
  _renderClosable(ctx, still) {
    const tail = this.trail[0];
    if (!this.closable || this.closable !== tail) return;
    const beat = still ? 0.5 : heartbeat(this.elapsed);
    // Plain for the first faces, then quieter: by then it is a reminder, not a lesson.
    const strength = (this.game.facesTotal || 0) < 2 ? 1 : 0.6;
    const hex = this.game.totalDropsRemaining > 0 && (this.game.generation >= 3 || this.game.selectedColor === 'cobalt')
      ? getElementHex(this.game.selectedColor)
      : PALETTE.ink;
    ctx.save();
    ctx.strokeStyle = hex;
    ctx.fillStyle = hex;
    ctx.globalAlpha = (0.22 + 0.5 * beat) * strength;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tail.x, tail.y, 8 + 9 * beat, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.75 * strength;
    ctx.beginPath();
    ctx.arc(tail.x, tail.y, 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawTriangle(ctx, x, y, angle, r, alpha, ghost) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);

    // Subtle squash on 3-beat vertex landing (§4.1.4)
    if (!ghost && this.squashTimer > 0) {
      ctx.scale(1.12, 0.9);
    }

    const verts = [];
    for (let i = 0; i < 3; i++) {
      const a = angle + (i * Math.PI * 2) / 3;
      verts.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }

    // Gen 4 papercut shadow
    if (!ghost && this.game.generation >= 4) {
      ctx.fillStyle = 'rgba(20, 20, 20, 0.22)';
      ctx.beginPath();
      ctx.moveTo(verts[0].x + 4, verts[0].y + 4);
      ctx.lineTo(verts[1].x + 4, verts[1].y + 4);
      ctx.lineTo(verts[2].x + 4, verts[2].y + 4);
      ctx.closePath();
      ctx.fill();
    }

    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    ctx.lineTo(verts[1].x, verts[1].y);
    ctx.lineTo(verts[2].x, verts[2].y);
    ctx.closePath();

    // Gen 1: white paper wireframe; Gen 2: crisp white + thick ink; Gen 3+: colored tint
    if (!ghost) {
      if (this.game.generation >= 3) {
        ctx.fillStyle = PALETTE.paper;
        ctx.fill();
        ctx.save();
        ctx.fillStyle = getElementHex(this.game.selectedColor);
        ctx.globalAlpha = 0.2;
        ctx.fill();
        ctx.restore();
      } else {
        ctx.fillStyle = '#FFFFFF';
        ctx.fill();
      }
    }

    ctx.strokeStyle = this.game.generation >= 2 ? PALETTE.ink : PALETTE.pencil;
    ctx.lineWidth = this.game.generation >= 2 ? 3.5 : 2;
    ctx.lineJoin = 'round';
    ctx.stroke();

    if (!ghost && this.legacyStyle === 'ward') {
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, r + 10, 0, 2 * Math.PI);
      ctx.stroke();
    } else if (!ghost && this.legacyStyle === 'spike') {
      ctx.beginPath();
      for (const vertex of verts) {
        const nx = vertex.x / r, ny = vertex.y / r;
        ctx.moveTo(vertex.x - ny * 3, vertex.y + nx * 3);
        ctx.lineTo(vertex.x + nx * 8, vertex.y + ny * 8);
        ctx.lineTo(vertex.x + ny * 3, vertex.y - nx * 3);
      }
      ctx.stroke();
    }

    // Center black eye hurtbox + vermilion ember + Gen 3 expression (§2.3, §4.1.3)
    if (!ghost) {
      ctx.fillStyle = PALETTE.ink;
      ctx.beginPath();
      if (this.game.generation >= 3 && this.game.eyeExpression === 'dash') {
        // Closed eye line on lunge
        ctx.strokeStyle = PALETTE.ink;
        ctx.lineWidth = 2.5;
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.stroke();
      } else {
        ctx.arc(0, 0, this.b.P2_EYE_R + 1.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = PALETTE.vermilion;
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    ctx.restore();
  }
}
