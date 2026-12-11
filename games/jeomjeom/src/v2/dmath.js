// Trig for the simulation that gives the same bits in every JavaScript engine.
//
// Math.sin, Math.cos, Math.atan2 and Math.hypot are only "approximately" specified, so two engines may differ
// in the last digit (Node 22: Math.sin(2.5) = 0.5984721441039564, Chromium 158: ...565). A fight amplifies that
// until the same seed plays out differently. Everything here uses only + - * / and Math.sqrt, which IEEE 754
// pins down exactly, so the same seed and the same input give the same run everywhere.
//
// The simulation (core, windows, lasso, bot) must use these. Drawing code may keep using Math.*.
// The polynomials are the fdlibm ones; results are within a few units in the last place of Math.* for
// |x| < 1e6 and stay repeatable (only less accurate) beyond that.

const INV_PIO2 = 6.36619772367581382433e-01;
const PIO2_1 = 1.57079632673412561417e+00, PIO2_1T = 6.07710050650619224932e-11;
const PIO2_2 = 6.07710050630396597660e-11, PIO2_2T = 2.02226624879595063154e-21;

const S1 = -1.66666666666666324348e-01, S2 = 8.33333333332248946124e-03, S3 = -1.98412698298579493134e-04;
const S4 = 2.75573137070700676789e-06, S5 = -2.50507602534068634195e-08, S6 = 1.58969099521155010221e-10;
const C1 = 4.16666666666666019037e-02, C2 = -1.38888888888741095749e-03, C3 = 2.48015872894767294178e-05;
const C4 = -2.75573143513906633035e-07, C5 = 2.08757232129817482790e-09, C6 = -1.13596475577881948265e-11;

/** sin(x + y) for |x| <= pi/4, y the tail of x. */
function kSin(x, y) {
  const z = x * x, v = z * x, r = S2 + z * (S3 + z * (S4 + z * (S5 + z * S6)));
  return x - ((z * (0.5 * y - v * r) - y) - v * S1);
}

/** cos(x + y) for |x| <= pi/4, y the tail of x. */
function kCos(x, y) {
  const z = x * x, w = z * z;
  const r = z * (C1 + z * (C2 + z * C3)) + (w * w) * (C4 + z * (C5 + z * C6));
  const hz = 0.5 * z, a = 1 - hz;
  return a + (((1 - a) - hz) + (z * r - x * y));
}

// x = n * pi/2 + (lo + tail), |lo| <= pi/4. The quadrant and the two parts are left in these three.
let quad = 0, lo = 0, tail = 0;
function reduce(x) {
  const n = Math.round(x * INV_PIO2);
  let r = x - n * PIO2_1, w = n * PIO2_2;
  const t = r;
  r = t - w;
  w = n * PIO2_2T - ((t - r) - w);
  lo = r - w;
  tail = (r - lo) - w;
  quad = ((n % 4) + 4) % 4;
}

export function sin(x) {
  if (!Number.isFinite(x)) return NaN;
  if (x === 0) return x;
  reduce(x);
  return quad === 0 ? kSin(lo, tail) : quad === 1 ? kCos(lo, tail) : quad === 2 ? -kSin(lo, tail) : -kCos(lo, tail);
}

export function cos(x) {
  if (!Number.isFinite(x)) return NaN;
  reduce(x);
  return quad === 0 ? kCos(lo, tail) : quad === 1 ? -kSin(lo, tail) : quad === 2 ? -kCos(lo, tail) : kSin(lo, tail);
}

const ATAN_HI = [4.63647609000806093515e-01, 7.85398163397448278999e-01, 9.82793723247329054082e-01, 1.57079632679489655800e+00];
const ATAN_LO = [2.26987774529616870924e-17, 3.06161699786838301793e-17, 1.39033110312309984516e-17, 6.12323399573676603587e-17];
const AT = [
  3.33333333333329318027e-01, -1.99999999998764832476e-01, 1.42857142725034663711e-01, -1.11111104054623557880e-01,
  9.09088713343650656196e-02, -7.69187620504482999495e-02, 6.66107313738753120669e-02, -5.83357013379057348645e-02,
  4.97687799461593236017e-02, -3.65315727442169155270e-02, 1.62858201153657823623e-02,
];
const TWO_66 = 73786976294838206464, TWO_M29 = 1.862645149230957e-9, TWO_60 = 1152921504606846976;

