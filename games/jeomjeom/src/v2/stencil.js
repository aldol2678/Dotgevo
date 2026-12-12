import { pointInPolygon } from './lasso.js';
import { KINDS } from './windows.js';

export function armStencil(g, loop, centroid) {
  if (g.mode !== 'play' || g.windowName !== 'paint' || !g.has('stencil') || loop.length < 3) return false;
  const b = g.T.STENCIL, s = g.stencil;
  if (s && g.time < (s.caughtAt === null ? s.until : s.caughtAt + b.HOLD)) return false;
  g.stencil = {
    loop: loop.map(({ x, y }) => ({ x, y })), x: centroid.x, y: centroid.y,
    first: !g.stencilPrint, placedAt: g.time, until: g.time + b.LIFE, caughtAt: null,
  };
  g.stencilPrint = g.stencil;
  return true;
}

export function tickStencil(g) {
  const s = g.stencil;
  if (g.mode !== 'play' || g.windowName !== 'paint' || !s || s.caughtAt !== null || g.time >= s.until) return false;
  const foe = g.entities.find(e => {
    const k = KINDS[e.kind];
    return !e.dead && k.harm && !k.bullet && !k.boss && !k.ui &&
      !(e.boundUntil > g.time) && pointInPolygon(e.x, e.y, s.loop);
  });
  if (!foe) return false;
  s.caughtAt = g.time;
  foe.boundUntil = g.time + g.T.STENCIL.HOLD;
  return true;
}

export function stencilView(g) {
  if (g.windowName === 'viewport' && g.stencilPrint && g.windowTime < g.T.STENCIL.IMPORT_S)
    return { state: 'imported', stencil: g.stencilPrint, age: g.windowTime };
  if (g.windowName !== 'paint' || !g.has('stencil')) return null;
  const s = g.stencil;
  if (!s || (s.caughtAt === null ? g.time >= s.until : g.time >= s.caughtAt + g.T.STENCIL.HOLD))
    return { state: 'ready' };
  return { state: s.caughtAt === null ? 'armed' : 'caught', stencil: s,
    age: g.time - (s.caughtAt ?? s.placedAt) };
}
