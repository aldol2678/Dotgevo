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

/** Small tileable paper-fibre texture multiplied into every coloured sheet. */
export function makeGrainTexture(seed = 7) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#f6f6f6';
  ctx.fillRect(0, 0, 128, 128);
  let s = seed;
  const rnd = () => {
    s = (s * 16807) % 2147483647;
    return (s & 0xffff) / 0xffff;
  };
  for (let i = 0; i < 520; i++) {
    const x = rnd() * 128;
    const y = rnd() * 128;
    const a = rnd() * Math.PI;
    const len = 4 + rnd() * 12;
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.5)' : 'rgba(120,112,96,0.16)';
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Fresh graph paper (40px grid ↔ 0.4 unit) for sheets that pop up after the fold. */
export function makeGridPaperTexture() {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, 256, 256);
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
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