export function atan(x) {
  if (x !== x) return NaN;
  const neg = x < 0;
  let a = neg ? -x : x, id = -1;
  if (a >= TWO_66) return neg ? -(ATAN_HI[3] + ATAN_LO[3]) : ATAN_HI[3] + ATAN_LO[3];
  if (a < 0.4375) {
    if (a < TWO_M29) return x;
  } else if (a < 1.1875) {
    if (a < 0.6875) { id = 0; a = (2 * a - 1) / (2 + a); } else { id = 1; a = (a - 1) / (a + 1); }
  } else if (a < 2.4375) { id = 2; a = (a - 1.5) / (1 + 1.5 * a); } else { id = 3; a = -1 / a; }
  const z = a * a, w = z * z;
  const s1 = z * (AT[0] + w * (AT[2] + w * (AT[4] + w * (AT[6] + w * (AT[8] + w * AT[10])))));
  const s2 = w * (AT[1] + w * (AT[3] + w * (AT[5] + w * (AT[7] + w * AT[9]))));
  if (id < 0) { const r = a - a * (s1 + s2); return neg ? -r : r; }
  const r = ATAN_HI[id] - ((a * (s1 + s2) - ATAN_LO[id]) - a);
  return neg ? -r : r;
}

const PI_HI = 3.1415926535897931160e+00, PI_LO = 1.2246467991473531772e-16;
const HALF_PI = ATAN_HI[3] + ATAN_LO[3];

export function atan2(y, x) {
  if (x !== x || y !== y) return NaN;
  const yNeg = y < 0 || Object.is(y, -0), xNeg = x < 0 || Object.is(x, -0);
  if (y === 0) return xNeg ? (yNeg ? -PI_HI : PI_HI) : y;
  if (x === 0) return yNeg ? -HALF_PI : HALF_PI;
  const xInf = x === Infinity || x === -Infinity, yInf = y === Infinity || y === -Infinity;
  if (xInf) {
    const z = yInf ? (xNeg ? 3 * HALF_PI / 2 : HALF_PI / 2) : (xNeg ? PI_HI : 0);
    return yNeg ? -z : z;
  }
  if (yInf) return yNeg ? -HALF_PI : HALF_PI;
  const q = y / x, aq = q < 0 ? -q : q;
  const z = aq > TWO_60 ? HALF_PI : (xNeg && aq < 1 / TWO_60) ? 0 : atan(aq);
  if (!xNeg) return yNeg ? -z : z;
  return yNeg ? (z - PI_LO) - PI_HI : PI_HI - (z - PI_LO);
}

/** Length of (x, y). Plain sqrt of the squares: exact enough at arena scale, and the same everywhere. */
export function hypot(x, y) {
  return Math.sqrt(x * x + y * y);
}

/**
 * One number that changes if any result here changes by a single bit. Two engines that print the same
 * fingerprint agree on every value in the sweep (about 40,000 calls across the ranges the game uses).
 */
export function fingerprint() {
  const f = new Float64Array(1), b = new Uint8Array(f.buffer);
  let h = 0x811c9dc5, n = 0;
  const eat = v => { f[0] = v; for (let i = 0; i < 8; i++) h = Math.imul(h ^ b[i], 0x01000193); n++; };
  for (let i = -4000; i <= 4000; i++) {
    const x = i / 97, big = i * 13.37, tiny = i / 1048576;
    eat(sin(x)); eat(cos(x)); eat(sin(big)); eat(cos(big)); eat(sin(tiny)); eat(atan(x)); eat(atan(big));
  }
  for (let i = -60; i <= 60; i++) for (let j = -60; j <= 60; j++) {
    const y = i * 7.25, x = j * 11.5;
    eat(atan2(y, x)); eat(hypot(x, y));
  }
  return (h >>> 0).toString(16).padStart(8, '0') + '-' + n;
}
