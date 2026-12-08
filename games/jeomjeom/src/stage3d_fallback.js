import { PALETTE, getElementHex, clamp } from './rng.js';
import { validLegacy } from './legacy.js';
import { KEY, legendKey } from './keys.js';

/**
 * 3D Placeholder Scene (§9.5: Rotating Cube + Vermilion Dot).
 * Single-bundle Canvas2D perspective renderer so 3D closes end-to-end with
 * zero external CDN/WebGL issues and steady 60fps.
 * Honors the §7.2-§7.3 handoff contract:
 *  - Accepts jeomjeom.handoff/v1 snapshot
 *  - Keyboard-only completable (WASD/Arrows + optional click/F dart throw)
 *  - Completable even with 0 inherited parts (plus 3 floor diamonds for +2 parts)
 */
export class Stage3DPlaceholder {
  constructor(game) {
    this.game = game;
    this.W = game.balance.common.WORLD_W;
    this.H = game.balance.common.WORLD_H;

    // 3D floor coordinates: x in [-4.5, 4.5], z in [-3.5, 3.5]
    this.px = -2.4;
    this.pz = 1.4;
    this.rotX = 0.4;
    this.rotY = 0.6;
    this.moveSpeed = 3.2; // units/s

    // Vermilion Dot target in 3D space (with visible paper-thickness elevation y = 0.55)
    this.goalX = 2.6;
    this.goalZ = -1.6;
    this.goalY = 0.55;

    this.handoff = null;
    this.parts = [];
    this.darts = [];
    this.diamonds = [];
    this.pyramids = [];
    this.bodyColor = 'ink';
    this.elapsed = 0;
    this.throwCd = 0;
    this.done = false;
  }

  enter(handoffState, remainingParts) {
    this.handoff = handoffState;
    this.bodyColor = handoffState?.body?.elementColor || 'ink';
    this.parts = (handoffState?.collectedFaces || []).map((f) => ({ ...f }));
    if (Array.isArray(remainingParts)) {
      this.parts = remainingParts.map(part => ({ ...part, elementColor: part.elementColor || part.color }));
    } else if (!validLegacy(handoffState?.legacy)) {
      this.parts.push(...['legacy-1', 'legacy-2'].map(id => ({ id, tier: 'glider', elementColor: 'none' })));
    }
    this.darts = [];
    this.px = -2.4;
    this.pz = 1.4;
    this.rotX = 0.35;
    this.rotY = 0.5;
    this.elapsed = 0;
    this.throwCd = 0;
    this.done = false;

    // 3 fixed floor diamonds (+2 parts each, §3.9.3 & §7.4)
    this.diamonds = [
      { x: -0.6, z: 1.5, taken: false },
      { x: 0.4, z: -0.4, taken: false },
      { x: 1.8, z: 1.0, taken: false },
    ];

    // Background origami pop-up pyramids colored from inherited collectedFaces
    const src = this.parts.length > 0 ? this.parts : [{ elementColor: 'vermilion' }, { elementColor: 'cobalt' }, { elementColor: 'ochre' }];
    this.pyramids = [
      { x: -3.2, z: -2.4, h: 1.15, w: 0.75, color: src[0 % src.length].elementColor },
      { x: -0.4, z: -2.7, h: 1.4, w: 0.85, color: src[1 % src.length].elementColor },
      { x: 3.4, z: -2.5, h: 1.0, w: 0.7, color: src[2 % src.length].elementColor },
      { x: 3.5, z: 1.8, h: 0.85, w: 0.65, color: src[0 % src.length].elementColor },
    ];

    this.game.hud.setFrame('blender', 'VIEWPORT_3D.BLEND');
    this.game.hud.queueToast(
      'parts3d',
      'Solid — Roll the cube with WASD to reach the vermilion dot',
      this.game.timeMs / 1000,
      this.game.audio,
    );
  }

  project(x, y, z) {
    // Camera perched above & slightly behind, looking down at ~28° pitch
    const camY = 5.4;
    const camZ = 7.2;
    const dx = x;
    const dy = y - camY;
    const dz = z - camZ;

    // Pitch rotation around X
    const pitch = 0.56;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const ry = dy * cp - dz * sp;
    const rz = dy * sp + dz * cp;

    const fov = 760;
    const depth = Math.max(0.8, -rz);
    const scale = fov / depth;
    return {
      sx: this.W / 2 + dx * scale,
      sy: this.H * 0.54 - ry * scale,
      scale,
      depth,
    };
  }

