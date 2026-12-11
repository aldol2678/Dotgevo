import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { CoreGame } from '../src/v2/core.js';
import { FoldCut } from '../src/v2/foldcut.js';
import { editStatus } from '../src/v2/edit-status.js';
import { COPY } from '../src/v2/copy.js';
const T=JSON.parse(readFileSync(new URL('../balance.json',import.meta.url),'utf8')).v2,F=T.FOLD_CUT;
const mats=k=>Array.from({length:3},()=>({kind:k}));
const g=(i=1)=>{const v=new CoreGame(T,{seed:7,startWindow:i,foldcut:true});v.start();v.entities=[];return v;};
test('selected cooldown is 2.5 seconds; life and distance preserved',()=>{
  assert.equal(F.PASTE_CD_S,2.5);assert.equal(F.WALL_LIFE_S,8);assert.equal(F.PASTE_DISTANCE,180);
  const e=new FoldCut(F);e.collect(mats('pixel'),'paint');e.paste(500,300,{dirX:1,dirY:0},T.ARENA);
  e.collect(mats('pixel'),'paint');e.tick(2.49);assert.equal(e.canPaste(),false);e.tick(.01);assert.equal(e.canPaste(),true);
});
test('clipboard distinguishes window, ready, cooldown and wall cap without mutation',()=>{
  const v=g(),e=v.edit;
  assert.equal(editStatus(v).text,COPY.sprite.clipboardPaint);e.collect(mats('pixel'),'paint');
  assert.equal(editStatus(v).text,COPY.sprite.clipboardReady);
  e.paste(500,300,v.player,v.arena);e.collect(mats('pixel'),'paint');
  assert.equal(editStatus(v).text,COPY.sprite.clipboardWait(2.5));
  e.tick(2.5);e.paste(700,300,v.player,v.arena);e.collect(mats('pixel'),'paint');
  const before=e.snapshot();assert.equal(editStatus(v).text,COPY.sprite.clipboardLimit);assert.deepEqual(e.snapshot(),before);
  assert.equal(editStatus(g(2)).text,COPY.sprite.clipboardViewport);assert.equal(editStatus(g(0)),null);
});
test('combo guidance needs live boss and completed surviving folded wall',()=>{
  const v=g(2),e=v.edit;e.collect(mats('cube'),'viewport');const w=e.paste(500,300,v.player,v.arena);
  e.startFold(w.id,v.arena);v.boss={dead:false};assert.equal(editStatus(v).combo,false);
  e.tick(F.FOLD_S);assert.equal(editStatus(v).combo,true);v.boss.dead=true;assert.equal(editStatus(v).combo,false);
  v.boss=null;assert.equal(editStatus(v).combo,false);
});
