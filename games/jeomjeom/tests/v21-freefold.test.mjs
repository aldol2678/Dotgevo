import assert from 'node:assert/strict';
import test from 'node:test';
import { area, validConvex, splitFace, foldPreview, previewProjector, FACES } from '../src/freefold/geometry.js';
const point=(x,y)=>({x,y});
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} vs ${b}`);
const d3=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y,(a.z||0)-(b.z||0));
test('preset faces are convex and either winding is valid',()=>{
  for(const poly of Object.values(FACES)){assert.ok(validConvex(poly));assert.ok(validConvex([...poly].reverse()));}
});
test('rejects concave, crossing, duplicate and nonfinite faces',()=>{
  for(const p of [[point(0,0),point(4,0),point(2,1),point(4,4),point(0,4)],[point(0,0),point(4,4),point(0,4),point(4,0)],[point(0,0),point(4,0),point(4,0),point(0,4)],[point(0,0),point(Infinity,0),point(0,4)]])assert.equal(validConvex(p),false);
});
test('axis splits all presets with area conserved in either direction',()=>{
  for(const poly of Object.values(FACES))for(const [a,b] of [[point(200,0),point(200,400)],[point(0,200),point(400,200)],[point(0,0),point(400,400)]]){
    const s=splitFace(poly,a,b);assert.ok(s.ok);near(area(s.positive)+area(s.negative),area(poly));
    const r=splitFace(poly,b,a);assert.ok(r.ok);near(area(r.positive),area(s.negative));
  }
});
test('short, tangent, edge, tiny sliver and incomplete strokes rejected',()=>{
  const p=FACES.square;
  for(const [a,b] of [[point(0,0),point(0,0)],[point(0,80),point(400,80)],[point(0,20),point(400,20)],[point(80.5,0),point(80.5,400)],[point(200,100),point(200,300)]])assert.equal(splitFace(p,a,b).ok,false);
});
test('both fold sides preserve every edge length and hinge at 0 to 180 degrees',()=>{
  const s=splitFace(FACES.hexagon,point(0,40),point(400,360));assert.ok(s.ok);
  for(const side of [-1,1])for(const angle of [0,15,45,90,135,180]){
    const g=foldPreview(s,angle,side),source=side===1?s.positive:s.negative;
    for(let i=0;i<source.length;i++)for(let j=0;j<source.length;j++)near(d3(source[i],source[j]),d3(g.moving[i],g.moving[j]));
    for(const p of g.axis){assert.ok(g.moving.some(q=>d3(p,q)<1e-6));assert.ok(g.fixed.some(q=>d3(p,q)<1e-6));}
    assert.ok(g.moving.every(p=>p.z>=-1e-7&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Number.isFinite(p.z)));
  }
});
test('180 degree fold reflects the moving face, invalid angles reject',()=>{
  const s=splitFace(FACES.square,point(200,0),point(200,400)),g=foldPreview(s,180,1);
  for(let i=0;i<g.moving.length;i++){near(g.moving[i].x,400-s.positive[i].x);near(g.moving[i].y,s.positive[i].y);near(g.moving[i].z,0);}
  for(const angle of [-1,181,NaN,Infinity])assert.equal(foldPreview(s,angle,1),null);
});
test('seeded crease sweep conserves area and geometry without modifying source',()=>{
  const p=FACES.hexagon,before=JSON.stringify(p);
  for(let i=0;i<180;i++){const t=i*Math.PI/180,a=point(200+290*Math.cos(t),200+290*Math.sin(t)),b=point(200-290*Math.cos(t),200-290*Math.sin(t));
    const s=splitFace(p,a,b);assert.ok(s.ok);near(area(s.positive)+area(s.negative),area(p));
    const g=foldPreview(s,i,1);assert.ok(g.moving.every(q=>Number.isFinite(q.z)));
  }assert.equal(JSON.stringify(p),before);
});

test('extreme coordinates, nonfinite axes, and faces over the vertex cap reject',()=>{
  assert.equal(validConvex([point(1e308,0),point(0,1e308),point(-1e308,0)]),false);
  assert.equal(splitFace(FACES.square,point(1e308,0),point(-1e308,0)).ok,false);
  assert.equal(splitFace(FACES.square,point(NaN,0),point(0,400)).ok,false);
  assert.equal(validConvex(Array.from({length:33},(_,i)=>point(100*Math.cos(i*2*Math.PI/33),100*Math.sin(i*2*Math.PI/33)))),false);
});
test('32 vertex face, offset crease, reverse axis and stable preview fit at all angles',()=>{
  const poly=Array.from({length:32},(_,i)=>point(200+140*Math.cos(i*2*Math.PI/32),200+140*Math.sin(i*2*Math.PI/32)));
  assert.ok(validConvex(poly));
  for(const p of [...Object.values(FACES),poly])for(const x of [100,120,200,280,300]){
    const s=splitFace(p,point(x,0),point(x,400));if(!s.ok)continue;
    near(area(s.positive)+area(s.negative),area(p));const project=previewProjector(p,s);
    for(const side of [-1,1])for(let angle=0;angle<=180;angle+=5){
      const g=foldPreview(s,angle,side);
      for(const v of [...g.fixed,...g.moving,...g.axis]){
        const q=project(v);assert.ok(q.x>=23.99999&&q.x<=376.00001&&q.y>=23.99999&&q.y<=376.00001);
      }
    }
  }
});
test('translation of small valid face does not lose area through cancellation',()=>{
 const poly=FACES.square.map(p=>point(p.x+900000,p.y+900000));
 near(area(poly),area(FACES.square));assert.ok(validConvex(poly));
 const s=splitFace(poly,point(900200,900000),point(900200,900400));assert.ok(s.ok);
 near(area(s.positive)+area(s.negative),area(poly));
});
