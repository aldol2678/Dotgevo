import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { FoldCut, Clipboard, sweptHit } from '../src/v2/foldcut.js';
import { CoreGame } from '../src/v2/core.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
const F=T.FOLD_CUT;
const material=(kind,n)=>Array.from({length:n},()=>({kind}));
const arena=T.ARENA, player={dirX:1,dirY:0};
const loopAt=(g,x,y)=>g._resolveLoop({loop:[{x:x-80,y:y-80},{x:x+80,y:y-80},{x:x+80,y:y+80},{x:x-80,y:y+80},{x:x-80,y:y-80}],area:25600,centroid:{x,y},closedBy:'snap'});
function fresh(opts={}) { const g=new CoreGame(T,{seed:7,startWindow:1,foldcut:true,...opts});g.start();g.entities=[];return g; }
test('slot requires three matching pieces; never overwrites or double consumes',()=>{
  const c=new Clipboard(3);
  assert.equal(c.collect(material('pixel',2),'pixel'),false);
  assert.equal(c.collect(material('paint',4),'pixel'),false);
  assert.equal(c.collect(material('pixel',3),'pixel'),true);
  assert.equal(c.collect(material('cube',5),'cube'),false);
  assert.deepEqual(c.take(),{kind:'pixel',count:3});
  assert.equal(c.take(),null);
});
test('paste clamps wall to arena and consumes only on success',()=>{
  const e=new FoldCut(F);e.collect(material('pixel',3),'paint');
  assert.equal(e.paste(NaN,200,player,arena),null);
  assert.ok(e.clipboard.fragment);
  const w=e.paste(arena.x,arena.y,player,arena);
  assert.equal(w.x-w.w/2,arena.x);assert.equal(w.y-w.h/2,arena.y);
  assert.equal(e.paste(400,400,player,arena),null);
  assert.equal(e.clipboard.fragment,null);
});
test('swept shot blocks, misses outside and stationary shots handled',()=>{
  const w={x:100,y:100,w:14,h:124};
  assert.equal(sweptHit(0,100,200,100,w,5),true);
  assert.equal(sweptHit(0,200,200,200,w,5),false);
  assert.equal(sweptHit(100,100,100,100,w,5),true);
});
test('durability, cooldown, cap, expiry',()=>{
  const e=new FoldCut(F);e.collect(material('pixel',3),'paint');
  let w=e.paste(400,400,player,arena);
  for(let i=0;i<F.WALL_HP;i++) assert.equal(e.block({x:500,y:400,r:5},300,400).id,w.id);
  assert.equal(e.walls.length,0);e.collect(material('pixel',3),'paint');
  assert.equal(e.paste(500,400,player,arena),null);
  e.tick(F.PASTE_CD_S);assert.ok(e.paste(500,400,player,arena));
  e.collect(material('pixel',3),'paint');e.tick(F.PASTE_CD_S);
  assert.ok(e.paste(600,400,player,arena));e.collect(material('pixel',3),'paint');
  assert.equal(e.walls.length,2);assert.equal(e.canPaste(),false);
  e.tick(F.WALL_LIFE_S);assert.equal(e.walls.length,0);assert.equal(e.canPaste(),true);
});
test('direct loop collects and spawns PASTE; placement does not score or TEAR',()=>{
  const g=fresh();
  for(let i=0;i<3;i++)g.spawn('pixel',450+i*10,300);
  loopAt(g,460,300);assert.equal(g.edit.clipboard.fragment.kind,'pixel');
  const tool=g.entities.find(e=>e.kind==='paste');assert.ok(tool);
  const score=g.score,rip=g.rip,combo=g.combo,ink=g.player.ink;
  loopAt(g,tool.x,tool.y);assert.equal(g.edit.walls.length,1);
  assert.equal(g.score,score);assert.equal(g.rip,rip);assert.equal(g.combo,combo);assert.equal(g.player.ink,ink);
  loopAt(g,tool.x,tool.y);assert.equal(g.edit.walls.length,1);
});
test('blast or dash cannot fill clipboard and only matching window material qualifies',()=>{
  const g=fresh();for(let i=0;i<3;i++)g._kill(g.spawn('pixel',500+i,300),'dash');
  assert.equal(g.edit.clipboard.fragment,null);
  const h=fresh({startWindow:2});for(let i=0;i<3;i++)h.spawn('cube',450+i*10,300);
  loopAt(h,460,300);assert.equal(h.edit.clipboard.fragment.kind,'cube');
});
test('wall stops bullet before contacts, with no score or rip; other shots untouched',()=>{
  const g=fresh();g.edit.collect(material('pixel',3),'paint');
  const w=g.edit.paste(500,300,player,arena);
  const shot=g.spawn('paint',450,300,{vx:6000,vy:0});
  g._updateEntities(1/60);assert.ok(shot.dead);assert.equal(w.hp,4);
  assert.equal(g.score,0);assert.equal(g.rip,0);
  const miss=g.spawn('paint',450,500,{vx:6000,vy:0});g._updateEntities(1/60);assert.equal(miss.dead,false);
});
test('feature off leaves default debug state; reset and window transition clear state',()=>{
  const off=fresh({foldcut:false});assert.equal(off.edit,null);assert.equal('foldcut' in off.debugState(),false);
  const g=fresh();g.edit.collect(material('pixel',3),'paint');g.edit.paste(500,300,player,arena);
  g._enterWindow(2);assert.equal(g.edit.walls.length,0);assert.equal(g.edit.clipboard.fragment,null);
  g.edit.collect(material('cube',3),'viewport');g.reset();assert.equal(g.edit.clipboard.fragment,null);
});
test('same seed and same inputs produce identical opt-in state',()=>{
  const a=fresh(),b=fresh();
  for(let i=0;i<120;i++){const inp={x:i%60<30?1:-1,y:0};a.step(1/60,inp);b.step(1/60,inp);}
  assert.deepEqual(a.debugState(),b.debugState());
});
