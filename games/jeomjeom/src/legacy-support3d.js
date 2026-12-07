import * as THREE from 'three';
import { facets, gliderGeo, buildCrane } from './origami3d.js';

/**
 * The legacy support troops as folded paper in the 3D scene (GDD §3.11.4-2).
 *
 * legacy-support.js decides everything — when a troop comes, where it is, what it hits. This file only shows
 * that state: it reads `support.shape` and `support.active` every frame and never writes to them.
 *
 * Draw calls are the scarce thing in the 3D stage (§7.4: 60), so each troop is ONE mesh and one draw call:
 * its pieces are written, already transformed, into a single small vertex buffer every frame (three planes
 * and their target mark are 123 vertices). No crease lines and, unless asked, no shadow pass.
 */

export const LEGACY_PAPER_HEX = '#6A645A';

const OUT_S = 0.35; // how long a wall or a crane takes to fold away once the rules let go of it
const WALL_HALF = 1; // legacy-support.js: touchesWall() spans ±1 along the wall…
const WALL_H = 0.9; // …and 0.9 up
const HIT_R = 0.45; // legacy-support.js: a plane hits within 0.45

const ease = (k) => k * k * (3 - 2 * k);
const clamp01 = (k) => Math.max(0, Math.min(1, k));

/** Several copies of small flat-shaded geometries, drawn as one mesh. */
class PaperBatch {
  constructor(parts, material) {
    this.parts = [];
    let total = 0;
    for (const geo of parts) {
      const count = geo.attributes.position.count;
      this.parts.push({ pos: geo.attributes.position.array, nor: geo.attributes.normal.array, uv: geo.attributes.uv.array, count, at: total });
      total += count;
    }
    this.pos = new Float32Array(total * 3);
    this.nor = new Float32Array(total * 3);
    const uv = new Float32Array(total * 2);
    for (const part of this.parts) uv.set(part.uv, part.at * 2);
    const geo = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage);
    this.norAttr = new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', this.posAttr);
    geo.setAttribute('normal', this.norAttr);
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false; // the buffer moves every frame; a stale bounding sphere would cull it
    this.mesh.visible = false;
    this._n = new THREE.Matrix3();
  }

  /** Write piece `i` through matrix `m` (world space — the mesh itself stays at the origin). */
  put(i, m) {
    const part = this.parts[i];
    const e = m.elements;
    const n = this._n.getNormalMatrix(m).elements;
    const mirrored = m.determinant() < 0; // a mirrored piece needs its triangles wound the other way
    for (let v = 0; v < part.count; v++) {
      const k = v % 3;
      const src = (mirrored && k > 0 ? v - k + (3 - k) : v) * 3;
      const x = part.pos[src];
      const y = part.pos[src + 1];
      const z = part.pos[src + 2];
      const o = (part.at + v) * 3;
      this.pos[o] = e[0] * x + e[4] * y + e[8] * z + e[12];
      this.pos[o + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
      this.pos[o + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const a = part.nor[src];
      const b = part.nor[src + 1];
      const c = part.nor[src + 2];
      const nx = n[0] * a + n[3] * b + n[6] * c;
      const ny = n[1] * a + n[4] * b + n[7] * c;
      const nz = n[2] * a + n[5] * b + n[8] * c;
      const len = Math.hypot(nx, ny, nz) || 1;
      this.nor[o] = nx / len;
      this.nor[o + 1] = ny / len;
      this.nor[o + 2] = nz / len;
    }
  }

  /** Collapse piece `i` to nothing (zero-area triangles). */
  drop(i) {
    const part = this.parts[i];
    this.pos.fill(0, part.at * 3, (part.at + part.count) * 3);
  }

  commit() {
    this.posAttr.needsUpdate = true;
    this.norAttr.needsUpdate = true;
  }
}

/** One rampart plate standing on y = 0: two facets meeting on a vertical crease that points down the wall's facing (+Z). */
function plateGeo(w, h) {
  const d = 0.1;
  const BL = [-w / 2, 0, 0];
  const BR = [w / 2, 0, 0];
  const TL = [-w / 2, h * 0.8, 0];
  const TR = [w / 2, h * 0.8, 0];
  const CB = [0, 0, d];
  const CT = [0, h, d];
  return facets([
    [BL, CB, CT],
    [BL, CT, TL],
    [CB, BR, TR],
    [CB, TR, CT],
  ]);
}

/**
 * Target mark for the planes, flat on the ground: a dashed ring the size of a hit and chevrons flying into it (+Z).
 * Paper strips rather than lines, so it rides in the planes' own draw call.
 */
function markGeo(radius) {
  const tris = [];
  const strip = (ax, az, bx, bz, w) => {
    const len = Math.hypot(bx - ax, bz - az) || 1;
    const ox = (-(bz - az) / len) * w * 0.5;
    const oz = ((bx - ax) / len) * w * 0.5;
    const A = [ax + ox, 0, az + oz];
    const B = [bx + ox, 0, bz + oz];
    const C = [bx - ox, 0, bz - oz];
    const D = [ax - ox, 0, az - oz];
    tris.push([A, C, B], [A, D, C]);
  };
  const dashes = 10;
  for (let i = 0; i < dashes; i++) {
    const a0 = (i / dashes) * Math.PI * 2;
    const a1 = ((i + 0.55) / dashes) * Math.PI * 2;
    strip(Math.cos(a0) * radius, Math.sin(a0) * radius, Math.cos(a1) * radius, Math.sin(a1) * radius, 0.045);
  }
  for (let i = 0; i < 3; i++) {
    const z = -radius - 0.3 - i * 0.34;
    strip(-0.17, z - 0.17, 0, z, 0.05);
    strip(0, z, 0.17, z - 0.17, 0.05);
  }
  return facets(tris);
}

export class LegacySupportView {
  /**
   * @param {THREE.Scene} scene
   * @param {THREE.Material} material the troops' paper (the stage owns it)
   * @param {{ shadows?: boolean }} [options] cast shadows on the sheet — one more draw call while a troop is out
   */
  constructor(scene, material, { shadows = false } = {}) {
    const dart = gliderGeo(0.5);
    // Three planes and, as one more piece of the same mesh, the mark on the ground they are flying at.
    this.planes = new PaperBatch([dart, dart, dart, markGeo(HIT_R)], material);

    this.plateW = (WALL_HALF * 2) / 3;
    const plate = plateGeo(this.plateW - 0.05, WALL_H);
    this.plates = new PaperBatch([plate, plate, plate], material);
    this.plateK = [0, 0, 0];

    // The crane's shapes come from the stage's own summon so the two can never drift apart.
    const model = buildCrane(material, null);
    this.crane = new PaperBatch([model.meshes[0].geometry, model.meshes[1].geometry, model.meshes[1].geometry], material);

    this.batches = { triangle: this.planes, square: this.plates, poly: this.crane };
    for (const batch of Object.values(this.batches)) {
      batch.mesh.castShadow = shadows;
      scene.add(batch.mesh);
    }

    this._shape = null;
    this._a = null; // the deployment being shown (the rules' own object; read only)
    this._live = false; // false once the rules have dropped it and it is folding away
    this._rise = 0;
    this._out = 0;

    this._m = new THREE.Matrix4();
    this._m2 = new THREE.Matrix4();
    this._e = new THREE.Euler(0, 0, 0, 'YXZ');
    this._q = new THREE.Quaternion();
    this._p = new THREE.Vector3();
    this._s = new THREE.Vector3();
  }

  hide() {
    for (const batch of Object.values(this.batches)) batch.mesh.visible = false;
    this._a = null;
    this._live = false;
    this._out = 0;
  }

  /** Which troop is on screen right now ('triangle' | 'square' | 'poly' | null) — for QA read-outs. */
  get showing() {
    return this._a ? this._shape : null;
  }

  _compose(x, y, z, pitch, yaw, roll, sx, sy, sz) {
    this._q.setFromEuler(this._e.set(pitch, yaw, roll));
    return this._m.compose(this._p.set(x, y, z), this._q, this._s.set(sx, sy, sz));
  }

  /** @param {import('./legacy-support.js').LegacySupport | null} support */
  sync(support, dt, time) {
    const active = support ? support.active : null;
    if (active) {
      if (active !== this._a) {
        // A new arrival: it folds up out of nothing.
        this.hide();
        this._a = active;
        this._shape = support.shape;
        this._rise = 0;
        this.plateK.fill(0);
      }
      this._live = true;
    } else if (this._live) {
      // The rules are done with it. A wall and a crane fold away instead of blinking out; planes have flown.
      this._live = false;
      this._out = this._shape === 'triangle' ? 0 : OUT_S;
    }
    if (!this._live) {
      this._out = Math.max(0, this._out - dt);
      if (this._out === 0) {
        if (this._a) this.hide();
        return;
      }
    }
    this._rise = Math.min(1, this._rise + dt * 4);
    const batch = this.batches[this._shape];
    batch.mesh.visible = true;
    if (this._shape === 'triangle') this._syncAir(this._a, time);
    else if (this._shape === 'square') this._syncWall(this._a, dt);
    else this._syncCrane(this._a);
    batch.commit();
  }

  _syncAir(a, time) {
    const yaw = Math.atan2(a.dirX, a.dirZ);
    let warning = false;
    a.planes.forEach((pl, i) => {
      if (pl.spent) {
        this.planes.drop(i);
        return;
      }
      const flying = Number.isFinite(pl.x);
      if (!flying) {
        // During the warning the rules hold no position yet: the planes fold up above and behind the launch
        // point and settle onto it, so the first flying frame continues from where they hover.
        warning = true;
        const lift = 0.6 * Math.exp(-a.age * 2.4);
        const grow = 0.85 * ease(clamp01(a.age / 0.4));
        const bob = Math.sin(time * 6 + i * 1.7) * 0.04 * grow;
        const roll = Math.sin(time * 5 + i * 2.1) * 0.1;
        this.planes.put(i, this._compose(
          pl.startX - a.dirX * lift, a.startY + lift * 0.8 + bob, pl.startZ - a.dirZ * lift,
          -0.15, yaw, roll, grow, grow, grow,
        ));
        return;
      }
      const run = Math.hypot(a.targetX + a.dirX * 0.9 - pl.startX, a.targetZ + a.dirZ * 0.9 - pl.startZ) || 1;
      const pitch = Math.atan2(a.startY - a.targetY, run);
      const roll = Math.sin(time * 5 + i * 2.1) * 0.2;
      this.planes.put(i, this._compose(pl.x, pl.y, pl.z, pitch, yaw, roll, 0.85, 0.85, 0.85));
    });
    const pulse = warning ? 1 + 0.12 * Math.sin(time * 14) : 1;
    this.planes.put(3, this._compose(a.targetX, a.targetY - 0.33, a.targetZ, 0, yaw, 0, pulse, 1, pulse));
  }

  _syncWall(a, dt) {
    const yaw = Math.atan2(a.dirX, a.dirZ);
    const blend = Math.min(1, dt * 14);
    for (let i = 0; i < 3; i++) {
      // Each soaked wad folds one plate back into the floor, from one end of the wall to the other.
      const target = this._live && i < a.charges ? 1 : 0;
      this.plateK[i] += (target - this.plateK[i]) * blend;
      const k = this.plateK[i];
      if (k < 0.02) {
        this.plates.drop(i);
        continue;
      }
      const side = (i - 1) * this.plateW;
      this.plates.put(i, this._compose(a.x + a.dirZ * side, a.y, a.z - a.dirX * side, 0, yaw, 0, 1, k, 1));
    }
  }

  _syncCrane(a) {
    // When it is done — its one hit landed, or its time ran out — it opens back into a flat sheet.
    const f = this._live ? 0 : 1 - clamp01(this._out / OUT_S);
    const size = 1.1 * ease(this._rise) * (1 + 0.4 * f);
    const flat = Math.max(0.04, 1 - f);
    const flap = Math.sin(a.age * 8) * 0.6 * (1 - f);
    const g = this._m2.copy(this._compose(a.x, a.y, a.z, 0, a.angle, 0, size, size * flat, size));
    this.crane.put(0, g);
    this.crane.put(1, this._compose(0, 0.06, 0, 0, 0, flap, 1, 1, 1).premultiply(g));
    this.crane.put(2, this._compose(0, 0.06, 0, 0, 0, -flap, -1, 1, 1).premultiply(g));
  }
}
