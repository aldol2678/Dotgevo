import * as THREE from 'three';
import { PALETTE } from './rng.js';
import { facets, towerTris, braceTris, placeTris } from './origami3d.js';

/**
 * The desk around the folded sheet (GDD §2.4.4 "pop-up book on a desk"): an unfolding diagram sketched on the
 * desk in ink and pencil, and a few paper props standing on it. Decoration only — nothing here is collided
 * with, and everything lies outside the sheet, so the top-down first frame of the fold is unchanged.
 */

const INK_A = 0.5;
const PENCIL_A = 0.34;

/** Line segments on the desk plane with a per-vertex alpha, drawn through a movable local frame. */
class Sketch {
  constructor() {
    this.pos = [];
    this.col = [];
    this.ink = new THREE.Color(PALETTE.ink);
    this.pencil = new THREE.Color(PALETTE.pencil);
    this.at(0, 0, 0);
  }

  /** Local frame for what follows: origin (x, z), turned by `rot` radians. */
  at(x, z, rot = 0) {
    this.ox = x;
    this.oz = z;
    this.c = Math.cos(rot);
    this.s = Math.sin(rot);
    return this;
  }

  _push(x, z, color, a) {
    this.pos.push(this.ox + x * this.c - z * this.s, 0, this.oz + x * this.s + z * this.c);
    this.col.push(color.r, color.g, color.b, a);
  }

  line(x0, z0, x1, z1, a0 = INK_A, a1 = a0, color = this.ink) {
    this._push(x0, z0, color, a0);
    this._push(x1, z1, color, a1);
  }

  dash(x0, z0, x1, z1, a = INK_A, on = 0.16, off = 0.11, color = this.ink) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1e-6) return;
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    for (let d = 0; d < len; d += on + off) {
      const e = Math.min(len, d + on);
      this.line(x0 + ux * d, z0 + uz * d, x0 + ux * e, z0 + uz * e, a, a, color);
    }
  }

  /**
   * An unfolding diagram from its cells (polygons that share exact corner points): an edge two cells share is
   * a fold and is dashed, an edge only one cell has is a cut and is solid.
   */
  net(cells, a = INK_A) {
    const edges = new Map();
    const key = (p) => `${Math.round(p[0] * 1000)},${Math.round(p[1] * 1000)}`;
    for (const cell of cells) {
      for (let i = 0; i < cell.length; i++) {
        const p = cell[i];
        const q = cell[(i + 1) % cell.length];
        const k = [key(p), key(q)].sort().join('|');
        const e = edges.get(k);
        if (e) e.n += 1;
        else edges.set(k, { p, q, n: 1 });
      }
    }
    for (const { p, q, n } of edges.values()) {
      if (n > 1) this.dash(p[0], p[1], q[0], q[1], a * 0.8);
      else this.line(p[0], p[1], q[0], q[1], a);
    }
  }

  circle(cx, cz, r, a = PENCIL_A, dashed = true, color = this.pencil) {
    const n = 48;
    for (let i = 0; i < n; i++) {
      if (dashed && i % 2) continue;
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      this.line(cx + Math.cos(a0) * r, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, cz + Math.sin(a1) * r, a, a, color);
    }
  }

  /** Dimension line with end ticks and arrowheads. */
  dimension(x0, z0, x1, z1, a = PENCIL_A) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const nx = -uz;
    const nz = ux;
    const p = this.pencil;
    this.line(x0, z0, x1, z1, a, a, p);
    for (const [x, z, dir] of [[x0, z0, 1], [x1, z1, -1]]) {
      this.line(x - nx * 0.22, z - nz * 0.22, x + nx * 0.22, z + nz * 0.22, a, a, p);
      this.line(x, z, x + (ux * 0.3 + nx * 0.1) * dir, z + (uz * 0.3 + nz * 0.1) * dir, a, a, p);
      this.line(x, z, x + (ux * 0.3 - nx * 0.1) * dir, z + (uz * 0.3 - nz * 0.1) * dir, a, a, p);
    }
  }

  build(y) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    const lines = new THREE.LineSegments(
      geo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
    );
    lines.position.y = y;
    return lines;
  }
}

const square = (x, z, u) => [[x, z], [x + u, z], [x + u, z + u], [x, z + u]];

/** Latin-cross net of a cube with edge u. */
function cubeNet(u) {
  return [square(0, 0, u), square(u, 0, u), square(2 * u, 0, u), square(3 * u, 0, u), square(u, -u, u), square(u, u, u)];
}

