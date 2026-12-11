import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {CoreGame} from '../src/v2/core.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2;
test('paint and crumb crossing a wall before same-tick arena culling still damage wall',()=>{
 for(const [startWindow,kind,shot] of [[1,'pixel','paint'],[2,'cube','crumb']]){
  const g=new CoreGame(T,{seed:7,startWindow,foldcut:true});g.start();g.entities=[];
  g.edit.collect(Array.from({length:3},()=>({kind})),g.windowName);
  const w=g.edit.paste(500,300,{dirX:1,dirY:0},g.arena);
  const e=g.spawn(shot,450,300,{vx:60000,vy:0});g._updateEntities(1/60);
  assert.equal(e.dead,true);assert.equal(w.hp,4);
  assert.equal(g.events.filter(e=>e.type==='wallBlock').length,1);
 }
});
