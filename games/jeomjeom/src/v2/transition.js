// The torn document stays on top at the edges. Type liquefies into paint,
// then those same pigments rise from the canvas into a field of blocks.
import { COPY } from './copy.js';
const pigments = ['#ff562c', '#3359ef', '#f5b732', '#23bb98'];
const ramp = (x) => Math.max(0, Math.min(1, x));
function ease(t) {
  const x = ramp(t);
  return x * x * (3 - 2 * x);
}
function pool(c, x, y, r, ratio = 1) {
  c.beginPath();
  c.ellipse(x, y, r, r * ratio, 0, 0, 2 * Math.PI);
  c.fill();
}

function paintLetters(c, r, t) {
  const word = Array.from(r.word || COPY.starterLine).filter((a) => a.trim());
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.font = '900 32px monospace';
  for (let i = 0; i < 28; i++) {
    const a = (i * Math.PI) / 14,
      spread = ease((t - 0.08) / 0.54);
    const u = ease((t - 0.39 - (i % 4) * 0.038) / 0.23);
    const radius = 1 + 0.14 * Math.sin(i * 19);
    const x = r.x + (640 + 350 * Math.cos(a) * radius - r.x) * spread;
    const y = r.y + (360 + 202 * Math.sin(a) * radius - r.y) * spread - Math.sin(spread * Math.PI) * 90;
    c.save();
    c.translate(x, y);
    c.rotate(a + 0.3 * (1 - spread));
    c.globalAlpha = ease(t / 0.18) * (1 - u);
    c.fillStyle = '#1b2230';
    c.fillText(word[i % word.length], 0, 0);
    c.globalAlpha = u;
    c.fillStyle = pigments[i % 4];
    const f = ease((t - 0.62 - (i % 3) * 0.05) / 0.21);
    pool(c, 0, 0, 10 * u + f * (9 + (i % 4) * 4), 1 - f * 0.3);
    if (f > 0) {
      c.beginPath();
      c.moveTo(0, -8);
      c.quadraticCurveTo(39 * f, 12, 100 * f, 4);
      c.quadraticCurveTo(51 * f, 21, 0, 9);
      c.fill();
      pool(c, 121 * f, 6, 5 * f);
      pool(c, 46 * f, -26 * f, 7 * f);
    }
    c.restore();
  }
}

function face(c, color, x, y, dx, dy, h) {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(x + dx, y + dy);
  c.lineTo(x + dx, y + dy - h);
  c.lineTo(x, y - h);
  c.closePath();
  c.fill();
}

function relief(c, t) {
  // Diagonals run from back to front. The top screen area is for the folded loop.
  for (let row = 0; row < 5; row++)
    for (let col = -8; col <= 8; col++) {
      const x = 640 + col * 82 + (row % 2) * 41,
        y = 515 + row * 42 + Math.abs(col) * 8;
      const i = row * 17 + col + 8;
      const u = ease((t - 0.26 - Math.abs(col) * 0.038 - row * 0.023) / 0.28);
      const h = u * (36 + Math.abs(col) * 18 + 28 * Math.sin(i * 5));
      c.fillStyle = pigments[i % 4];
      if (u < 1) pool(c, x, y, 36 * (1 - u), 0.54);
      if (!u) continue;
      const half = 39 * u;
      face(c, pigments[i % 4], x, y + half / 2, -half, -half / 2, h);
      face(c, '#12182b55', x, y + half / 2, -half, -half / 2, h);
      face(c, pigments[i % 4], x, y + half / 2, half, -half / 2, h);
      face(c, '#14183899', x, y + half / 2, half, -half / 2, h);
      c.beginPath();
      c.moveTo(x - half, y - h);
      c.lineTo(x, y - h - half / 2);
      c.lineTo(x + half, y - h);
      c.lineTo(x, y - h + half / 2);
      c.closePath();
      c.fillStyle = pigments[i % 4];
      c.fill();
      c.fillStyle = '#ffffff30';
      c.fill();
    }
}

export function transitionArt(c, r, t, still) {
  c.save();
  const k = still ? 0.87 : t;
  if (r.to === 'paint') paintLetters(c, r, k);
  else relief(c, k);
  c.restore();
}