  update(dt, input) {
    if (this.done) return;
    this.elapsed += dt;
    if (this.throwCd > 0) this.throwCd = Math.max(0, this.throwCd - dt);

    // Cube constantly rotates gently (§9.5 "회전하는 정육면체") + rolls with WASD/Arrows
    this.rotY += dt * 1.15;
    this.rotX += dt * 0.65;

    let ix = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let iz = (input.down ? 1 : 0) - (input.up ? 1 : 0);
    if (ix !== 0 || iz !== 0) {
      const l = Math.hypot(ix, iz);
      ix /= l;
      iz /= l;
      this.px = clamp(this.px + ix * this.moveSpeed * dt, -4.1, 4.1);
      this.pz = clamp(this.pz + iz * this.moveSpeed * dt, -2.9, 2.6);
      this.rotY += ix * dt * 2.4;
      this.rotX += iz * dt * 2.4;
    }

    // The ink action (click or F) throws an inherited paper dart toward the Vermilion Dot (optional!)
    if ((input.fPressed || input.mousePressed) && this.throwCd <= 0 && this.parts.length > 0) {
      const part = this.parts.shift();
      this.throwCd = 0.35;
      const dx = this.goalX - this.px;
      const dz = this.goalZ - this.pz;
      const d = Math.hypot(dx, dz) || 1;
      this.darts.push({
        x: this.px,
        y: 0.6,
        z: this.pz,
        vx: (dx / d) * 6.5,
        vz: (dz / d) * 6.5,
        color: part.elementColor || 'vermilion',
        tier: part.tier || 'dart',
        life: 1.5,
      });
      this.game.audio.playShot(part.elementColor || 'vermilion');
    }

    // Update thrown origami darts
    for (let i = this.darts.length - 1; i >= 0; i--) {
      const dr = this.darts[i];
      dr.x += dr.vx * dt;
      dr.z += dr.vz * dt;
      dr.life -= dt;
      if (dr.life <= 0) {
        this.darts.splice(i, 1);
      }
    }

    // Collect floor vermilion diamonds (+2 parts each, §7.4)
    for (const dm of this.diamonds) {
      if (!dm.taken && Math.hypot(this.px - dm.x, this.pz - dm.z) < 0.72) {
        dm.taken = true;
        this.parts.push(
          { id: `dm1`, areaPx2: 18000, elementColor: 'vermilion', tier: 'dart' },
          { id: `dm2`, areaPx2: 18000, elementColor: 'ochre', tier: 'dart' },
        );
        this.game.audio.playPickup(4);
        const p = this.project(dm.x, 0.3, dm.z);
        this.game.particles.burst(p.sx, p.sy, 8, 'vermilion', 110, 'scrap', 0.35);
      }
    }

    // Check reaching the 3D Vermilion Dot goal (§9.5)
    if (Math.hypot(this.px - this.goalX, this.pz - this.goalZ) <= 0.85) {
      this.done = true;
      this.game.audio.playEvolve('C6');
      const silhouette = this._captureOrigamiSilhouette();
      this.game.on3DComplete({
        ok: true,
        clearanceMs: Math.round(this.elapsed * 1000),
        scoreBonus: 1500,
        origamiSilhouette: silhouette,
      });
    }
  }

  _captureOrigamiSilhouette() {
    // Project cube + pyramid vertices in 1280x720 coordinates for the §3.10 Artwork Archive
    const pts = [];
    const verts = this._getCubeWorldVerts(this.px, 0.65, this.pz, 0.55);
    for (const v of verts) {
      const pr = this.project(v.x, v.y, v.z);
      pts.push({ x: Math.round(pr.sx), y: Math.round(pr.sy) });
    }
    return pts;
  }

