// Presentation only: reuse the accepted loop's displayed outline, never the overlap mask.
export function makeFaceInk(points, loop, first) {
  const start = loop[0];
  const end = loop[loop.length - 1];
  const x = (start.x + end.x) / 2;
  const y = (start.y + end.y) / 2;
  const extent = points.reduce((r, p) => Math.max(r, Math.hypot(p.x - x, p.y - y)), 1);
  return { x, y, extent, duration: first ? 0.52 : 0.23, first };
}

export function faceInkFrame(ink, age, uncolored, reduced) {
  if (!ink || age >= ink.duration) return null;
  const p = Math.max(0, age / ink.duration);
  const progress = 1 - (1 - p) ** 1.65;
  return {
    base: uncolored || reduced ? 1 : 0.22 + 0.78 * progress,
    radius: uncolored || reduced ? 0 : ink.extent * (0.15 + 1.08 * progress),
    accent: (1 - p) * (ink.first ? 0.45 : 0.27),
    edge: 1 - p,
  };
}
