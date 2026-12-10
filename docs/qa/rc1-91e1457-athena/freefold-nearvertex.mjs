// Creases aimed at vertices and edges with offsets from 0 to 1e-3: the band where epsilon rules decide.
const G = await import(process.argv[2] + '/games/jeomjeom/src/freefold/geometry.js');
const area = p => Math.abs(p.reduce((a, q, i) => { const r = p[(i + 1) % p.length]; return a + q.x * r.y - r.x * q.y; }, 0)) / 2;
const reg = (n, r = 150, cx = 200, cy = 200) => Array.from({ length: n }, (_, i) => ({ x: cx + r * Math.cos(i * 2 * Math.PI / n + 0.3), y: cy + r * Math.sin(i * 2 * Math.PI / n + 0.3) }));
const out = { cases: 0, ok: 0, rejected: {}, problems: [] };
for (const shift of [0, 5e5]) for (const n of [3, 4, 5, 6, 7, 12, 32]) {
  const poly = reg(n, 150, 200 + shift, 200 - shift), tot = area(poly);
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    if (i === j) continue;
    for (const e1 of [0, 1e-9, 5e-8, 1e-7, 2e-7, 9e-7, 1e-6, 1e-5, 1e-3, -1e-9, -1e-7, -1e-6, -1e-3]) for (const e2 of [0, 1e-7, -1e-7, 1e-6, -1e-3]) {
      const p = poly[i], q = poly[j], dx = q.x - p.x, dy = q.y - p.y, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
      const a = { x: p.x - dx * 2 + nx * e1, y: p.y - dy * 2 + ny * e1 }, b = { x: q.x + dx * 2 + nx * e2, y: q.y + dy * 2 + ny * e2 };
      out.cases++;
      let r; try { r = G.splitFace(poly, a, b); } catch (e) { out.problems.push(['threw', n, i, j, e1, e2, String(e)]); continue; }
      if (!r.ok) { out.rejected[r.reason] = (out.rejected[r.reason] || 0) + 1; continue; }
      out.ok++;
      const ap = area(r.positive), an = area(r.negative), tol = shift ? 1e-3 : 1e-6;
      if (Math.abs(ap + an - tot) > tol * tot / 1e3 + 1e-6) out.problems.push(['area', n, i, j, e1, e2, ap + an - tot]);
      if (Math.min(ap, an) < tot * 0.005 - 1e-6) out.problems.push(['sliver', n, i, j, e1, e2, Math.min(ap, an) / tot]);
      const hl = Math.hypot(r.axis.a.x - r.axis.b.x, r.axis.a.y - r.axis.b.y);
      if (!(hl > 1)) out.problems.push(['hinge length', n, i, j, e1, e2, hl]);
      for (const part of [r.positive, r.negative]) for (let k = 0; k < part.length; k++) { const u = part[k], v = part[(k + 1) % part.length]; if (Math.hypot(u.x - v.x, u.y - v.y) < 1e-9) out.problems.push(['duplicate vertex in part', n, i, j, e1, e2]); }
      const f = G.foldPreview(r, 180, 1); if (!f || !f.moving.every(m => Number.isFinite(m.x + m.y + m.z))) out.problems.push(['fold', n, i, j]);
    }
  }
}
out.problemCount = out.problems.length; out.problems = out.problems.slice(0, 12);
console.log(JSON.stringify(out));
