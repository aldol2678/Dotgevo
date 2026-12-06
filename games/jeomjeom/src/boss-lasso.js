// Opt-in 2D encounter. The regular face pipeline owns scoring, overlap, and all legacy records.
const WARN = 2.4;
const COUNTER = 8.5;
const MAX_HITS = 2;
const PENCIL = '#534562', DANGER = '#a9382f', PAPER = '#fbf4e7';
const SHAPE = [[-68,-76],[68,-76],[100,-44],[100,44],[68,76],[-68,76],[-100,44],[-100,-44]];
const HANDLES_X = [148, 284, 420, 556, 692, 828, 964, 1132];
const HANDLES_Y = [134, 266, 398, 530, 594];

function contains(x, y, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export class MagneticLasso {
  constructor() {
    this.phase = 'breath';
    this.left = 1.4;
    this.hits = 0;
    this.attempts = 0;
    this.dodges = 0;
    this.traps = 0;
    this.outline = null;
    this.handle = null;
    this.lastHit = null;
  }

  _warn(stage) {
    // Keep the polygon just inside the paper, but include the sampled eye even
    // at the legal player corners (44px / 46–48px from the edge).
    const x = Math.max(104, Math.min(stage.W - 104, stage.x));
    const y = Math.max(80, Math.min(stage.H - 80, stage.y));
    this.outline = SHAPE.map(([dx, dy]) => ({ x: x + dx, y: y + dy }));
    this.attempts++;
    this.phase = 'warn';
    this.left = WARN;
  }

  _pickHandle(stage) {
    let best = null;
    let bestDistance = Infinity;
    for (const x of HANDLES_X) for (const y of HANDLES_Y) {
      const r = 66, c = stage.maskCell;
      if (x - r < 49 || x + r > stage.W - 49 || y - r < 51 || y + r > stage.H - 51) continue;
      if (this.lastHit && Math.hypot(x - this.lastHit.x, y - this.lastHit.y) < 132) continue;
      // A clearance box is deliberately conservative: never put a handle on or behind a wall segment.
      if (stage.b.P2_WALLS.some(w => Math.min(w.x1,w.x2) <= x+r && Math.max(w.x1,w.x2) >= x-r
        && Math.min(w.y1,w.y2) <= y+r && Math.max(w.y1,w.y2) >= y-r)) continue;
      const cell = (a,b) => stage.closedMask[Math.floor(b/c)*stage.maskW + Math.floor(a/c)];
      if (cell(x,y)) continue;
      let fresh = 0;
      for (let dy = -48; dy < 48; dy += c) for (let dx = -48; dx < 48; dx += c)
        if (!cell(x+dx,y+dy)) fresh += c*c;
      if (fresh < Math.max(6500, stage.b.P2_CLOSE_MIN)) continue;
      const distance = Math.hypot(x - stage.x, y - stage.y);
      if (distance < 74 || distance >= bestDistance) continue;
      best = {x,y};
      bestDistance = distance;
    }
    return best;
  }

  step(dt, stage) {
    if (this.phase === 'clear' || this.phase === 'spent' || this.phase === 'retired') return;
    this.left = Math.max(0, this.left - dt);
    if (this.left > 0) return;
    if (this.phase === 'breath') {
      this._warn(stage);
    } else if (this.phase === 'warn') {
      const caught = contains(stage.x, stage.y, this.outline);
      this.outline = null;
      if (caught) {
        this.traps++;
        this.phase = 'breath';
        this.left = 1.7;
        // Reuse the eye/checkpoint damage rules; never clear the saved faces or the current trail here.
        stage.game.damageEye(stage.x, stage.y);
        return;
      }
      this.dodges++;
      this.handle = this._pickHandle(stage);
      this.phase = this.handle ? 'counter' : 'spent';
      this.left = this.handle ? COUNTER : 0;
      if (this.handle) stage.game.audio.playToast();
    } else {
      this.handle = null;
      this.phase = 'breath';
      this.left = 1.1;
    }
  }

  retire() {
    // Preserve a recorded victory; other outcomes stop immediately without
    // firing the remaining snap or accepting an outstanding counter.
    if (this.phase === 'clear' || this.phase === 'retired') return;
    this.phase = 'retired';
    this.left = 0;
    this.outline = null;
    this.handle = null;
  }

  onFace(loop) {
    if (this.phase !== 'counter' || !this.handle || !contains(this.handle.x,this.handle.y,loop)) return false;
    this.lastHit = this.handle;
    this.handle = null;
    this.hits++;
    this.phase = this.hits === MAX_HITS ? 'clear' : 'breath';
    this.left = this.phase === 'clear' ? 0 : 1.5;
    return true;
  }

  hint() {
    switch (this.phase) {
      case 'warn': return '올가미가 닫히기 전에 점선 밖으로!';
      case 'counter': return '손잡이를 감싸 새 면을 닫아 반격!';
      case 'clear': return '자석 올가미 격파 · 주홍점까지 계속';
      case 'spent': return '반격할 빈 종이가 없어 올가미가 물러났어요';
      default: return '자석 올가미 · 다음 윤곽을 피할 준비';
    }
  }

  render(ctx, reduced = false) {
    if (this.phase === 'spent' || this.phase === 'clear' || this.phase === 'retired') return;
    ctx.save();
    if (this.outline) {
      ctx.beginPath();
      this.outline.forEach((p,i)=>i ? ctx.lineTo(p.x,p.y) : ctx.moveTo(p.x,p.y));
      ctx.closePath();
      ctx.fillStyle = this.left <= .45 ? 'rgba(169,56,47,.21)' : 'rgba(169,56,47,.10)';
      ctx.fill();
      ctx.strokeStyle = DANGER;
      ctx.lineWidth = this.left <= .45 ? 5 : 3;
      ctx.setLineDash([11,6]);
      ctx.lineDashOffset = reduced ? 0 : this.left*18;
      ctx.stroke();
      ctx.setLineDash([]);
      const x = (this.outline[0].x + this.outline[1].x)/2;
      const y = Math.max(16, this.outline[0].y);
      ctx.fillStyle = PAPER;
      ctx.fillRect(x-44,y-12,88,24);
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      ctx.fillStyle=DANGER;
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('닫힘 '+this.left.toFixed(1),x,y);
    } else if (this.handle) {
      const {x,y} = this.handle;
      ctx.strokeStyle = PENCIL;
      ctx.fillStyle = PAPER;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x,y,18,0,Math.PI*2);
      ctx.fill(); ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(x+13,y+13); ctx.lineTo(x+27,y+27); ctx.stroke();
      ctx.fillStyle=PENCIL;
      ctx.font='bold 14px sans-serif';
      ctx.textAlign='center';
      ctx.fillText(Math.ceil(this.left)+'초',x,y+5);
    }
    ctx.restore();
  }

  state() {
    return {phase:this.phase, left:this.left, hits:this.hits, attempts:this.attempts,
      dodges:this.dodges, traps:this.traps, handle:this.handle && {...this.handle}};
  }
}
