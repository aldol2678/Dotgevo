// Independent property checks for src/freefold/geometry.js (written without reference to the candidate's tests).
const root = process.argv[2];
const G = await import(root + '/games/jeomjeom/src/freefold/geometry.js');
let s = 0x9e3779b9; const rnd = () => { s |= 0; s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const R = {}; const fail = (k, info) => { (R[k] ||= { n: 0, first: info }).n++; }; const count = {};
const tally = k => { count[k] = (count[k] || 0) + 1; };
const area = p => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q.x * r.y - r.x * q.y; }, 0)) / 2;
const d3 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0));
const convexLoose = p => { let sg = 0; for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length]; const cr = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x); if (Math.abs(cr) < 1e-6) continue; if (sg && Math.sign(cr) !== sg) return false; sg = Math.sign(cr); } return true; };
const onBoundary = (poly, p) => poly.some((a, i) => { const b = poly[(i + 1) % poly.length]; const L = Math.hypot(b.x - a.x, b.y - a.y); const t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / (L * L); const cx = a.x + (b.x - a.x) * Math.max(0, Math.min(1, t)), cy = a.y + (b.y - a.y) * Math.max(0, Math.min(1, t)); return Math.hypot(p.x - cx, p.y - cy) < 1e-6; });
function convexPoly(n, cx, cy, rad, squash = 1) {  // strictly convex: points on an ellipse at sorted, separated angles
  const step = 2 * Math.PI / n, a0 = rnd() * 6.283;
  const pts = Array.from({ length: n }, (_, i) => { const a = a0 + i * step + (rnd() - 0.5) * step * 0.6; return { x: cx + Math.cos(a) * rad, y: cy + Math.sin(a) * rad * squash }; });
  return pts;
}
const frozen = v => JSON.stringify(v);
let splits = 0;
for (let it = 0; it < 60000; it++) {
  const n = 3 + Math.floor(rnd() * 30), big = rnd() < 0.15;
  const cx = big ? (rnd() - 0.5) * 1.8e6 * 0.9 : 200 + (rnd() - 0.5) * 100, cy = big ? (rnd() - 0.5) * 1.8e6 * 0.9 : 200 + (rnd() - 0.5) * 100;
  const rad = 40 + rnd() * 120, squash = rnd() < 0.2 ? 0.15 + rnd() * 0.3 : 1;
  let poly = convexPoly(n, cx, cy, rad, squash);
  if (rnd() < 0.5) poly = poly.slice().reverse();
  if (!G.validConvex(poly)) { fail('valid convex face rejected', { n, big, squash }); continue; }
  // a crease: a line through a random interior-ish point at a random angle, drawn well past the face
  const ang = rnd() * Math.PI, off = (rnd() - 0.5) * 1.6 * rad, ux = Math.cos(ang), uy = Math.sin(ang);
  const px = cx - uy * off, py = cy + ux * off * squash, far = rad * 3;
  let a = { x: px - ux * far, y: py - uy * far }, b = { x: px + ux * far, y: py + uy * far };
  if (rnd() < 0.5) [a, b] = [b, a];
  const before = frozen([poly, a, b]);
  let sp; try { sp = G.splitFace(poly, a, b); } catch (e) { fail('splitFace threw', String(e)); continue; }
  if (frozen([poly, a, b]) !== before) fail('inputs mutated', { n });
  if (!sp.ok) { tally('rejected:' + sp.reason); continue; }
  splits++; tally('ok');
  const tot = area(poly), ap = area(sp.positive), an = area(sp.negative);
  if (Math.abs(ap + an - tot) > 1e-6 * Math.max(1, tot)) fail('area not conserved', { tot, ap, an, n, big });
  if (Math.min(ap, an) < tot * 0.005 - 1e-9) fail('sliver accepted', { tot, ap, an });
  for (const part of [sp.positive, sp.negative]) {
    if (part.length < 3 || part.length > poly.length + 2) fail('part vertex count', part.length);
    if (!convexLoose(part)) fail('part not convex', { n });
    for (const p of part) if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) fail('non-finite part vertex', p);
    for (const p of part) if (!onBoundary(poly, p)) fail('part vertex off the face boundary', { p, n, big });
  }
  const ax = sp.axis, sd = p => (p.x - ax.a.x) * ax.nx + (p.y - ax.a.y) * ax.ny;
  const tolLine = big ? 1e-3 : 1e-6;
  if (Math.abs(Math.hypot(ax.nx, ax.ny) - 1) > 1e-12) fail('normal not unit', ax);
  for (const p of sp.positive) if (sd(p) < -tolLine) fail('positive part on the wrong side', sd(p));
  for (const p of sp.negative) if (sd(p) > tolLine) fail('negative part on the wrong side', sd(p));
  for (const h of [ax.a, ax.b]) { if (!onBoundary(poly, h)) fail('hinge end off the boundary', { h, big }); }
  if (Math.hypot(ax.a.x - ax.b.x, ax.a.y - ax.b.y) < 1e-6) fail('zero-length hinge', ax);
  // fold: rigid, hinge fixed, 0 = flat, 180 = mirror, 90 = straight up, both sides
  for (const side of [1, -1]) {
    const flatMoving = side === 1 ? sp.positive : sp.negative, flatFixed = side === 1 ? sp.negative : sp.positive;
    for (const deg of [0, 1, 37.5, 90, 135, 179, 180]) {
      const f = G.foldPreview(sp, deg, side);
      if (!f) { fail('foldPreview null for valid input', { deg, side }); continue; }
      if (f.moving.length !== flatMoving.length || f.fixed.length !== flatFixed.length) fail('fold changed vertex counts', deg);
      const tol = big ? 2e-3 : 1e-7;
      f.fixed.forEach((p, i) => { if (Math.abs(p.x - flatFixed[i].x) + Math.abs(p.y - flatFixed[i].y) + Math.abs(p.z) > 0) fail('fixed side moved', { deg }); });
      for (let i = 0; i < f.moving.length; i++) {
        const m = f.moving[i], o = flatMoving[i], dist = Math.abs(sd(o));
        if (![m.x, m.y, m.z].every(Number.isFinite)) fail('non-finite fold output', m);
        if (m.z < -1e-12) fail('fold went below the sheet', m.z);
        for (let j = i + 1; j < f.moving.length; j++) if (Math.abs(d3(m, f.moving[j]) - d3(o, flatMoving[j])) > tol) fail('fold not rigid (distance between points changed)', { deg, side, err: Math.abs(d3(m, f.moving[j]) - d3(o, flatMoving[j])), big });
        for (const h of [ax.a, ax.b]) if (Math.abs(d3(m, { ...h, z: 0 }) - d3(o, h)) > tol) fail('distance to hinge changed', { deg, big });
        if (dist < 1e-9 && d3(m, o) > tol) fail('hinge point moved', { deg });
        if (deg === 0 && d3(m, o) > tol) fail('0 degrees is not flat', d3(m, o));
        if (deg === 90 && Math.abs(m.z - dist) > tol) fail('90 degrees height wrong', { z: m.z, dist });
        if (deg === 180) { const mx = o.x - 2 * sd(o) * ax.nx, my = o.y - 2 * sd(o) * ax.ny; if (Math.hypot(m.x - mx, m.y - my) > tol || Math.abs(m.z) > tol) fail('180 degrees is not the mirror image', { deg, big }); }
      }
      if (Math.abs(area(f.moving.map(p => ({ x: p.x, y: p.y }))) - area(flatMoving) * Math.abs(Math.cos(deg * Math.PI / 180))) > (big ? 1 : 1e-6) * Math.max(1, tot)) fail('projected area of the moving side wrong', { deg });
      if (!big && it % 7 === 0) { // framing: every angle of the sweep stays inside the 400 box with its margin
        const proj = G.previewProjector(poly, sp);
        for (let dd = 0; dd <= 180; dd += 15) { const ff = G.foldPreview(sp, dd, side); for (const p of [...ff.fixed, ...ff.moving, ...ff.axis]) { const q = proj(p); if (!(q.x >= 23.9 && q.x <= 376.1 && q.y >= 23.9 && q.y <= 376.1)) fail('preview leaves the frame', { q, dd, side }); } }
      }
    }
  }
}
// rejections that must not throw and must not split
const sq = G.FACES.square;
const bad = { NaN: NaN, inf: Infinity, huge: 1e9, str: '200', nul: null, undef: undefined };
for (const [k, v] of Object.entries(bad)) for (const slot of ['ax', 'ay', 'bx', 'by']) {
  const a = { x: 200, y: 20 }, b = { x: 200, y: 380 }; (slot[0] === 'a' ? a : b)[slot[1]] = v;
  let r; try { r = G.splitFace(sq, a, b); } catch (e) { fail('bad coordinate threw', { k, slot, e: String(e) }); continue; }
  if (r.ok) fail('bad coordinate accepted', { k, slot, r: r.axis });
}
const cases = {
  'same point': [{ x: 200, y: 200 }, { x: 200, y: 200 }], 'along an edge': [{ x: 0, y: 80 }, { x: 400, y: 80 }], 'just outside an edge': [{ x: 0, y: 79.999 }, { x: 400, y: 79.999 }],
  'ends inside, short of the face boundary': [{ x: 0, y: 0 }, { x: 160, y: 80 }], 'tangent at a corner': [{ x: 0, y: 160 }, { x: 160, y: 0 }], 'stops inside': [{ x: 200, y: 20 }, { x: 200, y: 200 }],
  'starts inside': [{ x: 200, y: 200 }, { x: 200, y: 380 }], 'both ends inside': [{ x: 200, y: 100 }, { x: 200, y: 300 }], 'misses the face': [{ x: 0, y: 10 }, { x: 400, y: 20 }],
  'sliver 0.4%': [{ x: 80 + 240 * 0.004, y: 0 }, { x: 80 + 240 * 0.004, y: 400 }],
};
const expectOk = { 'sliver 0.6%': [{ x: 80 + 240 * 0.006, y: 0 }, { x: 80 + 240 * 0.006, y: 400 }], 'corner to corner': [{ x: 80, y: 80 }, { x: 320, y: 320 }], 'corner to corner, extended': [{ x: 0, y: 0 }, { x: 400, y: 400 }], 'ends exactly on the edges': [{ x: 200, y: 80 }, { x: 200, y: 320 }], 'corner to mid edge': [{ x: 80, y: 80 }, { x: 320, y: 200 }] };
const table = {};
for (const [k, [a, b]] of Object.entries(cases)) { const r = G.splitFace(sq, a, b); table[k] = r.ok ? 'OK' : r.reason; if (r.ok) fail('must be rejected: ' + k, r.axis); }
for (const [k, [a, b]] of Object.entries(expectOk)) { const r = G.splitFace(sq, a, b); table[k] = r.ok ? 'OK' : r.reason; if (!r.ok) fail('must be accepted: ' + k, r.reason); }
// faces that are not strictly convex simple polygons, and vertex-count limits
const reg = n => Array.from({ length: n }, (_, i) => ({ x: 200 + 150 * Math.cos(i * 2 * Math.PI / n), y: 200 + 150 * Math.sin(i * 2 * Math.PI / n) }));
const faces = { 'concave': [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 50, y: 20 }, { x: 100, y: 100 }, { x: 0, y: 100 }], 'bow-tie': [{ x: 0, y: 0 }, { x: 100, y: 100 }, { x: 100, y: 0 }, { x: 0, y: 100 }], 'pentagram': [0, 2, 4, 1, 3].map(i => reg(5)[i]),
  'collinear vertex': [{ x: 0, y: 0 }, { x: 50, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }], 'duplicate vertex': [{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }], '2 points': [{ x: 0, y: 0 }, { x: 1, y: 1 }], '33 vertices': reg(33), 'zero area': [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 2, y: 2 }], 'not an array': 'square', 'NaN vertex': [{ x: 0, y: 0 }, { x: NaN, y: 0 }, { x: 1, y: 1 }], 'doubly wound square': [...sq, ...sq] };
