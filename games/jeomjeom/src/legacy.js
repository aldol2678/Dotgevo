import { dominantShapeFromCounts, shapeClass } from './shape.js';
import { PALETTE, getElementHex, clamp } from './rng.js';

export const PLATFORM_LIMIT = 4;
export const PLATFORM_RISE = 0.45;

export function makeFaceHistory() {
  return { shapes: { triangle: 0, square: 0, poly: 0 }, purifiedFaces: [] };
}

export function recordFace(history, face) {
  history.shapes[shapeClass(face.vertices)]++;
  if (face.purified !== true) return;
  history.purifiedFaces.push(face);
  history.purifiedFaces.sort((a, b) => b.areaPx2 - a.areaPx2 || b.closedAtMs - a.closedAtMs);
  if (history.purifiedFaces.length > PLATFORM_LIMIT) history.purifiedFaces.pop();
}

export function readLegacy(game) {
  if (game.balance.legacy?.LEGACY_ENABLED === false) return null;
  const { shapes, purifiedFaces } = game.faceHistory;
  const dominantShape = dominantShapeFromCounts(shapes);
  const purifiedCount = clamp(game.purifiedCount || 0, 0, 8);
  const style0D = game.style0D;
  const style1D = game.style1D;
  const first = style0D === 'blade' ? 'Swift Blade' : 'Coiled Whip';
  const second = style1D === 'spike'
    ? (purifiedCount ? 'Ink Purifier' : 'Thorn Hunter')
    : (purifiedCount ? 'Ward Keeper' : 'Layered Ward');
  const last = { triangle: 'Air Wing', square: 'Bulwark', poly: 'Crane' }[dominantShape];
  return {
    style0D, style1D, purifiedCount, dominantShape,
    lineageTitle: `${first} → ${second} → ${last}`,
    // These can be smaller than all twelve attack parts. Keep their source coordinates.
    purifiedFaces: purifiedFaces.map(({ id, pos, elementColor, areaPx2, outline }) => ({
      id, pos: { ...pos }, elementColor, areaPx2, outline: outline.map(pt => [...pt]),
    })),
  };
}

export function validLegacy(legacy) {
  return !!legacy && ['blade', 'whip'].includes(legacy.style0D) &&
    ['spike', 'ward'].includes(legacy.style1D) && ['triangle', 'square', 'poly'].includes(legacy.dominantShape) &&
    Number.isInteger(legacy.purifiedCount) && legacy.purifiedCount >= 0 && legacy.purifiedCount <= 8 &&
    typeof legacy.lineageTitle === 'string' && legacy.lineageTitle.length > 0 && legacy.lineageTitle.length <= 40;
}

export function readResultLegacy(game) {
  if (game.lastHandoffState) {
    return validLegacy(game.lastHandoffState.legacy) ? game.lastHandoffState.legacy : null;
  }
  return game.reachedDimension === '2D' ? readLegacy(game) : null;
}

export function terrainFaces(state) {
  if (!validLegacy(state?.legacy)) return [];
  const faces = Array.isArray(state.legacy.purifiedFaces) ? state.legacy.purifiedFaces :
    state.collectedFaces?.filter(f => f.purified);
  if (!Array.isArray(faces)) return [];
  return faces.filter(f => f && Number.isFinite(f.pos?.x) && Number.isFinite(f.pos?.y))
    .sort((a, b) => b.areaPx2 - a.areaPx2).slice(0, PLATFORM_LIMIT);
}

/** Map the source paper to its final three horizontal/vertical panels. A stamp stays on
 * its crease; the landing for a vertical face sits on the floor on the near side. */
export function placePlatform(face, stage, widthMultiplier = 1) {
  const { U, H, Xc, cliffH, halfW, halfD, xMax } = stage;
  const pageX = face.pos.x * U - halfW;
  const onFloor = pageX <= Xc;
  const onRiser = !onFloor && pageX < Xc + cliffH;
  const onPlateau = !onFloor && !onRiser;
  const minX = onPlateau ? Xc : -halfW;
  const maxX = onPlateau ? xMax : Xc;
  const size = clamp(Math.sqrt(face.areaPx2 || 4000) * U * 0.65, 0.64, 1.15);
  const halfX = size / 2;
  const sourceX = onPlateau ? pageX - cliffH : pageX;
  const x = clamp(sourceX, minX + halfX, maxX - halfX);
  const z = clamp((face.pos.y - H / 2) * U, -halfD + halfX, halfD - halfX);
  const halfZ = Math.min(halfX * widthMultiplier, halfD - Math.abs(z));
  const base = onPlateau ? cliffH : 0;
  return { id: face.id, color: face.elementColor || 'none', px: face.pos.x, py: face.pos.y,
    x, z, x0: x - halfX, x1: x + halfX, z0: z - halfZ, z1: z + halfZ,
    base, top: base + PLATFORM_RISE, onRiser };
}

/** The same ink seal appears on the lifted sheet and on every archive rendering. */
export function drawPurifiedStamp(ctx, face, highlight = false, strokeColor) {
  if (!Number.isFinite(face.pos?.x) || !Number.isFinite(face.pos?.y)) return;
  ctx.save();
  ctx.translate(face.pos.x, face.pos.y);
  ctx.strokeStyle = strokeColor ?? (face.elementColor === 'none' ? PALETTE.pencil : getElementHex(face.elementColor));
  ctx.lineWidth = highlight ? 4 : 2.5;
  const r = highlight ? 13 : 10;
  ctx.beginPath();
  ctx.moveTo(0, -r); ctx.lineTo(r, 0); ctx.lineTo(0, r); ctx.lineTo(-r, 0);
  ctx.closePath();
  ctx.moveTo(-r / 2, 0); ctx.lineTo(0, r / 3); ctx.lineTo(r / 2, -r / 3);
  ctx.stroke();
  ctx.restore();
}
