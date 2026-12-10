// V2.1 experimental CUT/PASTE. No DOM, renderer, RNG, or score dependencies.
export class Clipboard {
  constructor(minPieces) { this.minPieces = minPieces; this.fragment = null; }
  collect(caught, kind) {
    if (this.fragment || !kind) return false;
    const pieces = caught.filter(e => e.kind === kind);
    if (pieces.length < this.minPieces) return false;
    this.fragment = Object.freeze({ kind, count: pieces.length });
    return true;
  }
  take() { const f = this.fragment; this.fragment = null; return f; }
}

// Segment against expanded axis-aligned rectangle: swept collision prevents tunnelling.
export function sweptHit(x0, y0, x1, y1, wall, radius) {
  let lo = 0, hi = 1;
  for (const [p, d, min, max] of [
    [x0, x1-x0, wall.x-wall.w/2-radius, wall.x+wall.w/2+radius],
    [y0, y1-y0, wall.y-wall.h/2-radius, wall.y+wall.h/2+radius],
  ]) {
    if (Math.abs(d) < 1e-12) { if (p < min || p > max) return false; continue; }
    const a = (min-p)/d, b = (max-p)/d;
    lo = Math.max(lo, Math.min(a,b)); hi = Math.min(hi, Math.max(a,b));
    if (lo > hi) return false;
  }
  return true;
}

export class FoldCut {
  constructor(tuning) {
    this.T = tuning;
    this.clipboard = new Clipboard(tuning.MIN_PIECES);
    this.walls = [];
    this.cooldown = 0;
    this.nextWallId = 1;
  }
  collect(caught, windowName) {
    return this.clipboard.collect(caught, windowName === 'paint' ? 'pixel' : windowName === 'viewport' ? 'cube' : null);
  }
  canPaste() {
    return !!this.clipboard.fragment && this.cooldown <= 0 && this.walls.length < this.T.WALL_CAP;
  }
  paste(x, y, player, arena) {
    if (!this.canPaste()) return null;
    const vertical = Math.abs(player.dirX) >= Math.abs(player.dirY);
    const w = vertical ? this.T.WALL_THICKNESS : this.T.WALL_LENGTH;
    const h = vertical ? this.T.WALL_LENGTH : this.T.WALL_THICKNESS;
    if (!Number.isFinite(x) || !Number.isFinite(y) || w > arena.w || h > arena.h) return null;
    const fragment = this.clipboard.take();
    const wall = {
      id: this.nextWallId++, kind: fragment.kind,
      x: Math.max(arena.x+w/2, Math.min(arena.x+arena.w-w/2,x)),
      y: Math.max(arena.y+h/2, Math.min(arena.y+arena.h-h/2,y)),
      w,h,life:this.T.WALL_LIFE_S,hp:this.T.WALL_HP,
    };
    this.walls.push(wall);
    this.cooldown = this.T.PASTE_CD_S;
    return wall;
  }
  tick(dt) {
    this.cooldown = Math.max(0,this.cooldown-dt);
    for (const w of this.walls) w.life -= dt;
    this.walls = this.walls.filter(w => w.life > 1e-9 && w.hp > 0);
  }
  block(bullet, x0, y0) {
    const wall = this.walls.find(w => w.hp > 0 && sweptHit(x0,y0,bullet.x,bullet.y,w,bullet.r));
    if (!wall) return null;
    wall.hp--;
    this.walls = this.walls.filter(w => w.hp > 0);
    return wall;
  }
  snapshot() {
    return { fragment: this.clipboard.fragment, cooldown: this.cooldown, walls: this.walls.map(w=>({...w})) };
  }
}
