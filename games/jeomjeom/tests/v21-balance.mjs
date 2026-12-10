// Same deterministic policy in both arms; edit tools can only be chosen when present.
import { CoreGame } from '../src/v2/core.js';
import { LassoBot } from '../src/v2/bot.js';
class EditPolicy extends LassoBot {
  _pick(g) {
    const active=g.entities.filter(e=>!e.dead);
    const exit=active.find(e=>e.kind==='findbox'||e.kind==='new3d');if(exit)return exit;
    const ext=active.find(e=>e.kind==='extrude');
    if(ext&&g.edit?.comboWall(ext.x,ext.y))return ext;
    const tool=active.find(e=>e.kind==='fold')||active.find(e=>e.kind==='paste');
    return tool||super._pick(g);
  }
}
export function runArm(T,seed,foldcut,{god=false,startWindow=0,maxSeconds=240}={}) {
  const g=new CoreGame(T,{seed,foldcut,god,startWindow}),bot=new EditPolicy();
  const counts={clipboard:0,paste:0,foldDone:0,wallBlock:0,wallErase:0,foldExtrude:0,comboHit:0};
  g.start();let steps=0;
  for(;steps<maxSeconds*60&&g.mode!=='result';steps++){
    g.step(1/60,bot.input(g,1/60));
    for(const e of g.events)if(Object.hasOwn(counts,e.type))counts[e.type]++;
    g.events.length=0;
  }
  return {seed,won:g.won,timedOut:g.mode!=='result',seconds:+g.time.toFixed(2),ticks:steps,window:g.windowName,hits:g.stats.hits,bossHits:g.stats.bossHits,score:g.score,...counts};
}
export function compare(T,seeds,opts={}) {
  return seeds.map(seed=>({seed,base:runArm(T,seed,false,opts),edit:runArm(T,seed,true,opts)}));
}
