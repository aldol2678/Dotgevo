import { PALETTE, clamp } from './rng.js';

/**
 * The whole control scheme, in the words the player sees. Three inputs are taught; everything else is a
 * selection (colour, tool slot) that appears only once it can be used.
 */
export const KEY = {
  move: ['WASD'],
  burst: ['Space'],
  ink: ['Click', 'F'],
  color: ['Scroll', 'E'],
  tools: ['1', '2', '3'],
};

/** One entry of the key legend: which caps, what they do now, and whether the player has used it yet. */
export function legendKey(keys, label, { fresh = false, off = false } = {}) {
  return { keys, label, fresh, off };
}

/**
 * A small paper tag with key caps, centred on (cx, cy) in logical screen px and kept inside the playfield.
 * `keys` is a list of cap labels (or null for a plain label); `t` drives the cap dipping like a pressed key.
 */
export function drawKeyTag(ctx, cx, cy, keys, text, alpha, t, W, H) {
  const caps = keys || [];
  ctx.save();
  ctx.globalAlpha = clamp(alpha, 0, 1);
  ctx.textBaseline = 'middle';
  ctx.font = '700 13px ui-monospace, monospace';
  const capW = caps.map(key => Math.max(24, ctx.measureText(key).width + 14));
  const capsW = capW.reduce((sum, w) => sum + w, 0) + Math.max(0, caps.length - 1) * 4;
  ctx.font = '700 14px system-ui, sans-serif';
  const textW = ctx.measureText(text).width;
  const w = 10 + capsW + (caps.length ? 8 : 0) + textW + 12;
  const h = 30;
  const x = clamp(cx - w / 2, 8, W - w - 8);
  const y = clamp(cy - h / 2, 8, H - h - 40);
  ctx.fillStyle = 'rgba(26, 26, 26, 0.22)';
  ctx.fillRect(x + 2, y + 3, w, h);
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = PALETTE.ink;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);
  let tx = x + 10;
  const down = (t * 1.6) % 1 > 0.72;
  caps.forEach((key, i) => {
    const ky = y + 4 + (down ? 2 : 0);
    ctx.fillStyle = PALETTE.ink;
    ctx.fillRect(tx, ky + 2, capW[i], 22 - (down ? 2 : 0));
    ctx.fillStyle = down ? PALETTE.vermilion : PALETTE.paper;
    ctx.fillRect(tx + 1.5, ky + 1.5, capW[i] - 3, 17);
    ctx.fillStyle = down ? PALETTE.paper : PALETTE.ink;
    ctx.font = '700 13px ui-monospace, monospace';
    ctx.textAlign = 'center';
    ctx.fillText(key, tx + capW[i] / 2, ky + 10.5);
    tx += capW[i] + 4;
  });
  if (caps.length) tx += 4;
  ctx.fillStyle = PALETTE.ink;
  ctx.font = '700 14px system-ui, sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(text, tx, y + h / 2 + 1);
  ctx.restore();
}