for (const [k, f] of Object.entries(faces)) { let v; try { v = G.validConvex(f); } catch (e) { fail('validConvex threw: ' + k, String(e)); continue; } table['face ' + k] = v; if (v) fail('invalid face accepted: ' + k, 0); let r; try { r = G.splitFace(f, { x: -1000, y: 50 }, { x: 1000, y: 51 }); } catch (e) { fail('splitFace threw on invalid face: ' + k, String(e)); continue; } if (r.ok) fail('split of invalid face: ' + k, 0); }
for (const n of [3, 4, 5, 16, 31, 32]) { table['regular ' + n] = G.validConvex(reg(n)) && G.validConvex(reg(n).reverse()); if (!table['regular ' + n]) fail('regular polygon rejected', n); }
for (const k of Object.keys(G.FACES)) if (!G.validConvex(G.FACES[k])) fail('preset invalid', k);
// scale sensitivity (absolute epsilons): the same square at different sizes
for (const k of [1e-4, 1e-3, 1e-2, 1, 1e3]) { const f = sq.map(p => ({ x: p.x * k, y: p.y * k })); table['square x' + k] = G.validConvex(f) ? (G.splitFace(f, { x: 200 * k, y: 0 }, { x: 200 * k, y: 400 * k }).ok ? 'valid, splits' : 'valid, no split') : 'rejected as invalid'; }
// foldPreview argument checks
const okSplit = G.splitFace(sq, { x: 200, y: 20 }, { x: 200, y: 380 });
for (const [k, args] of Object.entries({ 'angle -1': [okSplit, -1, 1], 'angle 181': [okSplit, 181, 1], 'angle NaN': [okSplit, NaN, 1], 'angle "90"': [okSplit, '90', 1], 'side 0': [okSplit, 90, 0], 'side 2': [okSplit, 90, 2], 'failed split': [{ ok: false }, 90, 1], 'null split': [null, 90, 1] })) { let r; try { r = G.foldPreview(...args); } catch (e) { fail('foldPreview threw: ' + k, String(e)); continue; } if (r !== null) fail('foldPreview accepted: ' + k, 0); }
console.log(JSON.stringify({ iterations: 60000, validSplitsChecked: splits, outcomes: count, failures: R, table }, null, 1));
