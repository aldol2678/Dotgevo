// RC2 candidate: no tuning selection; compare the same seeds under both flags.
import { readFileSync } from 'node:fs';
import { compare } from './v21-balance.mjs';
import { fingerprint } from '../src/v2/dmath.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
const n=Number(process.argv[2]||400);
if(!Number.isInteger(n)||n<400||n>10000)throw new Error('Choose 400–10000 paired seeds');
const seeds=Array.from({length:n},(_,i)=>i+1);
function summarize(rows){
 const count=(fn)=>rows.filter(fn).length;
 const baseOnly=count(r=>r.base.won&&!r.edit.won),editOnly=count(r=>!r.base.won&&r.edit.won);
 const discordant=baseOnly+editOnly; let p=1;
 if(discordant){let term=Math.pow(0.5,discordant),sum=term;
 for(let i=1;i<=Math.min(baseOnly,editOnly);i++){term*= (discordant-i+1)/i;sum+=term}
 p=Math.min(1,2*sum)}
 const arm=k=>({wins:count(r=>r[k].won),timeouts:count(r=>r[k].timedOut),
  deaths:Object.fromEntries(['txt','paint','viewport'].map(w=>[w,count(r=>!r[k].won&&!r[k].timedOut&&r[k].window===w)])),
  comboRuns:count(r=>r[k].comboHit>0),meanHits:rows.reduce((s,r)=>s+r[k].hits,0)/rows.length});
 return {base:arm('base'),edit:arm('edit'),baseOnly,editOnly,bothWin:count(r=>r.base.won&&r.edit.won),neitherWin:count(r=>!r.base.won&&!r.edit.won),exactPairedP:p};
}
const full=compare(T,seeds),viewport=compare(T,seeds,{startWindow:2});
console.log(JSON.stringify({schema:'rc2-paired-v1',engine:process.version,v8:process.versions.v8,fingerprint:fingerprint(),seedCount:n,seedRange:[1,n],summary:{full:summarize(full),viewport:summarize(viewport)},full,viewport},null,2));
