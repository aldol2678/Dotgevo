import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FoldCut } from '../src/v2/foldcut.js';
import { foldAxis, foldGeometry } from '../src/v2/fold.js';
import { CoreGame } from '../src/v2/core.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2,F=T.FOLD_CUT,a=T.ARENA;
const dir={dirX:1,dirY:0}, mats=kind=>Array.from({length:3},()=>({kind}));
const loopAt=(g,x,y)=>g._resolveLoop({loop:[{x:x-80,y:y-80},{x:x+80,y:y-80},{x:x+80,y:y+80},{x:x-80,y:y+80},{x:x-80,y:y-80}],area:25600,centroid:{x,y},closedBy:'snap'});
function wall(e,x=500,y=300,kind='cube',d=dir) {e.collect(mats(kind),kind==='cube'?'viewport':'paint');return e.paste(x,y,d,a);}
test('both axes preserve hinge, leaf size and rise at 0/45/90 degrees',()=>{
  for(const d of [dir,{dirX:0,dirY:1}]) {
    const e=new FoldCut(F),w=wall(e,500,300,'cube',d),axis=foldAxis(w,a,F.FOLD_DEPTH);
    for(const angle of [0,45,90]) {
      const p=foldGeometry(axis,angle);
      assert.deepEqual(p[0],{x:axis.ax,y:axis.ay,h:0});
      assert.deepEqual(p[1],{x:axis.bx,y:axis.by,h:0});
      assert.ok(Math.abs(Math.hypot(p[2].x-p[1].x,p[2].y-p[1].y,p[2].h)-F.FOLD_DEPTH)<1e-8);
      assert.ok(Math.abs(p[2].h-F.FOLD_DEPTH*Math.sin(angle*Math.PI/180))<1e-8);
    }
  }
});
test('fold leaf preview points inward at edges and preserves finite vertices',()=>{
  for(const x of [a.x,a.x+a.w]) for(const y of [a.y,a.y+a.h]) for(const d of [dir,{dirX:0,dirY:1}]) {
    const e=new FoldCut(F),w=wall(e,x,y,'cube',d),axis=foldAxis(w,a,F.FOLD_DEPTH);
    for(const p of foldGeometry(axis,0)) assert.ok(p.x>=a.x-1e-8&&p.x<=a.x+a.w+1e-8&&p.y>=a.y-1e-8&&p.y<=a.y+a.h+1e-8);
  }
});
test('fold progress deterministic, one reinforcement, no heal or lifetime reset',()=>{
  const e=new FoldCut(F),w=wall(e);w.hp=2;const life=w.life;
  assert.ok(e.startFold(w.id,a));assert.equal(e.startFold(w.id,a),null);
  e.tick(F.FOLD_S/2);assert.equal(w.fold.angle,45);assert.equal(w.hp,2);
  e.tick(F.FOLD_S/2);assert.equal(w.fold.angle,90);assert.equal(w.hp,5);
  assert.ok(Math.abs(w.life-(life-F.FOLD_S))<1e-8);
  e.tick(0.1);assert.equal(w.hp,5);assert.equal(e.startFold(w.id,a),null);
  const snap=e.snapshot();snap.walls[0].fold.axis.ax=999;assert.ok(w.fold.axis.ax!==999);
});
test('PAINT cannot fold, expiring walls cannot start, destroyed walls cannot revive',()=>{
  const e=new FoldCut(F),w=wall(e,500,300,'pixel');assert.equal(e.startFold(w.id,a),null);
  const f=new FoldCut(F),v=wall(f);v.life=0.1;assert.equal(f.startFold(v.id,a),null);
  v.life=8;v.hp=1;f.startFold(v.id,a);f.block({x:500,y:300,r:5},400,300);f.tick(1);
  assert.equal(f.walls.length,0);
});
test('M2 fix: a shot hits nearest wall even when farther wall was created first',()=>{
  const e=new FoldCut(F),far=wall(e,650,300);e.tick(F.PASTE_CD_S);const near=wall(e,450,300);
  assert.equal(e.block({x:800,y:300,r:5},300,300).id,near.id);
  assert.equal(far.hp,F.WALL_HP);assert.equal(near.hp,F.WALL_HP-1);
});
test('VIEWPORT loop invokes one FOLD without score, combo, rip or ink farming',()=>{
  const g=new CoreGame(T,{seed:7,startWindow:2,foldcut:true});g.start();g.entities=[];
  for(let i=0;i<3;i++)g.spawn('cube',450+i*10,300);
  loopAt(g,460,300);const p=g.entities.find(e=>e.kind==='paste');loopAt(g,p.x,p.y);
  const w=g.edit.walls[0],f=g.entities.find(e=>e.kind==='fold'&&!e.dead);
  assert.ok(f);assert.equal(f.wallId,w.id);const before=[g.score,g.combo,g.rip,g.player.ink];
  loopAt(g,f.x,f.y);assert.ok(w.fold);assert.equal(f.dead,true);
  assert.deepEqual([g.score,g.combo,g.rip,g.player.ink],before);
  g.edit.tick(F.FOLD_S);assert.equal(w.hp,8);g._syncFoldTools();
  assert.equal(g.count('fold'),0);assert.equal(g.edit.startFold(w.id,a),null);
});
test('stale tools removed when wall expires; reset clears all fold state',()=>{
  const g=new CoreGame(T,{seed:7,startWindow:2,foldcut:true});g.start();g.entities=[];
  const w=wall(g.edit);g._syncFoldTools();assert.equal(g.count('fold'),1);
  w.life=0.1;g.edit.tick(1);g._syncFoldTools();assert.equal(g.count('fold'),0);
  g.edit.tick(F.PASTE_CD_S); // wait for the existing M2 placement cooldown
  const w2=wall(g.edit);assert.ok(w2);assert.ok(g.edit.startFold(w2.id,a));g.reset();assert.equal(g.edit.walls.length,0);
});
test('folded ground strip still blocks exactly eight shots if undamaged',()=>{
  const e=new FoldCut(F),w=wall(e);e.startFold(w.id,a);e.tick(F.FOLD_S);
  for(let i=0;i<8;i++)assert.equal(e.block({x:700,y:300,r:5},300,300).id,w.id);
  assert.equal(e.walls.length,0);assert.equal(e.block({x:700,y:300,r:5},300,300),null);
});
