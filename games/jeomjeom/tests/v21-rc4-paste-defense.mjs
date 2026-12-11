// RC4 research only: no production simulation, UI or tuning mutation.
// Fixed train/holdout seeds; identical policies across matched arms; no holdout tuning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { KINDS } from '../src/v2/windows.js';
import { sweptHit } from '../src/v2/foldcut.js';
import { LassoBot } from '../src/v2/bot.js';
import { hypot, fingerprint } from '../src/v2/dmath.js';
import { runArm } from './v21-balance.mjs';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
const configs=[
 {id:'OFF',flag:false}, {id:'RC2',flag:true},
 {id:'LIFE',flag:true,life:12},
 {id:'HP',flag:true,hp:8},
 {id:'BLOCK_OFF',flag:true,noBullet:true},
 {id:'SPAN',flag:true,span:180},
 {id:'BODY_SLOW',flag:true,slow:.4},
 {id:'THREAT_AXIS',flag:true,axis:true},
 {id:'LIFE_HP',flag:true,life:12,hp:8},
];
const policies=['priority','selective'];
const train=Array.from({length:80},(_,i)=>3001+i);
const hold=Array.from({length:200},(_,i)=>4001+i);
const ticks=240*60,dt=1/60;
function margin(g,q){
 let m=500;
 for(const e of g.entities)if(!e.dead&&KINDS[e.kind].harm)
  m=Math.min(m,hypot(e.x-q.x,e.y-q.y)-e.r);
 return m;
}
// Research-only interventions; only PAINT, no RNG, no permanent mutation of shared tuning.
class ResearchGame extends CoreGame {
 _enterWindow(i){
  super._enterWindow(i);
  const c=this.opts.research;
  if(i!==1||!this.edit||!c)return;
  this.edit.T={...this.edit.T,...(c.life?{WALL_LIFE_S:c.life}:{}),...(c.hp?{WALL_HP:c.hp}:{}),...(c.span?{WALL_LENGTH:c.span}:{})};
  if(c.noBullet)this.edit.block=()=>null;
 }
 _pasteTool(e){
  const c=this.opts.research;
  if(this.windowName!=='paint'||!this.edit||!c?.axis||!e)return super._pasteTool(e);
  let nearest=null,best=Infinity;
  for(const o of this.entities){
   if(o.dead||!KINDS[o.kind].harm)continue;
   const d=hypot(o.x-e.x,o.y-e.y)-o.r;
   if(d<best){best=d;nearest=o}
  }
  if(!nearest)return super._pasteTool(e);
  const p=this.player,dx=p.dirX,dy=p.dirY;
  // Axis-aligned wall normal faces nearest current threat, not player's movement.
  try{p.dirX=nearest.x-e.x;p.dirY=nearest.y-e.y;return super._pasteTool(e)}
  finally{p.dirX=dx;p.dirY=dy}
 }
 _updateEntities(dt){
  const c=this.opts.research;
  if(this.windowName!=='paint'||!this.edit||!c?.slow||!this.edit.walls.length||this.buffs.freeze>0)
   return super._updateEntities(dt);
  const prev=this.entities.filter(e=>!e.dead&&e.kind==='pixel').map(e=>[e,e.x,e.y]);
  super._updateEntities(dt);
  // Slow, not solid blocking: a swarmer can traverse eventually. Does not change HP or player movement.
  let n=0;
  for(const [e,x,y] of prev){
   if(e.dead||!this.edit.walls.some(w=>w.hp>0&&w.life>1e-9&&sweptHit(x,y,e.x,e.y,w,e.r)))continue;
   e.x=x+(e.x-x)*c.slow;e.y=y+(e.y-y)*c.slow;n++;
  }
  if(n)this.emit('wallSlow',{count:n});
 }
}
class Policy extends LassoBot{
 constructor(mode){super();this.mode=mode}
 _pick(g){
  const active=g.entities.filter(e=>!e.dead);
  const exit=active.find(e=>e.kind==='findbox'||e.kind==='new3d');if(exit)return exit;
  const ext=active.find(e=>e.kind==='extrude');
  if(ext&&g.edit?.comboWall(ext.x,ext.y))return ext;
  const tool=active.find(e=>e.kind==='fold')||active.find(e=>e.kind==='paste');
  // Only PAINT selection differs. VIEWPORT uses exactly RC2 policy.
  if(this.mode==='selective'&&g.windowName==='paint'&&tool&&
    (hypot(tool.x-g.player.x,tool.y-g.player.y)>220||margin(g,tool)<100||margin(g,g.player)<45))
   return super._pick(g);
  return tool||super._pick(g);
 }
}
function run(c,seed,policy,startWindow=0){
 const g=new ResearchGame(T,{seed,foldcut:c.flag,startWindow,research:c});
 const bot=new Policy(policy);g.start();
 let i=0,paintTicks=0,paintHits=0,paintTargetTicks=0,pasteAvailableTicks=0,pasteSpawns=0,spawnDist=0,spawnMargin=0,hostileTicks=0;
 let paintPaste=0,paintBlock=0,paintClipboard=0,combo=0,inkAtViewport=null,seenPaste=new Set(),paintWallTicks=0,paintSlow=0,hitWithWall=0;
 for(;i<ticks&&g.mode!=='result';i++){
  const wasPaint=g.windowName==='paint'&&g.mode==='play',hits=g.stats.hits;
  const input=bot.input(g,dt);
  if(wasPaint){
   paintTicks++;if(bot.target?.kind==='paste'&&!bot.target.dead)paintTargetTicks++;
   paintWallTicks+=g.edit?.walls.length??0;
   hostileTicks+=g.entities.filter(e=>!e.dead&&KINDS[e.kind].harm).length;
   const p=g.entities.find(e=>e.kind==='paste'&&!e.dead);
   if(p){pasteAvailableTicks++;if(!seenPaste.has(p.id)){seenPaste.add(p.id);pasteSpawns++;spawnDist+=hypot(p.x-g.player.x,p.y-g.player.y);spawnMargin+=margin(g,p)}}
  }
  g.step(dt,input);
  if(wasPaint){paintHits+=g.stats.hits-hits;if(g.edit?.walls.length)hitWithWall+=g.stats.hits-hits;}
  for(const e of g.events){
   if(wasPaint){if(e.type==='paste')paintPaste++;if(e.type==='wallBlock')paintBlock++;if(e.type==='clipboard')paintClipboard++;if(e.type==='wallSlow')paintSlow+=e.count;}
   if(e.type==='window'&&e.name==='viewport'&&inkAtViewport===null)inkAtViewport=g.player.ink;
   if(e.type==='comboHit')combo++;
  }
  g.events.length=0;
 }
 return {seed,won:g.won,timedOut:g.mode!=='result',window:g.windowName,hits:g.stats.hits,paintTicks,paintHits,paintTargetTicks,pasteAvailableTicks,pasteSpawns,spawnDist,spawnMargin,hostileTicks,paintPaste,paintBlock,paintClipboard,combo,inkAtViewport,paintWallTicks,paintSlow,hitWithWall};
}
const avg=(xs)=>xs.length?xs.reduce((a,b)=>a+b,0)/xs.length:null;
function summarize(rows){
 const n=rows.length,paint=rows.filter(r=>r.paintTicks>0),sum=k=>rows.reduce((s,r)=>s+r[k],0);
 return {n,wins:rows.filter(r=>r.won).length,timeouts:rows.filter(r=>r.timedOut).length,
  paintDeaths:rows.filter(r=>!r.won&&!r.timedOut&&r.window==='paint').length,
  viewportDeaths:rows.filter(r=>!r.won&&!r.timedOut&&r.window==='viewport').length,
  meanPaintHits:avg(paint.map(r=>r.paintHits)),meanPaintSeconds:avg(paint.map(r=>r.paintTicks/60)),
  meanPasteTargetSeconds:avg(paint.map(r=>r.paintTargetTicks/60)),
  pasteUses:sum('paintPaste'),wallBlocks:sum('paintBlock'),clipboard:sum('paintClipboard'),
  meanPasteDistance:sum('pasteSpawns')?sum('spawnDist')/sum('pasteSpawns'):null,
  meanPasteThreatMargin:sum('pasteSpawns')?sum('spawnMargin')/sum('pasteSpawns'):null,
  meanHostiles:sum('paintTicks')?sum('hostileTicks')/sum('paintTicks'):null,
  meanInkAtViewport:avg(rows.map(r=>r.inkAtViewport).filter(x=>x!==null)),comboRuns:rows.filter(r=>r.combo>0).length,
  wallSeconds:sum('paintWallTicks')/60,blocksPerPaste:sum('paintPaste')?sum('paintBlock')/sum('paintPaste'):null,slowEntityTicks:sum('paintSlow'),hitsWithWall:sum('hitWithWall')};
}
function paired(a,b){
 assert.deepEqual(a.map(x=>x.seed),b.map(x=>x.seed));
 const baseOnly=a.filter((x,i)=>x.won&&!b[i].won).length,editOnly=b.filter((x,i)=>x.won&&!a[i].won).length;
 const n=baseOnly+editOnly;let p=1;
 if(n){let term=2**(-n),s=term;for(let i=1;i<=Math.min(baseOnly,editOnly);i++){term*= (n-i+1)/i;s+=term}p=Math.min(1,2*s)}
 return {baseOnly,editOnly,deltaWins:editOnly-baseOnly,p,paintDeathDelta:summarize(b).paintDeaths-summarize(a).paintDeaths};
}
function phase(cs,seeds,starts){
 const rows={};for(const c of cs)for(const policy of policies)for(const start of starts){
  const key=[c.id,policy,start].join(':');rows[key]=seeds.map(seed=>run(c,seed,policy,start));
 }
 return rows;
}
function report(rows){
 const summary={},contrasts={};
 for(const [key,value] of Object.entries(rows)){
  const [id,policy,start]=key.split(':');
  summary[key]=summarize(value);
  const ref=rows['RC2:'+policy+':'+start];
  if(ref)contrasts[key]=paired(ref,value);
 }
 return {summary,contrasts};
}
// Baseline fidelity: same source, exact outcomes for 12 pinned seeds under priority policy.
// Avoid silently changing the RC2 bot or sim while introducing instrumentation.
for(const c of configs.slice(0,2))for(const seed of [1,7,19,42,101,400])for(const startWindow of [0,2]){
 const a=runArm(T,seed,c.flag,{startWindow}),b=run(c,seed,'priority',startWindow);
 assert.deepEqual([b.won,b.timedOut,b.window,b.hits,b.combo],[a.won,a.timedOut,a.window,a.hits,a.comboHit]);
}
// Controlled micro-fixtures validate intervention semantics before any seed selection.
function fixture(id){
 const c=configs.find(c=>c.id===id),g=new ResearchGame(T,{seed:99,foldcut:true,startWindow:1,research:c});
 g.start();g.entities=[];g.edit.clipboard.fragment={kind:'pixel',count:3};
 g.player.dirX=0;g.player.dirY=1;
 g.spawn('pixel',800,350);g._pasteTool(g.spawn('paste',640,350));
 return g;
}
const life=fixture('LIFE');assert.equal(life.edit.walls[0].life,12);
const hp=fixture('HP');assert.equal(hp.edit.walls[0].hp,8);
const span=fixture('SPAN');assert.equal(Math.max(span.edit.walls[0].w,span.edit.walls[0].h),180);
const axis=fixture('THREAT_AXIS');assert.equal(axis.edit.walls[0].h,124);assert.equal(axis.player.dirY,1);
for(const id of ['RC2','BLOCK_OFF']){
 const g=fixture(id),w=g.edit.walls[0],b={x:w.x,y:w.y+100,r:5};
 const hit=g.edit.block(b,w.x,w.y-100);
 assert.equal(!!hit,id==='RC2');assert.equal(w.hp,id==='RC2'?4:5);
}
const slow=fixture('BODY_SLOW'),normal=fixture('RC2');
for(const g of [slow,normal]){
 g.entities=[];g.player.x=640;g.player.y=480;
 g.spawn('pixel',640,338);
 g._updateEntities(dt);
}
assert.ok(hypot(slow.entities[0].x-640,slow.entities[0].y-338)<hypot(normal.entities[0].x-640,normal.entities[0].y-338));
const trainRows=phase(configs,train,[0,1]),tr=report(trainRows);
const eligible=configs.filter(c=>c.flag&&c.id!=='RC2'&&!c.noBullet);
function rank(c){
 const d=policies.map(p=>tr.contrasts[c.id+':'+p+':0']);
 return {id:c.id,minGain:Math.min(...d.map(x=>x.deltaWins)),totalGain:d.reduce((s,x)=>s+x.deltaWins,0),deathDelta:d.reduce((s,x)=>s+x.paintDeathDelta,0)};
}
const ranking=eligible.map(rank).sort((a,b)=>b.minGain-a.minGain||b.totalGain-a.totalGain||a.deathDelta-b.deathDelta||a.id.localeCompare(b.id));
const selected=configs.find(c=>c.id===ranking[0].id);
const holdRows=phase([configs[0],configs[1],selected,configs.find(c=>c.noBullet)],hold,[0,1]);
const hr=report(holdRows);
// The chosen candidate only changes PAINT, so VIEWPORT-only must be identical seed-by-seed.
for(const p of policies)for(const seed of hold){
 const a=run(configs[1],seed,p,2),b=run(selected,seed,p,2);
 assert.deepEqual(a,b);
}
const holdD=policies.flatMap(p=>[0,1].map(start=>hr.contrasts[selected.id+':'+p+':'+start]));
const gate=holdD.every(x=>x.deltaWins>=0&&x.paintDeathDelta<=0)&&policies.some(p=>hr.contrasts[selected.id+':'+p+':0'].deltaWins>0)&&policies.every(p=>[0,1].every(start=>hr.summary[selected.id+':'+p+':'+start].timeouts<=hr.summary['RC2:'+p+':'+start].timeouts));
console.log(JSON.stringify({schema:'rc4-paste-defense-v1',microFixtures:'PASS',engine:process.version,v8:process.versions.v8,fingerprint:fingerprint(),configs,policies,trainSeeds:train,holdoutSeeds:hold,ranking,selected:selected.id,gate,viewportOnlyExactPairs:hold.length*policies.length,train:tr,holdout:hr,trainRows,holdoutRows:holdRows},null,2));
