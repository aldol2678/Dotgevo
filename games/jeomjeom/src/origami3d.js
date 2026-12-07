import * as THREE from 'three';
import { PALETTE } from './rng.js';

/**
 * Hand-folded origami meshes for the 3D stage (§2.4.4, §3.9.3).
 * Everything is built from flat triangles (one normal per facet) so the paper
 * reads as creased sheets. No external model files — GLBs can replace any of
 * these factories later without touching stage logic.
 */

export const PAPER_HEX = {
  ink: PALETTE.ink,
  vermilion: PALETTE.vermilion,
  cobalt: PALETTE.cobalt,
  ochre: PALETTE.ochre,
  none: PALETTE.paper,
};

export function paperHex(colorKey) {
  return PAPER_HEX[colorKey] || PAPER_HEX.ink;
}

/** Non-indexed geometry from a list of triangles [[a,b,c], ...] with a,b,c = [x,y,z]. */
export function facets(tris) {
  const pos = new Float32Array(tris.length * 9);
  const uv = new Float32Array(tris.length * 6);
  tris.forEach((t, i) => {
    for (let k = 0; k < 3; k++) {
      pos[i * 9 + k * 3] = t[k][0];
      pos[i * 9 + k * 3 + 1] = t[k][1];
      pos[i * 9 + k * 3 + 2] = t[k][2];
    }
    uv.set([0, 0, 1, 0, 0.5, 1], i * 6);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  return geo;
}

/** n-sided pyramid standing on y = 0. */
export function pyramidGeo(n = 4, r = 0.5, h = 0.9) {
  const tris = [];
  const apex = [0, h, 0];
  const ring = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + Math.PI / n;
    ring.push([Math.cos(a) * r, 0, Math.sin(a) * r]);
  }
  for (let i = 0; i < n; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % n];
    tris.push([apex, q, p]);
    tris.push([[0, 0, 0], p, q]);
  }
  return facets(tris);
}

/** Regular tetrahedron centred on its centroid (circumradius r). */
export function tetraGeo(r = 0.5) {
  const s = r / Math.sqrt(3);
  const v = [
    [s, s, s],
    [s, -s, -s],
    [-s, s, -s],
    [-s, -s, s],
  ];
  return facets([
    [v[0], v[2], v[1]],
    [v[0], v[1], v[3]],
    [v[0], v[3], v[2]],
    [v[1], v[2], v[3]],
  ]);
}

/** Folded paper star (shuriken): bipyramid with alternating long/short points. */
export function starGeo(points = 4, R = 0.5, r = 0.2, thick = 0.14) {
  const tris = [];
  const ring = [];
  for (let i = 0; i < points * 2; i++) {
    const a = (i / (points * 2)) * Math.PI * 2;
    const rad = i % 2 === 0 ? R : r;
    ring.push([Math.cos(a) * rad, 0, Math.sin(a) * rad]);
  }
  const top = [0, thick, 0];
  const bot = [0, -thick, 0];
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i];
    const q = ring[(i + 1) % ring.length];
    tris.push([top, q, p]);
    tris.push([bot, p, q]);
  }
  return facets(tris);
}

/** Paper dart pointing +Z. */
export function gliderGeo(len = 0.62) {
  const N = [0, 0, len * 0.6];
  const L = [-len * 0.42, 0.05, -len * 0.4];
  const R = [len * 0.42, 0.05, -len * 0.4];
  const C = [0, 0.02, -len * 0.4];
  const K = [0, -len * 0.2, -len * 0.32];
  return facets([
    [N, C, L],
    [N, R, C],
    [N, K, C],
  ]);
}

/** Folded guard plate: two facets meeting on a vertical crease. */
export function shieldGeo(h = 0.5, w = 0.4) {
  const T = [0, h / 2, 0.05];
  const B = [0, -h / 2, 0.05];
  const L = [-w / 2, 0.04, -0.04];
  const R = [w / 2, 0.04, -0.04];
  return facets([
    [T, L, B],
    [T, B, R],
  ]);
}

