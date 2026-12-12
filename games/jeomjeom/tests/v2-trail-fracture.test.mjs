import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/v2/render.js';
import { Trail } from '../src/v2/lasso.js';

function setup() {
  const t = new Trail({ life: 5 });
  t.reset(0, 0);
  for (let x = 12; x <= 120; x += 12) t.update(.01, x, 0);
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    g: { windowName:'paint', player:{x:126,y:0}, trail:t },
    cam: { project:(x,y)=>({x,y,s:1}) },
    clock: 0,
    reducedMotion: true,
  });
  const strokes = [];
  const ctx = {
    beginPath() { this.path=[]; }, moveTo(x,y) { this.path.push([x,y]); },
    lineTo(x,y) { this.path.push([x,y]); },
    arc() {}, save() {}, restore() {}, translate() {}, rotate() {},
    stroke() { strokes.push({ strokeStyle:this.strokeStyle,width:this.lineWidth,path:this.path }); },
  };
  const highlight = () => {
    strokes.length=0;
    renderer._trail(ctx);
    return strokes.find(s=>s.strokeStyle==='#bd732c' && s.width===1.5);
  };
  return { t, highlight };
}

test('the first guarded shot traces a fine fracture along the intact stroke, only until a new stroke', () => {
  const { t, highlight } = setup();
  assert.equal(highlight(),undefined);
  assert.ok(t.cutBy(48,1,3,{soften:true}).nicked);
  const line = highlight();
  assert.ok(line,'the entire damaged stroke has one visible accent');
  assert.deepEqual(line.path[0],[0,0]);
  assert.deepEqual(line.path.at(-1),[126,0]);
  assert.ok(line.path.some(([,y])=>y!==0),'a subtle zigzag, not a solid recolor');
  assert.ok(t.cutBy(84,1,3,{soften:true}).removed);
  assert.equal(t.visibleNick,null);
  assert.ok(highlight(),'the surviving suffix is still spent');
  t.reset(0,0);
  for (let x = 12; x <= 120; x += 12) t.update(.01,x,0);
  assert.equal(highlight(),undefined);
});
