// Run: node games/jeomjeom/tests/v21-balance-lab.mjs > m5.json
import { readFileSync } from 'node:fs';
import { runArm } from './v21-balance.mjs';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
const candidates=[['M4',8,4,180],['LIFE',12,4,180],['COOLDOWN',8,2.5,180],['NEAR',8,4,130],['COMBINED',12,2.5,130],['MODERATE',10,3,150],['LONG',16,3,150]];
const train=Array.from({length:30},(_,i)=>i+1),hold=Array.from({length:30},(_,i)=>i+31);
const cfg=([name,life,cd,dist])=>({...T,FOLD_CUT:{...T.FOLD_CUT,WALL_LIFE_S:life,PASTE_CD_S:cd,PASTE_DISTANCE:dist}});
function med(xs){if(!xs.length)return null;const v=xs.slice().sort((a,b)=>a-b);return +((v[(v.length-1)>>1]+v[v.length>>1])/2).toFixed(2)}
function stats(a){const wins=a.filter(r=>r.won);return {wins:wins.length,timeout:a.filter(r=>r.timedOut).length,medianClearSeconds:med(wins.map(r=>r.seconds)),meanHits:+(a.reduce((s,r)=>s+r.hits,0)/a.length).toFixed(2),reachedViewport:a.filter(r=>r.window==='viewport').length,uses:Object.fromEntries(['clipboard','paste','foldDone','wallBlock','wallErase','foldExtrude','comboHit'].map(x=>[x,a.reduce((s,r)=>s+r[x],0)])),runsWithCombo:a.filter(r=>r.comboHit>0).length}}
function arm(T,seeds,edit){return {full:seeds.map(seed=>runArm(T,seed,edit)),viewport:seeds.map(seed=>runArm(T,seed,edit,{startWindow:2}))}}
function sum(x){return {full:stats(x.full),viewport:stats(x.viewport)}}
const baseline=arm(T,train,false),trial=candidates.map(c=>({config:c,rows:arm(cfg(c),train,true)}));
const results=trial.map(x=>({config:x.config,...sum(x.rows)}));
const best=results.slice().sort((a,b)=>(b.full.wins-a.full.wins)||(b.viewport.wins-a.viewport.wins)||(b.full.runsWithCombo-a.full.runsWithCombo)||(a.full.meanHits-b.full.meanHits))[0].config;
const holdout={base:arm(T,hold,false),m4:arm(cfg(candidates[0]),hold,true),selected:arm(cfg(best),hold,true)};
console.log(JSON.stringify({summaries:{trainBase:sum(baseline),train:results,selected:best,holdout:Object.fromEntries(Object.entries(holdout).map(([k,v])=>[k,sum(v)]))},trainBase:baseline,train:trial,holdout},null,2));