/** Vermilion supply diamond (elongated octahedron). */
export function diamondGeo(r = 0.2) {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, 1.45, 1);
  g.computeVertexNormals();
  return g;
}

/** The last vermilion dot as a folded paper diamond: larger and squatter than a supply diamond. */
export function goalGeo(r = 0.3) {
  const g = new THREE.OctahedronGeometry(r, 0);
  g.scale(1, 1.25, 1);
  g.computeVertexNormals();
  return g;
}

/** Four walls between two squares (half-widths w0 at y0, w1 at y1), as triangles. */
function frustumTris(w0, y0, w1, y1) {
  const tris = [];
  const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = c[i];
    const [bx, bz] = c[(i + 1) % 4];
    const a0 = [ax * w0, y0, az * w0];
    const b0 = [bx * w0, y0, bz * w0];
    const a1 = [ax * w1, y1, az * w1];
    const b1 = [bx * w1, y1, bz * w1];
    tris.push([a0, a1, b1], [a0, b1, b0]);
  }
  return tris;
}

/**
 * Small paper pagoda standing on y = 0: `tiers` tapered storeys, each under an eave that juts out, then a
 * pointed roof. Desk decoration only (GDD §2.4.4 pop-up book) — never an enemy, never on the sheet.
 */
export function towerTris(base = 0.36, height = 1.8, tiers = 3) {
  const tris = [];
  const roofH = height * 0.2;
  const tierH = (height - roofH) / tiers;
  let w = base;
  let y = 0;
  for (let i = 0; i < tiers; i++) {
    const top = w * 0.84;
    const wallTop = y + tierH * 0.78;
    tris.push(...frustumTris(w, y, top, wallTop));
    const eave = top + base * 0.3;
    const next = i === tiers - 1 ? 0.001 : top * 0.94;
    const eaveTop = i === tiers - 1 ? height : y + tierH;
    tris.push(...frustumTris(top, wallTop, eave, wallTop + 0.001)); // underside of the eave
    tris.push(...frustumTris(eave, wallTop + 0.001, next, eaveTop));
    w = next;
    y = eaveTop;
  }
  return tris;
}

/**
 * Triangular paper brace: a right triangle of the given run and rise with a little thickness, standing in the
 * xy plane with its right angle at the origin (run along +x, rise along +y).
 */
export function braceTris(run = 1, rise = 1.6, thick = 0.05) {
  const h = thick / 2;
  const f = [[0, 0, h], [run, 0, h], [0, rise, h]];
  const k = [[0, 0, -h], [run, 0, -h], [0, rise, -h]];
  const tris = [[f[0], f[1], f[2]], [k[0], k[2], k[1]]];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3;
    tris.push([f[i], k[i], k[j]], [f[i], k[j], f[j]]);
  }
  return tris;
}

/** Turns triangles about the y axis, then moves them. */
export function placeTris(tris, x = 0, y = 0, z = 0, rotY = 0) {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return tris.map((t) => t.map((p) => [p[0] * c + p[2] * s + x, p[1] + y, -p[0] * s + p[2] * c + z]));
}

/**
 * Origami crane: body + neck + tail in one mesh, wings as two meshes that can flap.
 * Faces +Z. Returns { group, wingL, wingR, meshes }.
 */
