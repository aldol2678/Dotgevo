import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { FoldCut } from '../src/v2/foldcut.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2,F=T.FOLD_CUT,a=T.ARENA;
const mats=Array.from({length:3},()=>({kind:'cube'})),dir={dirX:1,dirY:0};
function wall(e,x=500,y=300,fold=false){e.collect(mats,'viewport');const w=e.paste(x,y,dir,a);if(fold){e.startFold(w.id,a);e.tick(F.FOLD_S);}return w;}
function game(foldcut=true){const g=new CoreGame(T,{seed:7,startWindow:2,foldcut,god:true});g.start();g.entities=[];g.timers.bossAt=Infinity;return g;}
function boss(g,hp=5){const b=g.spawn('boss',850,300,{hp,maxHp:5,hitCd:0,stun:0});g.boss=b;return b;}
const loopAt=(g,x,y)=>g._resolveLoop({loop:[{x:x-80,y:y-80},{x:x+80,y:y-80},{x:x+80,y:y+80},{x:x-80,y:y+80},{x:x-80,y:y-80}],area:25600,centroid:{x,y},closedBy:'snap'});
test('rub deletes only overlapping structures, irrespective of reinforcement',()=>{
  const e=new FoldCut(F),w=wall(e,500,300,true);e.tick(F.PASTE_CD_S);const safe=wall(e,800,500);
  const h={x1:400,y1:300,x2:600,y2:300,w:70};
  assert.equal(e.eraseBand(h)[0].id,w.id);assert.equal(e.walls[0].id,safe.id);
  assert.equal(e.eraseBand(h).length,0);
});
test('rub rounded corner does not erase on bounding-box false positive',()=>{
  const e=new FoldCut(F),w=wall(e);const x=w.x+w.w/2+9,y=w.y+w.h/2+9;
  assert.equal(e.eraseBand({x1:x,y1:y,x2:x,y2:y,w:20}).length,0);
  assert.equal(e.eraseBand({x1:x-4,y1:y-4,x2:x-4,y2:y-4,w:20}).length,1);
});
test('rub active ticks erase once and stale fold tool is removed',()=>{
  const g=game(),w=wall(g.edit);g._syncFoldTools();assert.equal(g.count('fold'),1);
  g.hazards=[{type:'band',x1:400,y1:300,x2:600,y2:300,w:70,t:0,life:1}];
  g._updateHazards(1/60);g._syncFoldTools();g._updateHazards(1/60);
  assert.equal(g.edit.walls.length,0);assert.equal(g.count('fold'),0);
  assert.equal(g.events.filter(e=>e.type==='wallErase'&&e.wallId===w.id).length,1);
});
test('fold + extrude consumes one nearest completed wall and delivers two damage',()=>{
  const g=game(),b=boss(g);const far=wall(g.edit,700,500,true);g.edit.tick(F.PASTE_CD_S);
  const near=wall(g.edit,450,300,true);const e=g.spawn('extrude',450,320);
  loopAt(g,e.x,e.y);assert.equal(g.edit.walls.length,1);assert.equal(g.edit.walls[0].id,far.id);
  assert.ok(!g.edit.walls.includes(near));assert.equal(g.pillars[0].damage,2);
  assert.equal(g.pillars[0].r,g.WT.PILLAR_R*F.EXTRUDE_COMBO_RADIUS_MULT);
  g._updatePillars(g.WT.PILLAR_DELAY_S);assert.equal(b.hp,3);
  assert.equal(g.events.filter(e=>e.type==='comboHit').length,1);
  g._updatePillars(1);assert.equal(b.hp,3);
});
test('unfolded or in-progress wall never pays for extrude; ordinary hit remains one',()=>{
  const g=game(),b=boss(g),w=wall(g.edit);g.edit.startFold(w.id,a);
  g.queueExtrude({x:500,y:300});assert.equal(g.edit.walls.length,1);assert.equal(g.pillars[0].combo,undefined);
  g._updatePillars(g.WT.PILLAR_DELAY_S);assert.equal(b.hp,4);
});
test('no live boss means no wall consumption; combo obeys boss immunity and caps HP',()=>{
  const g=game();wall(g.edit,500,300,true);g.queueExtrude({x:500,y:300});assert.equal(g.edit.walls.length,1);
  const b=boss(g,1);b.hitCd=2;g.queueExtrude({x:500,y:300});g._updatePillars(g.WT.PILLAR_DELAY_S);
  assert.equal(b.hp,1);assert.equal(g.events.filter(e=>e.type==='comboHit').length,0);
  b.hitCd=0;g.edit.tick(F.PASTE_CD_S);wall(g.edit,500,300,true);g.queueExtrude({x:500,y:300});
  g._updatePillars(g.WT.PILLAR_DELAY_S);assert.equal(b.hp,0);assert.ok(g.won);
});
test('flag off keeps original extrude and no edit state',()=>{
  const g=game(false),b=boss(g);const e=g.spawn('extrude',450,300);loopAt(g,e.x,e.y);
  assert.equal(g.edit,null);assert.equal(g.pillars[0].combo,undefined);
  g._updatePillars(g.WT.PILLAR_DELAY_S);assert.equal(b.hp,4);
});
