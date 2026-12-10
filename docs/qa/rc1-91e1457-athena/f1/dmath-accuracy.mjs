import { sin, cos, atan, atan2, hypot, fingerprint } from '../../../../games/jeomjeom/src/v2/dmath.js';
const f = new Float64Array(1), u = new BigInt64Array(f.buffer);
const bits = v => { f[0] = v; return u[0]; };
const ulps = (a, b) => { if (a === b) return 0; if ((a < 0) !== (b < 0)) return Math.abs(a - b) < 1e-300 ? 0 : 1e9; const d = bits(Math.abs(a)) - bits(Math.abs(b)); return Number(d < 0n ? -d : d); };
let s = 99; const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
const worst = { sin: 0, cos: 0, atan: 0, atan2: 0, hypot: 0, sinBig: 0, cosBig: 0 }, hist = {};
for (let i = 0; i < 2e6; i++) {
  const x = (rnd() - 0.5) * 4000, y = (rnd() - 0.5) * 4000, sm = (rnd() - 0.5) * 20, big = (rnd() - 0.5) * 2e6;
  worst.sin = Math.max(worst.sin, ulps(sin(sm), Math.sin(sm)), ulps(sin(x), Math.sin(x)));
  worst.cos = Math.max(worst.cos, ulps(cos(sm), Math.cos(sm)), ulps(cos(x), Math.cos(x)));
  worst.sinBig = Math.max(worst.sinBig, ulps(sin(big), Math.sin(big))); worst.cosBig = Math.max(worst.cosBig, ulps(cos(big), Math.cos(big)));
  worst.atan = Math.max(worst.atan, ulps(atan(sm), Math.atan(sm)), ulps(atan(x), Math.atan(x)));
  worst.atan2 = Math.max(worst.atan2, ulps(atan2(y, x), Math.atan2(y, x)));
  worst.hypot = Math.max(worst.hypot, ulps(hypot(x, y), Math.hypot(x, y)));
  const k = ulps(sin(sm), Math.sin(sm)); hist[k] = (hist[k] || 0) + 1;
}
console.log('worst difference from Math.* in units in the last place:', worst, 'sin hist', hist);
const sp = [[0,1],[0,-1],[-0,1],[-0,-1],[1,0],[-1,0],[0,0],[-0,-0],[0,-0],[-0,0],[Infinity,1],[-Infinity,1],[1,Infinity],[1,-Infinity],[Infinity,Infinity],[-Infinity,-Infinity],[Infinity,-Infinity],[1e-300,1e300],[1e300,1e-300],[1e300,-1e-300],[-1e-300,-1e300],[NaN,1],[1,NaN],[1,1],[-1,-1],[3,-4]];
let bad = 0; for (const [y, x] of sp) { const a = atan2(y, x), b = Math.atan2(y, x); if (!(Object.is(a, b) || ulps(a, b) <= 1)) { bad++; console.log('atan2', y, x, a, b); } }
for (const v of [0, -0, NaN, Infinity, -Infinity, 1e-320, 1e-10, Math.PI, Math.PI / 2, Math.PI / 4, 1e22, 0.5, 1, 2.5, 1e-9, 1e20, -1e20, 0.4375, 0.6875, 1.1875, 2.4375]) {
  for (const [n, d, m] of [['sin', sin, Math.sin], ['cos', cos, Math.cos], ['atan', atan, Math.atan]]) { const a = d(v), b = m(v); if (!(Object.is(a, b) || ulps(a, b) <= 1) && Math.abs(v) < 1e6) { bad++; console.log(n, v, a, b); } }
}
console.log('special-case mismatches:', bad, '| sin(2.5)', sin(2.5), 'Math', Math.sin(2.5), '| fingerprint', fingerprint(), process.version);
const t0 = performance.now(); let acc = 0; for (let i = 0; i < 5e6; i++) acc += sin(i * 0.001) + cos(i * 0.002); const t1 = performance.now(); for (let i = 0; i < 5e6; i++) acc += Math.sin(i * 0.001) + Math.cos(i * 0.002); const t2 = performance.now();
console.log('10M calls: ours', (t1 - t0).toFixed(0), 'ms, Math', (t2 - t1).toFixed(0), 'ms');
