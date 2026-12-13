import { paperPavilion } from './fold-city-pavilion.js';
import { workshopMeshes } from './workshop-mesh-data.js';
import { BoardCamera } from './camera.js';
import { FoldedCity, COURT, LOOKOUT, ALLEY, LANDING, FOLD_PIN, GATE } from './fold-city.js';
import { readImprint } from './world-export.js';

const $=id=>document.getElementById(id);
let storage=null;
try{storage=sessionStorage;}catch{}
const imprint=readImprint(storage), room=new FoldedCity(imprint.outline);
const seq=new URLSearchParams(location.hash.slice(1));
const ink=seq.has('ink')&&Number.isFinite(Number(seq.get('ink'))) ? Math.max(0,Math.min(1,Number(seq.get('ink')))) : 1;
$('ink-copy').textContent=Math.round(ink*100)+'%';
$('ring').setAttribute('stroke-dasharray',(ink*100)+' 100');
$('ring').style.visibility=ink>0?'visible':'hidden';
$('ring').setAttribute('stroke',ink<.25?'#ffad66':'#8ef2cc');
$('trace-kind').textContent=imprint.player?'PLAYER OUTLINE · PAINT':'DEMO OUTLINE · DIRECT PREVIEW';
const board=$('board'), reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
const cam=new BoardCamera({x:0,y:0,w:980,h:620},{pitchDeg:56,fovDeg:40});
cam.setTilt(1,-.16);
cam.oy+=36;
const P=(x,y,z=20)=>cam.project(x,y,z);
const pts=values=>values.map(v=>{const p=P(...v);return p.x.toFixed(2)+','+p.y.toFixed(2);}).join(' ');
const el=(tag, attrs, into)=>{const p=document.createElementNS('http://www.w3.org/2000/svg',tag);for(const [k,v] of Object.entries(attrs))p.setAttribute(k,v);into.append(p);return p;};
const poly=(pos,cls,into)=>el('polygon',{points:pts(pos),class:cls},into);
const path=(pos,cls,into)=>el('polyline',{points:pts(pos),class:cls},into);
function label(text,x,y,into){const p=P(x,y,24);const t=el('text',{x:p.x,y:p.y,class:'world-label'},into);t.textContent=text;return t;}
const terrain=$('terrain'), buildings=$('buildings');
const accents=el('g',{id:'paper-relief','aria-hidden':'true'},terrain);
function relief(model, box, phases, name) {
  const v=model.v.map(([x,y,z])=>P(box.x+x*box.w,box.y+y*box.h,box.z+z*box.d));
  const faces=model.f.map(f=>f.map(i=>v[i])).filter(([a,b,c])=>
    (b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y)>.04);
  faces.sort((a,b)=>(a[0].y+a[1].y+a[2].y)-(b[0].y+b[1].y+b[2].y));
  const g=el('g',{'data-paper-mesh':name,class:phases},accents);
  for(const f of faces){
    const [a,b,c]=f;
    const k=Math.min(2,Math.abs(b.x-c.x)>8?2:Math.abs(a.y-b.y)>3?1:0);
    const color=['#a78273','#af8f7d','#c7a692'][k];
    el('polygon',{points:f.map(v=>v.x.toFixed(2)+','+v.y.toFixed(2)).join(' '),fill:color,stroke:color,'stroke-width':'.35'},g);
  }
}
relief(workshopMeshes.cliff,{x:91,y:493,w:272,h:56,z:-12,d:24},'deck-crease','cliff');
relief(workshopMeshes.bridge,{x:433,y:310,w:205,h:26,z:-7,d:17},'alley-relief','bridge');
const rect=(r,z=20)=>[[r.x,r.y,z],[r.x+r.w,r.y,z],[r.x+r.w,r.y+r.h,z],[r.x,r.y+r.h,z]];
function slab(r,style){
  const [a,b,c,d]=rect(r);
  poly([d,c,[c[0],c[1],0],[d[0],d[1],0]],'paper-side',terrain);
  poly([b,c,[c[0],c[1],0],[b[0],b[1],0]],'paper-side east',terrain);
  poly([a,b,c,d],style,terrain);
}
slab(COURT,'paper-ground');
slab(ALLEY,'open-lane');
slab(LOOKOUT,'paper-ground side-lane');
slab(LANDING,'plaza-base');
const outline=room.plaza.map(p=>[p.x,p.y,24]);
poly(outline.map(([x,y])=>[x,y,19]),'plaza-shadow',terrain);
poly(outline,'plaza',terrain).setAttribute('data-source',imprint.player?'player':'demo');
$('plaza-mask').setAttribute('points',pts(outline));
const plazaInk=el('g',{'clip-path':'url(#plaza-clip)',class:'plaza-ink'},terrain);
for(let i=0;i<9;i++) path([[570,129+i*31,25],[915,129+i*31,25]],'guide-rule',plazaInk);
for(let i=0;i<7;i++) path([[585+i*47,106,25],[585+i*47,442,25]],'survey-rule',plazaInk);
path([...outline,outline[0]],'plaza-stitch',terrain);
for(let i=0;i<8;i++) path([[122,159+39*i,21],[365,159+39*i,21]],'guide-rule',terrain);
path([[78,143,21],[78,522,21],[376,522,21]],'deck-seam',terrain);
path([[98,143,21],[98,511,21]],'deck-seam faint',terrain);
for(const [x,y] of [[76,149],[76,516],[385,515],[386,149]]){
  const a=P(x,y,23);el('circle',{cx:a.x,cy:a.y,r:2.7,class:'registration-dot'},terrain);
}
path([[182,434,22],[390,434,22],[512,437,22]],'route-dash',terrain);
path([[185,271,22],[381,271,22]],'route-dash primary',terrain);
label('01 / ENTRY COURT',86,296,terrain);label('02 / LOOKOUT',409,429,terrain);
label('03 / FOLDED PLAZA',626,385,terrain).classList.add('on-dark');
// Folded cardstock landmark, out of the alley's approach and independent of PAINT geometry.
function pavilion() {
  const x=128,y=174,w=123,d=72,h=148;
  poly(rect({x:x-8,y:y+6,w:w+24,h:d+12},22),'house-anchor',terrain);
  const surface=el('g',{'data-paper-mesh':'pavilion','aria-hidden':'true'},buildings);
  const world=paperPavilion.v.map(([a,b,c])=>[x+a*w,y+(1-b)*d,22+c*h]);
  const pixels=world.map(p=>P(...p));
  const paints=['#756281','#9a7b9c','#bb91af','#d6acc1','#efc9cc','#ffe1cc'];
  const litFaces=[];
  for(const [i,j,k] of paperPavilion.f) {
    const [a,b,c]=[pixels[i],pixels[j],pixels[k]];
    if((b.x-a.x)*(c.y-a.y)-(c.x-a.x)*(b.y-a.y)<.035)continue;
    const [u,v,q]=[world[i],world[j],world[k]];
    const [e,f,g]=v.map((n,t)=>n-u[t]),[l,m,n]=q.map((k,t)=>k-u[t]);
    const normal=[f*n-g*m,g*l-e*n,e*m-f*l];
    const [nx,ny,nz]=normal.map(n=>n/(Math.hypot(...normal)||1));
    const tone=Math.max(0,Math.min(5,Math.round(2.8+2.3*(.44*nx-.38*ny-.81*nz))));
    const depth=[u,v,q].reduce((sum,[x,y,z])=>sum+cam._raw(x,y,z).d,0);
    litFaces.push({depth,points:[a,b,c].map(p=>[p.x.toFixed(2),p.y.toFixed(2)].join(',')).join(' '),fill:paints[tone]});
  }
  for(const {points,fill} of litFaces.sort((a,b)=>b.depth-a.depth)) {
    el('polygon',{points,fill,stroke:fill,'stroke-width':'.45'},surface);
  }
}
pavilion();
const gate=$('gate'), ghost=$('ghost'), trace=$('trace'), dot=$('dot');
const pin=P(FOLD_PIN.x,FOLD_PIN.y,22);
$('pin').setAttribute('transform', 'translate('+pin.x+' '+pin.y+')');
const exit=P(room.exit.x,room.exit.y,28);
$('finish').setAttribute('transform','translate('+exit.x+' '+exit.y+')');
function house(x,y,w,d,h,style) {
  poly(rect({x:x-5,y:y-4,w:w+10,h:d+8},24),'house-anchor',terrain);
  const group=el('g',{class:'folded-house '+style},buildings);
  function redraw(scale) {
    const z=24 + h*scale, peak=z+19*scale;
    const a=[x,y,24],b=[x+w,y,24],c=[x+w,y+d,24],p=[x,y+d,24];
    group.replaceChildren();
    poly([a,b,[x+w,y,z],[x,y,z]],'house-side',group);
    poly([b,c,[x+w,y+d,z],[x+w,y,z]],'house-east',group);
    poly([p,c,[x+w,y+d,z],[x,y+d,z]],'house-front',group);
    poly([[x,y+d,z],[x+w,y+d,z],[x+w,y+d/2,peak],[x,y+d/2,peak]],'house-roof',group);
    poly([[x,y,z],[x+w,y,z],[x+w,y+d/2,peak],[x,y+d/2,peak]],'house-roof under',group);
    if(scale>.8) {
      for(let i=0;i<3;i++) path([[x+8+i*10,y+d+1,z-9],[x+8+i*10,y+d+1,z-18]],'windows',group);
    }
  }
  return redraw;
}
// Four boundary samples follow the actual PAINT silhouette; buildings are decorative.
const corners=[[1,0],[-1,0],[0,-1],[0,1]];
const rows=corners.map(([dx,dy],i)=>{
  const p=room.plaza.reduce((a,b)=>a.x*dx+a.y*dy>b.x*dx+b.y*dy?a:b);
  const x=p.x*.78+room.exit.x*.22, y=p.y*.78+room.exit.y*.22;
  return house(Math.max(566,Math.min(892,x-21)),Math.max(90,Math.min(498,y-17)),42,34,49+18*(i%3),['rose','gold','indigo','rose'][i]);
});
house(476,460,39,29,58,'indigo')(1);
function wall(f) {
  const a=Math.PI*.5*f, x=GATE.x+GATE.length*Math.sin(a),z=20+GATE.length*Math.cos(a);
  return [[GATE.x,GATE.y,20],[GATE.x,GATE.y+GATE.h,20],[x,GATE.y+GATE.h,z],[x,GATE.y,z]];
}
const moves={KeyW:'up',ArrowUp:'up',KeyA:'left',ArrowLeft:'left',KeyS:'down',ArrowDown:'down',KeyD:'right',ArrowRight:'right'};
const held=new Set();
function apply(){if(room.apply())board.focus({preventScroll:true});}
$('apply').addEventListener('click',apply);
$('cancel').addEventListener('click',()=>{if(room.cancel())board.focus({preventScroll:true});});
window.addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey)return;
  if(moves[e.code]){e.preventDefault();held.add(moves[e.code]);}
  if(e.code==='Enter'&&!e.repeat&&!e.target.closest('button,a'))apply();
  if(e.code==='Escape'&&room.cancel())board.focus({preventScroll:true});
});
window.addEventListener('keyup',e=>held.delete(moves[e.code]));
window.addEventListener('blur',()=>held.clear());
const copy={
 select:['Find the blocked alley','Draw a loop around the fold pin. The lower alley leads to a lookout.'],
 preview:['Review wall fold','Only the selected wall changes. Apply it, or choose again.'],
 fold:['Folding the wall','The old wall becomes the entry ramp.'],
 walk:['Enter the plaza','Follow the newly opened upper alley to the beacon.'],
 done:['World exported','You reached the world formed from the PAINT outline.'],
};
let last=performance.now(),accum=0,phase,popup=-1,fold=-1;
function frame(now){
  accum+=Math.min(.08,(now-last)/1000);last=now;
  while(accum>=1/60){
    room.step(1/60,Number(held.has('right'))-Number(held.has('left')),Number(held.has('down'))-Number(held.has('up')));
    accum-=1/60;
  }
  const t=reduced?1:Math.min(1,room.time/.70);
  if(t!==popup){popup=t;for(const draw of rows)draw(1-(1-t)**3);}
  if(phase!==room.phase){
    phase=room.phase;
    document.body.dataset.phase=phase;
    $('step').textContent=copy[phase][0];$('objective').textContent=copy[phase][1];
    if (phase==='done'&&!imprint.player)$('objective').textContent='You reached the plaza built from the demo outline.';
    $('edit-actions').hidden=phase!=='preview';
    $('export-again').hidden=phase!=='done';
    $('selected').setAttribute('points',phase==='preview'?pts(room.selection.map(({x,y})=>[x,y,22])):'');
  }
  if(fold!==room.hinge){fold=room.hinge;gate.setAttribute('points',pts(wall(reduced&&room.phase==='fold'?1:fold)));}
  ghost.setAttribute('points',phase==='preview'?pts(wall(1)):'');
  trace.setAttribute('points',phase==='select'?pts([...room.trail.points,room].map(({x,y})=>[x,y,22])):'');
  const pt=P(room.x,room.y,27);
  dot.setAttribute('transform','translate('+pt.x+' '+pt.y+')');
  dot.dataset.boardX=room.x; dot.dataset.boardY=room.y;
  if(phase!=='done')requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
