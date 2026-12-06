export const ELEMENT_LIST = ['ink', 'vermilion', 'cobalt', 'ochre'];

export const PALETTE = {
  paper: '#F4EFE4',
  paperShade: '#E4DCC8',
  ink: '#141414',
  pencil: '#8C8678',
  vermilion: '#E4451F',
  cobalt: '#2A5DB0',
  ochre: '#C8912B',
};

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function generateRunId() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let out = '';
  for (let i = 0; i < 16; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

export function pickDropColor(rand, mix) {
  const r = rand();
  let acc = mix.ink;
  if (r < acc) return 'ink';
  acc += mix.vermilion;
  if (r < acc) return 'vermilion';
  acc += mix.cobalt;
  if (r < acc) return 'cobalt';
  return 'ochre';
}

export function getElementHex(el) {
  return PALETTE[el] || PALETTE.ink;
}

/**
 * Draw a colorblind-safe ink drop:
 * ink = circle, vermilion = triangle, cobalt = square, ochre = 4-pt star
 */
export function drawDropShape(ctx, x, y, r, colorKey, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = getElementHex(colorKey);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1;

  if (colorKey === 'ink') {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  } else if (colorKey === 'vermilion') {
    ctx.beginPath();
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
      const px = x + Math.cos(a) * (r * 1.25);
      const py = y + Math.sin(a) * (r * 1.25);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  } else if (colorKey === 'cobalt') {
    const s = r * 1.65;
    ctx.fillRect(x - s / 2, y - s / 2, s, s);
    ctx.strokeRect(x - s / 2, y - s / 2, s, s);
  } else if (colorKey === 'ochre') {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rad = i % 2 === 0 ? r * 1.45 : r * 0.55;
      const px = x + Math.cos(a) * rad;
      const py = y + Math.sin(a) * rad;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Subtle hand-drawn wobble line (never mathematically sterile).
 */
export function drawWobbleLine(ctx, x1, y1, x2, y2, seed = 1, amp = 1.1) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  const segs = Math.max(2, Math.min(18, Math.floor(len / 28)));
  const nx = len > 0.001 ? -dy / len : 0;
  const ny = len > 0.001 ? dx / len : 0;
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  for (let i = 1; i < segs; i++) {
    const t = i / segs;
    const wob = Math.sin(seed * 13.7 + i * 4.3) * amp;
    ctx.lineTo(x1 + dx * t + nx * wob, y1 + dy * t + ny * wob);
  }
  ctx.lineTo(x2, y2);
  ctx.stroke();
}

/**
 * Draw off-white paper fiber texture onto a cached offscreen canvas once.
 */
export function createPaperTextureCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, w, h);

  const rand = mulberry32(20261206);
  // Subtle paper fibers
  ctx.strokeStyle = 'rgba(140, 134, 120, 0.07)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 420; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 6 + rand() * 18;
    const a = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }
  // Soft corner vignette (warm paper shade, not dark neon)
  const g = ctx.createRadialGradient(w / 2, h / 2, h * 0.35, w / 2, h / 2, w * 0.68);
  g.addColorStop(0, 'rgba(228, 220, 200, 0)');
  g.addColorStop(1, 'rgba(228, 220, 200, 0.45)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  return c;
}

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function formatTime(ms) {
  const totalSec = Math.max(0, ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = Math.floor(totalSec % 60);
  const cs = Math.floor((totalSec * 100) % 100);
  return `${m}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}