  _getCubeWorldVerts(cx, cy, cz, half) {
    const raw = [
      [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
      [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
    ];
    const cxR = Math.cos(this.rotX), sxR = Math.sin(this.rotX);
    const cyR = Math.cos(this.rotY), syR = Math.sin(this.rotY);
    return raw.map(([vx, vy, vz]) => {
      const x0 = vx * half, y0 = vy * half, z0 = vz * half;
      // Rotate Y then X
      const x1 = x0 * cyR + z0 * syR;
      const z1 = -x0 * syR + z0 * cyR;
      const y2 = y0 * cxR - z1 * sxR;
      const z2 = y0 * sxR + z1 * cxR;
      return { x: cx + x1, y: cy + y2, z: cz + z2 };
    });
  }

  getHudInfo() {
    return {
      gaugeText: `Parts ${this.parts.length}`,
      dimLabel: '3D · Solid',
      hint: 'Reach the vermilion dot',
      keys: this.parts.length > 0
        ? [legendKey(KEY.move, 'Move'), legendKey(KEY.ink, 'Throw part')]
        : [legendKey(KEY.move, 'Move')],
    };
  }

  getDebug() {
    return {
      px: Number(this.px.toFixed(2)),
      pz: Number(this.pz.toFixed(2)),
      goalX: this.goalX,
      goalZ: this.goalZ,
      distToGoal: Number(Math.hypot(this.px - this.goalX, this.pz - this.goalZ).toFixed(2)),
      partsRemaining: this.parts.length,
    };
  }

  getEntities() {
    return {
      player: { x: this.px, y: this.pz },
      goal: { x: this.goalX, y: this.goalZ },
    };
  }

  render(ctx) {
    // Warm paper backdrop with soft directional lamp gradient from top-right (§2.4.4)
    const g = ctx.createLinearGradient(this.W, 0, 0, this.H);
    g.addColorStop(0, '#FBF7EE');
    g.addColorStop(1, PALETTE.paperShade);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, this.W, this.H);

    // Folded 3D perspective paper floor + thickness slab
    const corners = [
      this.project(-4.5, 0, -3.2),
      this.project(4.5, 0, -3.2),
      this.project(4.5, 0, 3.0),
      this.project(-4.5, 0, 3.0),
    ];
    const thickCorners = [
      this.project(-4.5, -0.18, 3.0),
      this.project(4.5, -0.18, 3.0),
    ];

    // Paper sheet face
    ctx.save();
    ctx.fillStyle = PALETTE.paper;
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2;
    ctx.beginPath();
    corners.forEach((c, i) => (i === 0 ? ctx.moveTo(c.sx, c.sy) : ctx.lineTo(c.sx, c.sy)));
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Visible front paper thickness edge (§2.4.4 & §7.3)
    ctx.fillStyle = '#D8CEB8';
    ctx.beginPath();
    ctx.moveTo(corners[3].sx, corners[3].sy);
    ctx.lineTo(corners[2].sx, corners[2].sy);
    ctx.lineTo(thickCorners[1].sx, thickCorners[1].sy);
    ctx.lineTo(thickCorners[0].sx, thickCorners[0].sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Perspective 40px-style graph paper grid on floor
    ctx.strokeStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.25;
    ctx.lineWidth = 1;
    for (let gx = -4; gx <= 4; gx += 1) {
      const a = this.project(gx, 0, -3.2);
      const b = this.project(gx, 0, 3.0);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    for (let gz = -3; gz <= 3; gz += 1) {
      const a = this.project(-4.5, 0, gz);
      const b = this.project(4.5, 0, gz);
      ctx.beginPath();
      ctx.moveTo(a.sx, a.sy);
      ctx.lineTo(b.sx, b.sy);
      ctx.stroke();
    }
    ctx.restore();

    // Background pop-up origami pyramids
    for (const pyr of this.pyramids) {
      this._drawPyramid(ctx, pyr);
    }

    // Floor collectible diamonds (+2 parts)
    for (const dm of this.diamonds) {
      if (dm.taken) continue;
      const p = this.project(dm.x, 0.28 + Math.sin(this.elapsed * 4 + dm.x) * 0.08, dm.z);
      const s = 10;
      ctx.save();
      ctx.fillStyle = PALETTE.vermilion;
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.sx, p.sy - s);
      ctx.lineTo(p.sx + s * 0.75, p.sy);
      ctx.lineTo(p.sx, p.sy + s);
      ctx.lineTo(p.sx - s * 0.75, p.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Guide line from cube shadow to Vermilion Dot shadow
    const pShadow = this.project(this.px, 0.01, this.pz);
    const gShadow = this.project(this.goalX, 0.01, this.goalZ);
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.35;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(pShadow.sx, pShadow.sy);
    ctx.lineTo(gShadow.sx, gShadow.sy);
    ctx.stroke();
    ctx.restore();

    // Thrown origami paper darts
    for (const dr of this.darts) {
      const p = this.project(dr.x, dr.y, dr.z);
      ctx.save();
      ctx.fillStyle = getElementHex(dr.color);
      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(p.sx + 14, p.sy);
      ctx.lineTo(p.sx - 10, p.sy - 8);
      ctx.lineTo(p.sx - 6, p.sy + 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Draw Vermilion Dot & Rotating Cube sorted by depth (back-to-front)
    if (this.pz < this.goalZ) {
      this._drawRotatingCube(ctx);
      this._drawGoalRedDot(ctx);
    } else {
      this._drawGoalRedDot(ctx);
      this._drawRotatingCube(ctx);
    }
  }

  _drawPyramid(ctx, pyr) {
    const hw = pyr.w * 0.5;
    const base = [
      this.project(pyr.x - hw, 0, pyr.z - hw),
      this.project(pyr.x + hw, 0, pyr.z - hw),
      this.project(pyr.x + hw, 0, pyr.z + hw),
      this.project(pyr.x - hw, 0, pyr.z + hw),
    ];
    const apex = this.project(pyr.x, pyr.h, pyr.z);
    const col = getElementHex(pyr.color);

    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 1.5;

    // Two visible front faces
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.8;
    ctx.beginPath();
    ctx.moveTo(base[3].sx, base[3].sy);
    ctx.lineTo(base[2].sx, base[2].sy);
    ctx.lineTo(apex.sx, apex.sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = PALETTE.paper;
    ctx.globalAlpha = 0.88;
    ctx.beginPath();
    ctx.moveTo(base[2].sx, base[2].sy);
    ctx.lineTo(base[1].sx, base[1].sy);
    ctx.lineTo(apex.sx, apex.sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  _drawRotatingCube(ctx) {
    // Floor shadow
    const sh = this.project(this.px, 0.02, this.pz);
    ctx.save();
    ctx.fillStyle = 'rgba(20, 20, 20, 0.22)';
    ctx.beginPath();
    ctx.ellipse(sh.sx, sh.sy, 42, 16, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    const verts = this._getCubeWorldVerts(this.px, 0.68, this.pz, 0.52);
    const proj = verts.map((v) => this.project(v.x, v.y, v.z));

    const faces = [
      { idx: [0, 1, 2, 3], shade: 0.72 }, // back
      { idx: [4, 5, 6, 7], shade: 1.0 },  // front
      { idx: [0, 4, 7, 3], shade: 0.82 }, // left
      { idx: [1, 5, 6, 2], shade: 0.9 },  // right
      { idx: [3, 2, 6, 7], shade: 0.96 }, // top
      { idx: [0, 1, 5, 4], shade: 0.65 }, // bottom
    ];

    // Sort faces by average depth (painter's algorithm)
    faces.sort((a, b) => {
      const da = a.idx.reduce((s, i) => s + proj[i].depth, 0) / 4;
      const db = b.idx.reduce((s, i) => s + proj[i].depth, 0) / 4;
      return db - da;
    });

    const accentHex = getElementHex(this.bodyColor);
    for (const f of faces) {
      ctx.save();
      ctx.beginPath();
      f.idx.forEach((vi, k) => {
        const p = proj[vi];
        if (k === 0) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      });
      ctx.closePath();

      // Paper-colored cube with subtle shading + inherited color rim
      ctx.fillStyle = f.shade > 0.92 ? '#FFFFFF' : f.shade > 0.8 ? PALETTE.paper : PALETTE.paperShade;
      ctx.fill();
      ctx.save();
      ctx.fillStyle = accentHex;
      ctx.globalAlpha = 0.14;
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = PALETTE.ink;
      ctx.lineWidth = 2.4;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.restore();
    }

    // Center black eye + vermilion ember preserved in 3D (§7.3)
    const center = this.project(this.px, 0.68, this.pz);
    ctx.save();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(center.sx, center.sy, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.arc(center.sx, center.sy, 3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  _drawGoalRedDot(ctx) {
    const bob = Math.sin(this.elapsed * 3.5) * 0.12;
    const sh = this.project(this.goalX, 0.02, this.goalZ);
    const p = this.project(this.goalX, this.goalY + bob, this.goalZ);

    ctx.save();
    // Floor shadow + vertical elevation stem (shows 3D height clearly)
    ctx.fillStyle = 'rgba(228, 69, 31, 0.22)';
    ctx.beginPath();
    ctx.ellipse(sh.sx, sh.sy, 22, 9, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = PALETTE.vermilion;
    ctx.globalAlpha = 0.45;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(sh.sx, sh.sy);
    ctx.lineTo(p.sx, p.sy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Pulsing concentric rings
    for (let i = 0; i < 2; i++) {
      const ph = (this.elapsed * 0.8 + i * 0.5) % 1;
      ctx.strokeStyle = PALETTE.vermilion;
      ctx.globalAlpha = (1 - ph) * 0.7;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, 16 + ph * 42, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Core Vermilion Dot
    ctx.globalAlpha = 1;
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.arc(p.sx, p.sy, 16, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.ink;
    ctx.lineWidth = 2.5;
    ctx.stroke();
    ctx.restore();
  }
}
