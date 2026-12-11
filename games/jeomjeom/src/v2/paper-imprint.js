// A PAINT cut becomes a visual keepsake in VIEWPORT. Its geometry never enters the game board.
import { paperBitmap } from '../paper-assets.js';

/** Keep the actual path, centered and scaled to fit a unit square. */
export function makePaperImprint(loop, enemies) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const { x, y } of loop) {
    minX = Math.min(minX, x); minY = Math.min(minY, y);
    maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
  }
  const size = Math.max(maxX - minX, maxY - minY);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  return { enemies, outline: loop.map(({ x, y }) => ({ x: (x - cx) / size, y: (y - cy) / size })) };
}

function path(ctx, outline) {
  ctx.beginPath();
  ctx.moveTo(outline[0].x, outline[0].y);
  for (let i = 1; i < outline.length; i++) ctx.lineTo(outline[i].x, outline[i].y);
  ctx.closePath();
}

function half(ctx, outline, from, width, color, texture) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(from, -0.6, width, 1.2);
  ctx.clip();
  path(ctx, outline);
  ctx.fillStyle = color;
  ctx.fill('evenodd');
  if (texture) {
    ctx.save();
    ctx.clip('evenodd');
    ctx.globalAlpha *= 0.25;
    paperBitmap(ctx, 'paper-quiet.webp', -0.5, -0.5, 1, 1);
    ctx.restore();
  }
  ctx.stroke();
  ctx.restore();
}

/** One half stays on the page while the other tilts upward about the crease. */
export function drawFoldedPaper(ctx, imprint, x, y, size, fold, { texture = false } = {}) {
  const angle = fold * Math.PI * 0.34;
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.rotate(-0.09 * fold);
  ctx.strokeStyle = '#734F36';
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(0.016, 1.25 / size);
  half(ctx, imprint.outline, -0.6, 0.6, '#F6E8C8', texture);
  ctx.save();
  ctx.transform(Math.cos(angle), -0.42 * Math.sin(angle), 0, 1, 0, 0);
  half(ctx, imprint.outline, 0, 0.6, fold > 0.15 ? '#DAC196' : '#F6E8C8', texture);
  ctx.restore();
  if (fold > 0.15) {
    ctx.save();
    path(ctx, imprint.outline);
    ctx.clip('evenodd');
    ctx.strokeStyle = '#9B704F';
    ctx.beginPath();
    ctx.moveTo(0, -0.5);
    ctx.lineTo(0, 0.5);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

export function drawPaperTrace(ctx, imprint, x, y, size) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size, size);
  ctx.strokeStyle = 'rgba(70, 61, 47, 0.7)';
  ctx.fillStyle = 'rgba(116, 98, 66, 0.08)';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 1.75 / size;
  path(ctx, imprint.outline);
  ctx.fill('evenodd');
  ctx.stroke();
  ctx.restore();
}
