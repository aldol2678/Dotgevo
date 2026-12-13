import test from 'node:test';
import assert from 'node:assert/strict';
import { saveImprint, readImprint, validOutline } from '../src/v2/world-export.js';
import { FoldedCity } from '../src/v2/fold-city.js';
const points=[{x:-.47,y:-.29},{x:.17,y:-.48},{x:.44,y:-.04},{x:.21,y:.38},{x:-.42,y:.22}];
const dt=1/60;
const walk=(r,x,y,n)=>{for(let i=0;i<n;i++)r.step(dt,x,y)};
function loop(r){
  walk(r,0,-1,33);walk(r,1,0,38);walk(r,0,1,30);walk(r,-1,0,38);walk(r,0,-1,25);
}
test('preserves the player outline, clears bad carry, and labels fallback',()=>{
  const bag=new Map(),s={setItem:(k,v)=>bag.set(k,v),getItem:k=>bag.get(k),removeItem:k=>bag.delete(k)};
  assert.ok(saveImprint(s,points));
  assert.deepEqual(readImprint(s),{outline:points,player:true});
  assert.equal(new FoldedCity(readImprint(s).outline).plaza.length, points.length);
  assert.equal(validOutline([{x:NaN,y:0},...points]),null);
  assert.ok(!saveImprint(s,null));
  assert.equal(readImprint(s).player,false);
});
test('lookout is available, preview never unlocks collision, fold opens plaza only on completion',()=>{
  const r=new FoldedCity(points);
  assert.equal(r.canWalk(490,450),true);
  assert.equal(r.canWalk(580,450),false);
  assert.equal(r.canWalk(500,270),false);
  loop(r);
  assert.equal(r.phase,'preview');
  assert.equal(r.canWalk(500,270),false);
  assert.ok(r.cancel());
  assert.equal(r.phase,'select');
  r.x=190;r.y=360;r.trail.reset(r.x,r.y);
  loop(r);
  assert.ok(r.apply());
  walk(r,0,0,18);
  assert.equal(r.canWalk(500,270),false);
  walk(r,0,0,20);
  assert.equal(r.canWalk(500,270),true);
  while(r.y<r.exit.y-2)r.step(dt,0,1);
  while(r.y>r.exit.y+2)r.step(dt,0,-1);
  walk(r,1,0,130);
  assert.equal(r.phase,'done');
});
