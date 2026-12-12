import { stencilView } from './stencil.js';

export function drawStencil(c, cam, g, reduced) {
  const v = stencilView(g);
  if (!v?.stencil) return;
  const s = v.stencil, imported = v.state === 'imported', caught = v.state === 'caught';
  const points = s.loop.map(({ x, y }) => cam.project(x, y));
  c.save();
  const duration = imported ? g.T.STENCIL.IMPORT_S : caught ? g.T.STENCIL.HOLD : g.T.STENCIL.LIFE;
  const remaining = Math.max(0, duration - v.age);
  c.globalAlpha = reduced ? 0.85 : Math.min(1, remaining / 0.34);
  c.beginPath();
  points.forEach(({ x, y }, i) => i ? c.lineTo(x, y) : c.moveTo(x, y));
  c.closePath();
  c.fillStyle = caught ? '#ffbd7338' : imported ? '#8ed7ff17' : '#2d81e024';
  c.fill();
  c.lineWidth = 4;
  c.strokeStyle = imported ? '#182437' : '#fff9ec';
  c.stroke();
  c.setLineDash(caught ? [] : [6, 5]);
  c.lineDashOffset = reduced ? 0 : -v.age * 17;
  c.lineWidth = 2;
  c.strokeStyle = caught ? '#e8812d' : imported ? '#92e9ff' : '#245087';
  c.stroke();
  c.setLineDash([]);
  // A short selection gesture on the first edit, and again at import. Never a hazard or hitbox.
  if (!reduced && (imported || (s.first && !caught)) && v.age < 0.8) {
    const a = cam.project(s.x, s.y), k = Math.max(0, 1 - v.age / 0.55);
    const x = a.x + 3 + 36 * k, y = a.y - 9 - 22 * k;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x, y + 20); c.lineTo(x + 6, y + 14);
    c.lineTo(x + 13, y + 14); c.closePath();
    c.fillStyle = '#fff9ec'; c.strokeStyle = '#151f30'; c.lineWidth = 2;
    c.fill(); c.stroke();
  }
  c.restore();
}