export function buildCrane(material, edgeMaterial) {
  const group = new THREE.Group();
  const body = facets([
    // diamond body (bipyramid)
    [[0, 0.1, 0], [0.12, 0, 0], [0, 0, 0.3]],
    [[0, 0.1, 0], [0, 0, 0.3], [-0.12, 0, 0]],
    [[0, 0.1, 0], [-0.12, 0, 0], [0, 0, -0.3]],
    [[0, 0.1, 0], [0, 0, -0.3], [0.12, 0, 0]],
    [[0, -0.1, 0], [0, 0, 0.3], [0.12, 0, 0]],
    [[0, -0.1, 0], [-0.12, 0, 0], [0, 0, 0.3]],
    [[0, -0.1, 0], [0, 0, -0.3], [-0.12, 0, 0]],
    [[0, -0.1, 0], [0.12, 0, 0], [0, 0, -0.3]],
    // neck up-forward + bent head
    [[0, 0, 0.24], [0.03, 0.34, 0.44], [-0.03, 0.34, 0.44]],
    [[0.03, 0.34, 0.44], [0, 0.26, 0.6], [-0.03, 0.34, 0.44]],
    // tail up-back
    [[0, 0, -0.24], [-0.03, 0.3, -0.5], [0.03, 0.3, -0.5]],
  ]);
  const wing = facets([
    [[0, 0, 0.14], [0.6, 0.12, 0.02], [0, 0, -0.14]],
    [[0, 0, -0.14], [0.6, 0.12, 0.02], [0.2, 0.02, -0.2]],
  ]);
  const bodyMesh = new THREE.Mesh(body, material);
  const wingR = new THREE.Mesh(wing, material);
  const wingL = new THREE.Mesh(wing, material);
  wingL.scale.x = -1;
  wingR.position.y = 0.06;
  wingL.position.y = 0.06;
  group.add(bodyMesh, wingR, wingL);
  const meshes = [bodyMesh, wingR, wingL];
  for (const m of meshes) {
    m.castShadow = true;
    if (edgeMaterial) m.add(new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 12), edgeMaterial));
  }
  return { group, wingL, wingR, meshes };
}

/** Light crease lines along folds ("접힌 면 경계의 밝은 선", §2.4.4). */
export function addCreaseLines(mesh, lineMaterial, thresholdDeg = 12) {
  const lines = new THREE.LineSegments(new THREE.EdgesGeometry(mesh.geometry, thresholdDeg), lineMaterial);
  mesh.add(lines);
  return lines;
}

/** Deterministic 0..1 stream for the procedural textures (same paper every run). */
function stream(seed) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s & 0xffff) / 0xffff;
  };
}

/**
 * Paper tooth: per-pixel speckle plus short fibres, drawn over whatever is already on the canvas.
 * `amount` 1 = the grain of the coloured sheets; the canvas must tile, so fibres wrap around the edges.
 */
function addPaperGrain(ctx, size, rnd, amount = 1) {
  const img = ctx.getImageData(0, 0, size, size);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rnd() + rnd() - 1) * 9 * amount; // triangular noise, +-9 levels at amount 1
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n * 1.15));
  }
  ctx.putImageData(img, 0, 0);
  const fibres = Math.round((size * size) / 32);
  ctx.lineWidth = 0.8;
  for (let i = 0; i < fibres; i++) {
    const x = rnd() * size;
    const y = rnd() * size;
    const a = rnd() * Math.PI;
    const len = 4 + rnd() * 12;
    const dx = Math.cos(a) * len;
    const dy = Math.sin(a) * len;
    ctx.strokeStyle = rnd() > 0.5 ? `rgba(255,255,255,${0.5 * amount})` : `rgba(120,112,96,${0.16 * amount})`;
    for (const ox of [0, size, -size]) {
      for (const oy of [0, size, -size]) {
        if (x + ox + Math.abs(dx) < 0 || x + ox - Math.abs(dx) > size || y + oy + Math.abs(dy) < 0 || y + oy - Math.abs(dy) > size) continue;
        ctx.beginPath();
        ctx.moveTo(x + ox, y + oy);
        ctx.lineTo(x + ox + dx, y + oy + dy);
        ctx.stroke();
      }
    }
  }
}

function tileTexture(canvas) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Small tileable paper-fibre texture multiplied into every coloured sheet. */
export function makeGrainTexture(seed = 7) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f2f2f2';
  ctx.fillRect(0, 0, 128, 128);
  addPaperGrain(ctx, 128, stream(seed), 1);
  return tileTexture(c);
}

/** Fresh graph paper (40px grid ↔ 0.4 unit) for sheets that pop up after the fold. */
export function makeGridPaperTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, 256, 256);
  addPaperGrain(ctx, 256, stream(23), 0.7);
  ctx.strokeStyle = 'rgba(140, 134, 120, 0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i <= 256; i += 128) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, 256);
    ctx.moveTo(0, i);
    ctx.lineTo(256, i);
    ctx.stroke();
  }
  return tileTexture(c);
}