/** Square base with a triangle on every side. */
function pyramidNet(s, h) {
  const k = s / 2;
  return [
    [[-k, -k], [k, -k], [k, k], [-k, k]],
    [[-k, -k], [k, -k], [0, -k - h]],
    [[k, -k], [k, k], [k + h, 0]],
    [[k, k], [-k, k], [0, k + h]],
    [[-k, k], [-k, -k], [-k - h, 0]],
  ];
}

/** Strip of equilateral triangles: 4 = tetrahedron, 6 + one above + one below = octahedron. */
function triangleStrip(side, count) {
  const h = (side * Math.sqrt(3)) / 2;
  const cells = [];
  for (let i = 0; i < count; i++) {
    const x = (i * side) / 2;
    cells.push(i % 2 === 0 ? [[x, 0], [x + side, 0], [x + side / 2, -h]] : [[x, -h], [x + side, -h], [x + side / 2, 0]]);
  }
  return cells;
}

function octaNet(side) {
  const h = (side * Math.sqrt(3)) / 2;
  const cells = triangleStrip(side, 6);
  cells.push([[side / 2, -h], [side * 1.5, -h], [side, -2 * h]]);
  cells.push([[side * 1.5, 0], [side * 2.5, 0], [side * 2, h]]);
  return cells;
}

/** A strip folded into stairs: alternating tread and riser panels. */
function stairNet(width, tread, riser, steps) {
  const cells = [];
  let x = 0;
  for (let i = 0; i < steps * 2; i++) {
    const w = i % 2 === 0 ? riser : tread;
    cells.push([[x, 0], [x + w, 0], [x + w, width], [x, width]]);
    x += w;
  }
  return cells;
}

/** Glue tab on a sheet edge: the edge itself stays undrawn (the sheet is already there). */
function tab(sk, x0, z0, x1, z1, depth, a = INK_A) {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const ux = (x1 - x0) / len;
  const uz = (z1 - z0) / len;
  const nx = uz;
  const nz = -ux;
  const inset = depth * 0.7;
  const ax = x0 + ux * inset + nx * depth;
  const az = z0 + uz * inset + nz * depth;
  const bx = x1 - ux * inset + nx * depth;
  const bz = z1 - uz * inset + nz * depth;
  sk.line(x0, z0, ax, az, a);
  sk.line(ax, az, bx, bz, a);
  sk.line(bx, bz, x1, z1, a);
}

/**
 * @param g  stage geometry: halfW, halfD (unfolded sheet), Xc (crease x), cliffH, xMax (plateau edge), grid (cell)
 * @param y  height of the desk surface the sketch is laid on
 */
