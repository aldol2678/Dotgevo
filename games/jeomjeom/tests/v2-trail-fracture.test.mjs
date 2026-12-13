import test from 'node:test';
import assert from 'node:assert/strict';
import { Renderer } from '../src/v2/render.js';
import { Trail } from '../src/v2/lasso.js';

function setup(reducedMotion = true, windowName = 'paint') {
  const t = new Trail({ life: 5 });
  t.reset(0, 0);
  for (let x = 12; x <= 120; x += 12) t.update(.01, x, 0);
  const sparks = [];
  const renderer = Object.assign(Object.create(Renderer.prototype), {
    g: { windowName, player:{x:126,y:0}, trail:t },
    cam: { project:(x,y)=>({x,y,s:1}) },
    tools: { consume() {} },
    foldFx: { consume() {} },
    particles: { ring(...args) { sparks.push(['ring', ...args]); }, burst(...args) { sparks.push(['burst', ...args]); } },
    clock: 0,
    reducedMotion,
  });
  const strokes = [];
  const ctx = {
    beginPath() { this.path=[]; }, moveTo(x,y) { this.path.push([x,y]); },
    lineTo(x,y) { this.path.push([x,y]); },
    arc() {}, fill() {}, setLineDash() {}, save() {}, restore() {}, translate() {}, rotate() {},
    stroke() { strokes.push({ strokeStyle:this.strokeStyle,width:this.lineWidth,path:this.path }); },
  };
  const paint = () => {
    strokes.length=0; renderer._trail(ctx);
    return [...strokes];
  };
  const hit = () => {
    const cut = t.cutBy(48,1,3,{soften:true});
    assert.ok(cut.nicked);
    renderer.consume([{ type:'trailNick', x:cut.x, y:cut.y }]);
  };
  return { t, renderer, paint, hit, sparks };
}

test('guarded ink has a continuous thick orange outline under its original center, through the tip', () => {
  const { t, paint, hit } = setup();
  assert.ok(paint().every(stroke=>stroke.width<11));
  hit();
  const [line,...ink] = paint();
  assert.equal(line.strokeStyle,'#e66b22');
  assert.equal(line.width,11);
  assert.deepEqual(line.path[0],[0,0]);
  assert.deepEqual(line.path.at(-1),[126,0]);
  assert.ok(line.path.every(([,y])=>y===0),'continuous outline follows the unmodified ink');
  assert.ok(ink.every(stroke=>stroke.width<line.width),'original ink draws afterward, narrower than the outline');
  assert.deepEqual(ink.filter(s => s.path.length).at(-1).path,[[120,0],[126,0]]);
  assert.ok(t.cutBy(84,1,3,{soften:true}).removed);
  assert.equal(t.visibleNick,null);
  const suffix = paint()[0];
  assert.equal(suffix.strokeStyle,'#e66b22');
  assert.ok(suffix.path[0][0]>0,'cut removes the old prefix from both ink and border');
  t.reset(0,0);
  for (let x = 12; x <= 120; x += 12) t.update(.01,x,0);
  assert.ok(paint().every(stroke=>stroke.width<11));
});

test('absorbing the first shot pulses once along the whole trail and keeps the localized spark', () => {
  const { renderer, paint, hit, sparks } = setup(false,'viewport');
  hit();
  const bright = paint()[0];
  assert.equal(bright.width,15);
  assert.equal(bright.strokeStyle,'rgb(255,191,103)');
  assert.equal(sparks.length,2);
  assert.ok(sparks[0][1]>0 && sparks[0][1]<126,'spark is local, not at the dot');
  renderer.clock=.09;
  assert.ok(paint()[0].width>11 && paint()[0].width<bright.width);
  renderer.clock=.20;
  assert.equal(paint()[0].width,11);
  assert.equal(paint()[0].strokeStyle,'#ff8638');
  renderer.clock=.75;
  assert.equal(paint()[0].width,11,'no periodic flashes after the pulse');
});

test('reduced motion keeps a solid static orange outline without effects', () => {
  const { renderer, paint, hit, sparks } = setup(true,'viewport');
  hit();
  const before = paint()[0];
  renderer.clock=.08;
  assert.deepEqual(paint()[0],before);
  assert.equal(before.strokeStyle,'#ff8638');
  assert.equal(before.width,11);
  assert.deepEqual(sparks,[]);
});

test('first-loop notices prioritize damage over incidental fading and respect reduced motion', () => {
  const { renderer } = setup();
  renderer.consume([{ type:'trailNick' }, { type:'trailFade' }]);
  assert.match(renderer.notice.text, /DAMAGED/);
  renderer.consume([{ type:'trailCut', x:10, y:20 }, { type:'trailFade' }]);
  assert.match(renderer.notice.text, /LINE CUT/);
  renderer.consume([{ type:'hit', by:'glyph', blocked:10, lost:0, x:10, y:20 }]);
  assert.match(renderer.notice.text, /LETTER · SHIELD -10/);
  renderer.clock += 2;
  renderer.consume([{ type:'trailFade' }]);
  assert.match(renderer.notice.text, /FADED/);
});

test('the blue ring follows the upgraded snap radius and the timer uses the current pen life', () => {
  const { renderer, t } = setup(true, 'txt');
  Object.assign(renderer.g, { arena: {x:0,y:0,w:1200,h:600}, stats: {loops:0} });
  t.reset(200,200);
  for (let x=215; x<=320; x+=15) t.update(0, x, 200);
  for (let y=215; y<=320; y+=15) t.update(0, 320, y);
  renderer.g.player = { x:320, y:320 };
  const radii = [], labels = [];
  const ctx = new Proxy({
    arc(x,y,r) { radii.push(r); },
    fillText(label) { labels.push(label); },
  }, { get: (target, key) => target[key] ?? (()=>{}) });
  renderer._trail(ctx);
  assert.ok(radii.includes(40));
  assert.deepEqual(labels, ['5.0s']);
  radii.length = 0;
  t.o.snap = 52;
  t.update(1,320,320);
  renderer._trail(ctx);
  assert.ok(radii.includes(52));
  assert.equal(labels.at(-1), '4.0s');
});
