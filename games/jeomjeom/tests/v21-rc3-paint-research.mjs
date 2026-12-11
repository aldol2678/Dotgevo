// RC3 research only: no production simulation, UI or tuning mutation.
// Fixed train/holdout seeds; identical policies across matched arms; no holdout tuning.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CoreGame } from '../src/v2/core.js';
import { KINDS, nearSpot } from '../src/v2/windows.js';
import { LassoBot } from '../src/v2/bot.js';
import { sin, cos, hypot, fingerprint } from '../src/v2/dmath.js';
import { runArm } from './v21-balance.mjs';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
const configs=[
 {id:'OFF',flag:false}, {id:'RC2',flag:true},
 {id:'DISTANCE',flag:true,distance:130},
 {id:'LOCATION',flag:true,safer:true},
 {id:'ACCESS',flag:true,cooldown:1.25},
 {id:'PRESSURE',flag:true,pressure:true},
 {id:'OFF_PRESSURE',flag:false,pressure:true},
 {id:'DIST_LOC_ACCESS',flag:true,distance:130,safer:true,cooldown:1.25},
];
const policies=['priority','selective'];
const train=Array.from({length:80},(_,i)=>1001+i);
const hold=Array.from({length:160},(_,i)=>2001+i);
const ticks=240*60,dt=1/60;
function margin(g,q){
 let m=500;
 for(const e of g.entities)if(!e.dead&&KINDS[e.kind].harm)
  m=Math.min(m,hypot(e.x-q.x,e.y-q.y)-e.r);
 return m;
}
class ResearchGame extends CoreGame {
 get WT(){
  const t=super.WT;
  if(this.windowName==='paint'&&this.opts.research?.pressure)
   return {...t,PIXEL_SPEED:t.PIXEL_SPEED*.9,PIXEL_SPEED_MAX:t.PIXEL_SPEED_MAX*.9,BRUSH_FIRE_S:t.BRUSH_FIRE_S*1.15};
  return t;
 }
 _enterWindow(i){
  super._enterWindow(i);
  const c=this.opts.research;
  if(i===1&&this.edit&&c?.cooldown)this.edit.T={...this.edit.T,PASTE_CD_S:c.cooldown};
 }
 _ensurePasteTool(){
  const c=this.opts.research;
  if(this.windowName!=='paint'||!this.edit||(!c?.safer&&!c?.distance))return super._ensurePasteTool();
  if(!this.edit.canPaste()||this.count('paste'))return;
  const dist=c.distance??this.edit.T.PASTE_DISTANCE;
  const a=this.arena,p=this.player,s=nearSpot(this,dist,90);
  const candidates=[s,...Array.from({length:8},(_,i)=>{
   const t=i*Math.PI/4;
   return {x:Math.max(a.x+90,Math.min(a.x+a.w-90,p.x+dist*cos(t))),y:Math.max(a.y+90,Math.min(a.y+a.h-90,p.y+dist*sin(t)))};
  })];
  const valid=candidates.filter(q=>hypot(q.x-p.x,q.y-p.y)>95&&!this.entities.some(e=>!e.dead&&KINDS[e.kind].ui&&hypot(q.x-e.x,q.y-e.y)<115));
  // Preserve original candidate order as tie break; no RNG calls.
  const chosen=c.safer?valid.reduce((b,q)=>!b||margin(this,q)>margin(this,b)?q:b,null):valid[0];
  this.spawn('paste',...(q=>[q.x,q.y])(chosen||s));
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
 let paintPaste=0,paintBlock=0,paintClipboard=0,combo=0,inkAtViewport=null,seenPaste=new Set();
 for(;i<ticks&&g.mode!=='result';i++){
  const wasPaint=g.windowName==='paint'&&g.mode==='play',hits=g.stats.hits;
  const input=bot.input(g,dt);
  if(wasPaint){
   paintTicks++;if(bot.target?.kind==='paste'&&!bot.target.dead)paintTargetTicks++;
   hostileTicks+=g.entities.filter(e=>!e.dead&&KINDS[e.kind].harm).length;
   const p=g.entities.find(e=>e.kind==='paste'&&!e.dead);
   if(p){pasteAvailableTicks++;if(!seenPaste.has(p.id)){seenPaste.add(p.id);pasteSpawns++;spawnDist+=hypot(p.x-g.player.x,p.y-g.player.y);spawnMargin+=margin(g,p)}}
  }
  g.step(dt,input);
  if(wasPaint)paintHits+=g.stats.hits-hits;
  for(const e of g.events){
   if(wasPaint){if(e.type==='paste')paintPaste++;if(e.type==='wallBlock')paintBlock++;if(e.type==='clipboard')paintClipboard++;}
   if(e.type==='window'&&e.name==='viewport'&&inkAtViewport===null)inkAtViewport=g.player.ink;
   if(e.type==='comboHit')combo++;
  }
  g.events.length=0;
 }
 return {seed,won:g.won,timedOut:g.mode!=='result',window:g.windowName,hits:g.stats.hits,paintTicks,paintHits,paintTargetTicks,pasteAvailableTicks,pasteSpawns,spawnDist,spawnMargin,hostileTicks,paintPaste,paintBlock,paintClipboard,combo,inkAtViewport};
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
  meanInkAtViewport:avg(rows.map(r=>r.inkAtViewport).filter(x=>x!==null)),comboRuns:rows.filter(r=>r.combo>0).length};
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
const trainRows=phase(configs,train,[0,1]),tr=report(trainRows);
const eligible=configs.filter(c=>c.flag&&c.id!=='RC2'&&!c.pressure);
function rank(c){
 const d=policies.map(p=>tr.contrasts[c.id+':'+p+':0']);
 return {id:c.id,minGain:Math.min(...d.map(x=>x.deltaWins)),totalGain:d.reduce((s,x)=>s+x.deltaWins,0),deathDelta:d.reduce((s,x)=>s+x.paintDeathDelta,0)};
}
const ranking=eligible.map(rank).sort((a,b)=>b.minGain-a.minGain||b.totalGain-a.totalGain||a.deathDelta-b.deathDelta||a.id.localeCompare(b.id));
const selected=configs.find(c=>c.id===ranking[0].id);
const holdRows=phase([configs[0],configs[1],selected,configs[4],configs[5],configs[6]].filter((c,i,a)=>a.findIndex(x=>x.id===c.id)===i),hold,[0,1]);
const hr=report(holdRows);
// The chosen candidate only changes PAINT, so VIEWPORT-only must be identical seed-by-seed.
for(const p of policies)for(const seed of hold){
 const a=run(configs[1],seed,p,2),b=run(selected,seed,p,2);
 assert.deepEqual(a,b);
}
const holdD=policies.map(p=>hr.contrasts[selected.id+':'+p+':0']);
const gate=holdD.every(x=>x.deltaWins>=0&&x.paintDeathDelta<=0)&&holdD.some(x=>x.deltaWins>0);
console.log(JSON.stringify({schema:'rc3-paint-research-v1',engine:process.version,v8:process.versions.v8,fingerprint:fingerprint(),configs,policies,trainSeeds:train,holdoutSeeds:hold,ranking,selected:selected.id,gate,viewportOnlyExactPairs:hold.length*policies.length,train:tr,holdout:hr,trainRows,holdoutRows:holdRows},null,2));
