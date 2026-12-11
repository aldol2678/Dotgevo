// V2.1 experimental CUT/PASTE/FOLD. No DOM, renderer, RNG, or score dependencies.
import { foldAxis } from './fold.js';
import { hypot } from './dmath.js';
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
export function sweptEntry(x0, y0, x1, y1, wall, radius) {
  let lo = 0, hi = 1;
  for (const [p, d, min, max] of [
    [x0, x1-x0, wall.x-wall.w/2-radius, wall.x+wall.w/2+radius],
    [y0, y1-y0, wall.y-wall.h/2-radius, wall.y+wall.h/2+radius],
  ]) {
    if (Math.abs(d) < 1e-12) { if (p < min || p > max) return null; continue; }
    const a = (min-p)/d, b = (max-p)/d;
    lo = Math.max(lo, Math.min(a,b)); hi = Math.min(hi, Math.max(a,b));
    if (lo > hi) return null;
  }
  return lo;
}
export function sweptHit(...args) { return sweptEntry(...args) !== null; }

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
    if (this.cooldown < 1e-9) this.cooldown = 0;
    for (const w of this.walls) {
      w.life -= dt;
      if (!w.fold || w.fold.done || w.life <= 1e-9 || w.hp <= 0) continue;
      w.fold.elapsed = Math.min(this.T.FOLD_S,w.fold.elapsed+dt);
      if (this.T.FOLD_S-w.fold.elapsed < 1e-9) w.fold.elapsed=this.T.FOLD_S;
      w.fold.angle = this.T.FOLD_ANGLE_DEG*w.fold.elapsed/this.T.FOLD_S;
      if (w.fold.elapsed >= this.T.FOLD_S) {
        w.fold.done = true;
        w.hp += this.T.FOLD_HP_BONUS; // add strength once; do not heal prior damage or refresh life
      }
    }
    this.walls = this.walls.filter(w => w.life > 1e-9 && w.hp > 0);
  }
  canFold(w) { return !!w && w.kind === 'cube' && !w.fold && w.hp > 0 && w.life > this.T.FOLD_S; }
  startFold(id, arena) {
    const w=this.walls.find(w=>w.id===id);
    if (!this.canFold(w)) return null;
    w.fold={axis:foldAxis(w,arena,this.T.FOLD_DEPTH),angle:0,elapsed:0,done:false};
    return w;
  }
  block(bullet, x0, y0) {
    // First impact along travel, not the oldest wall in the list.
    let wall=null, first=Infinity;
    for (const w of this.walls) {
      if (w.hp<=0) continue;
      const at=sweptEntry(x0,y0,bullet.x,bullet.y,w,bullet.r);
      if (at!==null && at<first) { first=at; wall=w; }
    }
    if (!wall) return null;
    wall.hp--;
    this.walls = this.walls.filter(w => w.hp > 0);
    return wall;
  }
  // Rub is a ground-plane capsule. Expanded strips plus round corners avoid square-corner false hits.
  eraseBand(h) {
    const r=h.w/2, removed=[];
    for (const w of this.walls) {
      const dx=h.x2-h.x1,dy=h.y2-h.y1,len2=dx*dx+dy*dy;
      const corners=[-1,1].flatMap(i=>[-1,1].map(j=>[w.x+i*w.w/2,w.y+j*w.h/2]));
      const hit=sweptHit(h.x1,h.y1,h.x2,h.y2,{...w,w:w.w+2*r},0) ||
        sweptHit(h.x1,h.y1,h.x2,h.y2,{...w,h:w.h+2*r},0) ||
        corners.some(([x,y])=>{
          const u=len2?Math.max(0,Math.min(1,((x-h.x1)*dx+(y-h.y1)*dy)/len2)):0;
          return hypot(x-h.x1-u*dx,y-h.y1-u*dy)<=r;
        });
      if(hit) removed.push(w);
    }
    this.walls=this.walls.filter(w=>!removed.includes(w));
    return removed;
  }
  comboWall(x,y) {
    return this.walls.filter(w=>w.fold?.done&&w.hp>0&&w.life>1e-9)
      .sort((a,b)=>hypot(a.x-x,a.y-y)-hypot(b.x-x,b.y-y)||a.id-b.id)[0]||null;
  }
  consumeCombo(x,y) {
    const w=this.comboWall(x,y);
    if(w) this.walls=this.walls.filter(v=>v!==w);
    return w;
  }
  snapshot() {
    return { fragment: this.clipboard.fragment, cooldown: this.cooldown, walls: this.walls.map(w=>({...w, ...(w.fold?{fold:{...w.fold,axis:{...w.fold.axis}}}:{})})) };
  }
}