export function buildDeskSketch(g, y) {
  const sk = new Sketch();
  const { halfW, halfD, Xc, cliffH } = g;

  // The sheet's own grid runs on a little way past its edges and fades out, so the desk reads as "more paper".
  const reach = 1.5;
  for (let x = -halfW; x <= Xc + 1e-6; x += g.grid) {
    sk.line(x, -halfD, x, -halfD - reach, PENCIL_A * 0.7, 0, sk.pencil);
    sk.line(x, halfD, x, halfD + reach, PENCIL_A * 0.7, 0, sk.pencil);
  }
  for (let z = -halfD; z <= halfD + 1e-6; z += g.grid) {
    sk.line(-halfW, z, -halfW - reach, z, PENCIL_A * 0.7, 0, sk.pencil);
  }

  // Where the right third lay before it folded up: its outline and second crease stay behind as a dashed net.
  sk.dash(Xc, -halfD, halfW, -halfD);
  sk.dash(halfW, -halfD, halfW, halfD);
  sk.dash(halfW, halfD, Xc, halfD);
  sk.dash(Xc + cliffH, -halfD, Xc + cliffH, halfD, INK_A * 0.7, 0.08, 0.1);

  // Edges carried past the corners, as on a drafting sheet, with the sheet's two dimensions.
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      sk.line(sx * halfW, sz * halfD, sx * (halfW + 1.3), sz * halfD, PENCIL_A, 0, sk.pencil);
      sk.line(sx * halfW, sz * halfD, sx * halfW, sz * (halfD + 1.3), PENCIL_A, 0, sk.pencil);
    }
  }
  sk.dimension(-halfW, -halfD - 0.85, halfW, -halfD - 0.85);
  sk.dimension(-halfW - 0.85, -halfD, -halfW - 0.85, halfD);

  // Glue tabs on the floor sheet.
  tab(sk, -5.6, -halfD, -3.6, -halfD, 0.34);
  tab(sk, -1.9, -halfD, 0.1, -halfD, 0.34);
  tab(sk, -halfW, 2.3, -halfW, 0.7, 0.34);
  tab(sk, -halfW, -1.1, -halfW, -2.7, 0.34);
  tab(sk, -2.2, halfD, -4.2, halfD, 0.34);

  // Unfolding diagrams of the things that pop up on the sheet, scattered over the desk.
  sk.at(-6.3, -7.4, 0.2).net(cubeNet(0.8));
  sk.at(-0.4, -7.0, -0.14).net(pyramidNet(1.0, 1.1));
  sk.at(3.3, -6.3, 0.1).net(octaNet(0.85));
  sk.at(-9.6, -2.6, 0.5).net(triangleStrip(1.0, 4));
  sk.at(-9.9, 1.3, -0.12).net(stairNet(1.1, 0.5, 0.3, 4));
  sk.at(7.5, -2.9, 0.06).net(stairNet(1.3, 0.55, 0.32, 3));
  sk.at(-2.7, -11.6, 0.05).net(cubeNet(1.1));
  sk.at(4.4, -11.2, -0.3).net(pyramidNet(1.4, 1.5));
  sk.at(9.6, -8.6, 0.4).net(triangleStrip(1.3, 4));
  sk.at(-12.4, -8.2, -0.2).net(octaNet(1.1));

  // Compass work: where the dot's circle was struck from.
  sk.at(8.4, -6.1, 0);
  sk.circle(0, 0, 1.25);
  sk.circle(0, 0, 0.07, PENCIL_A, false);
  sk.line(-1.6, 0, 1.6, 0, PENCIL_A * 0.8, PENCIL_A * 0.8, sk.pencil);
  sk.line(0, -1.6, 0, 1.6, PENCIL_A * 0.8, PENCIL_A * 0.8, sk.pencil);
  sk.at(-10.6, -5.6, 0);
  sk.circle(0, 0, 0.9);
  sk.line(-1.2, 0, 1.2, 0, PENCIL_A * 0.8, PENCIL_A * 0.8, sk.pencil);
  sk.line(0, -1.2, 0, 1.2, PENCIL_A * 0.8, PENCIL_A * 0.8, sk.pencil);

  return sk.build(y);
}

/**
 * Paper props on the desk, merged into one mesh (one draw call + one for its ink edges): triangular braces
 * that hold the plateau up, and a few small pagodas beyond the sheet. Built with its origin on the desk
 * surface so the whole group can pop up by scaling y.
 *
 * @param g       stage geometry (see buildDeskSketch) plus paperT, deskY
 * @param paper   material of the paper faces
 * @param inkLine material of the edge lines
 */
export function buildDeskProps(g, paper, inkLine) {
  const rise = g.cliffH - g.paperT - g.deskY; // desk surface → underside of the plateau
  const tris = [];
  // Braces outside the plateau's free edge, and two behind the riser where the camera can see under the fold.
  for (const z of [-2.5, 0.3, 2.9]) tris.push(...placeTris(braceTris(1.15, rise), g.xMax, 0, z));
  for (const z of [-3.35, 3.35]) tris.push(...placeTris(braceTris(1.3, rise), g.Xc + g.paperT, 0, z));
  // Pagodas, all off the sheet.
  tris.push(...placeTris(towerTris(0.42, 2.1, 3), -8.4, 0, -5.3, 0.3));
  tris.push(...placeTris(towerTris(0.32, 1.35, 2), -9.6, 0, -3.9, 0.9));
  tris.push(...placeTris(towerTris(0.34, 1.5, 2), -2.9, 0, -5.6, 0.5));
  tris.push(...placeTris(towerTris(0.46, 2.5, 4), 6.9, 0, -5.4, 0.2));
  tris.push(...placeTris(towerTris(0.3, 1.2, 2), 7.9, 0, -4.4, 0.7));
  tris.push(...placeTris(towerTris(0.36, 1.7, 3), 7.1, 0, 0.9, 0.4));

  const geo = facets(tris);
  const mesh = new THREE.Mesh(geo, paper);
  mesh.castShadow = true;
  mesh.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), inkLine));
  const group = new THREE.Group();
  group.position.y = g.deskY;
  group.add(mesh);
  return group;
}
