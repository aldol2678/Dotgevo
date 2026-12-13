import { workshopMeshes } from './workshop-mesh-data.js';
import { BoardCamera } from './camera.js';
import { NEAR, FAR, RAILS, BRIDGE, EXIT } from './workshop.js';

const camera = new BoardCamera({x:0, y:0, w:980, h:540}, { pitchDeg:49, fovDeg:39 });
camera.setTilt(1, -.22);
camera.oy += 58; // Leave negative space; cliff cuts continue off the lower frame.
const stops = [[28,-37],[133,-37],[148,-22],[213,-22],[229,-2],[295,-2],[310,20],[357,20],[373,42],[400,48]];
const xEnd = BRIDGE.x + BRIDGE.w;
const profile = x => {
  if (x >= xEnd) return 60;
  if (x >= BRIDGE.x) return 48 + 12 * (x - BRIDGE.x) / BRIDGE.w;
  for (let i = 1; i < stops.length; i++) {
    const [b,hb] = stops[i], [a,ha] = stops[i - 1];
    if (x <= b) return ha + (hb - ha) * Math.max(0,x-a)/(b-a);
  }
  return 48;
};
export const projected = (x, y, lift = 0) => camera.project(x,y,profile(x) + lift);
const Point = (x,y,z) => ({x,y,z});
const cut = (r, lift = 0) => [
  [r.x,r.y], [r.x+r.w,r.y], [r.x+r.w,r.y+r.h], [r.x,r.y+r.h],
].map(([x,y]) => Point(x,y,profile(x)+lift));
const depth = (p,z) => Point(p.x,p.y,z);
const xy = ({x,y}) => x.toFixed(2) + ',' + y.toFixed(2);
const point = p => camera.project(p.x,p.y,p.z);
const polygonPoints = pts => pts.map(p=>xy(point(p))).join(' ');
const linePoints = pts => pts.map(p=>xy(projected(p.x,p.y,2))).join(' ');

export function buildStage(board) {
  const query = id => board.querySelector('#'+id);
  const svg = (tag, attrs, parent) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [k,v] of Object.entries(attrs)) el.setAttribute(k,v);
    parent.append(el); return el;
  };
  const poly = (pts,klass,parent,extra={}) => svg('polygon',{points:polygonPoints(pts),class:klass,...extra},parent);
  const line = (pts,klass,parent) => svg('polyline',{points:polygonPoints(pts),class:klass},parent);
  const place = (el,s) => el.setAttribute('transform','translate('+xy(s).replace(',',' ')+')');
  const word = (x,y,copy,parent,klass='map-text') => {
    const s=projected(x,y,4), el=svg('text',{x:s.x,y:s.y,class:klass},parent);
    el.textContent=copy; return el;
  };
  function cast(model, map, target, palette) {
    const coords = model.v.map(v=>map(...v));
    const fragments = model.f.map(f=>f.map(i=>coords[i]));
    fragments.sort((a,b)=>(a[0].y+a[1].y+a[2].y)-(b[0].y+b[1].y+b[2].y));
    for (const f of fragments) {
      const ab=f[1].x-f[0].x, cd=f[2].x-f[0].x;
      const signed=ab*(f[2].y-f[0].y)-cd*(f[1].y-f[0].y);
      if (signed < .03) continue;
      const band=Math.min(palette.length-1,Math.floor(Math.abs(ab-cd)/9));
      svg('polygon',{points:f.map(xy).join(' '),fill:palette[band],stroke:palette[band],class:'workshop-cast'},target);
    }
  }
  const sample=document.getElementById('mesh-sample');
  if (sample) {
    cast(workshopMeshes.cliff,(x,y,z)=>({x:5+x*35+y*8,y:19+y*15-z*12}),sample,['#a798cd','#8d7bb8','#ae9cd6']);
    cast(workshopMeshes.bridge,(x,y,z)=>({x:49+x*37+y*7,y:28+y*11-x*11-z*8}),sample,['#a895ce','#9480bf','#c7b8e4']);
  }
  const world = query('land'), rails=query('rail'), tile=query('tile');
  // A single continuous deep cut fills behind the cliff walls, with only three paper facets.
  const throatA=point(Point(336,126,11)), throatB=point(Point(679,126,16));
  const pit = [throatA,throatB,{x:971,y:640},{x:245,y:640}];
  svg('polygon',{points:pit.map(xy).join(' '),class:'gorge-base'},world);
  const centre=point(Point(530,245,-39));
  svg('polygon',{points:[throatA,centre,{x:452,y:640},{x:245,y:640}].map(xy).join(' '),class:'gorge-facet near-facet'},world);
  svg('polygon',{points:[throatB,centre,{x:672,y:640},{x:971,y:640}].map(xy).join(' '),class:'gorge-facet far-facet'},world);
  svg('polygon',{points:pit.map(xy).join(' '),fill:'url(#gorge-fade)'},world);
  const face = (a,b,low,k,parent) => poly([a,b,depth(b,low),depth(a,low)],k,parent);
  const paperLayers = (a,b,bottom,parent) => {
    const a1=Point(a.x,a.y,a.z-5), b1=Point(b.x,b.y,b.z-5);
    face(a,b,bottom,'cliff-face',parent);
    face(a,b,Math.min(a.z,b.z)-6,'paper-rim',parent);
    poly([a1,b1,depth(b,bottom),depth(a,bottom)],'cliff-fibre',parent);
    for(let i=1;i<5;i++) {
      const z=-i*6-7;
      line([Point(a.x,a.y,a.z+z),Point(b.x,b.y,b.z+z)],'stratum',parent);
    }
  };
  // Paper cross-sections: cut edges, pleated cliffs, flatter tops and their fold seams.
  const addBank = (r, xCuts, left) => {
    const bottom = left ? -121 : -146;
    for(let i=1;i<xCuts.length;i++) {
      const x=xCuts[i-1], next=xCuts[i], span={x,y:r.y,w:next-x,h:r.h};
      const [a,b,c,d]=cut(span);
      paperLayers(d,c,bottom,world);
      const split = Point((c.x+d.x)/2,r.y+r.h,(c.z+d.z)/2);
      poly([d,split,depth(c,bottom),depth(d,bottom)],'cliff-facet',world,{opacity:i%2?.25:.5});
      if(left&&i===xCuts.length-1) paperLayers(c,b,bottom,world);
      if(!left&&i===1) paperLayers(a,d,bottom,world);
      const rise = left && b.z - a.z > 10 && next - x < 20;
      poly([a,b,c,d],rise ? 'paper-rise' : 'paper-face',world,{fill:rise?'url(#paper-rise)':'url(#paper'+(left?'-front':'-back')+')'});
      if (i>1) line([a,d],'crease',world);
      const size=next-x;
      for(let j=0;j<6&&size>35;j++) {
        const y=184+j*25+Math.sin(i*12+j*3)*3;
        line([Point(x+size*.16,y,profile(x+size*.16)+1),Point(x+size*(.78-j%3*.11),y,profile(x+size*(.78-j%3*.11))+1)],'ink-rule',world);
      }
    }
  };
  // Vendor cliff geometry adds a low, decorative fold under each flat walkable bank.
  cast(workshopMeshes.cliff,(x,y,z)=>point(Point(106+x*259,397+y*68,-182+z*78)),world,['#978178','#a68b7e','#b49a88','#8a7481']);
  cast(workshopMeshes.cliff,(x,y,z)=>point(Point(659+x*243,399+y*66,-203+z*73)),world,['#867489','#9a7f80','#aa9088','#786681']);
  addBank(NEAR,stops.map(([x])=>x),true);
  addBank(FAR,[xEnd,695,810,952],false);
  for (const r of RAILS) poly(cut(r,1),'rail',rails);
  word(50,116,'01  /  SOURCE SHEET',world);
  word(620,135,'02  /  EXPORT SHEET',world);
  word(421,111,'EDIT RAIL',rails,'rail-text');

  // Same exact bridge mesh for floating mint preview and solid paper. It unfolds from its left hinge.
  const slabSide = poly([],'tile-side',tile);
  const underside = svg('g',{},tile);
  const slab = poly([],'tile-top',tile);
  const creases = Array.from({length:3},()=>line([],'tile-creases',tile));
  const label = word(505,266,'MISSING TILE',tile,'tile-label');
  const waypoint = query('waypoint');
  place(waypoint,projected(EXIT.x,EXIT.y,5));
  const bossContact = {x:806,y:165};
  const boss = svg('g',{class:'eraser-prop'},world);
  const base = profile(bossContact.x);
  const B = (x,y,z) => Point(bossContact.x+x,bossContact.y+y,base+z);
  function box(outline,zLo,zHi,tints) {
    const lo=outline.map(([x,y])=>B(x,y,zLo)), hi=outline.map(([x,y])=>B(x,y,zHi));
    for(let i=0;i<outline.length;i++) {
      const j=(i+1)%outline.length;
      poly([lo[i],lo[j],hi[j],hi[i]],'prop-face',boss,{fill:tints[1+i%(tints.length-1)]});
    }
    poly(hi,'prop-face',boss,{fill:tints[0]});
  }
  const frame = [[-52,-30],[40,-30],[58,-13],[58,20],[45,31],[-49,31],[-58,16],[-58,-12]];
  poly(cut({x:bossContact.x-79,y:bossContact.y-50,w:158,h:102},1),'inspection-mark',boss);
  box(frame,0,14,['#8589b8','#3f4579','#556091','#232e56']);
  box(frame.map(([x,y])=>[x*.87,y*.92+4]),14,54,['#ffb299','#9e4e4c','#d87568','#702e36']);
  box(frame.map(([x,y])=>[x*1.04+4,y*1.04-7]),53,66,['#777dab','#555c9b','#32385d','#565f9d']);
  for(let i=0;i<2;i++) {
    const s=point(B(-16+i*19,30,34));
    svg('ellipse',{cx:s.x,cy:s.y,rx:2.4,ry:4.8,fill:'#532a35'},boss);
  }
  word(703,238,'ERASER  /  STANDBY',world,'boss-label');

  const dot=query('dot'), selected=query('selected'), trail=query('ink-path');
  let tilePhase,tileProgress,tileReady;
  let previousTrail, previousSelection;
  function syncTile(phase, progress, paperReady, copy) {
    if(phase===tilePhase&&progress===tileProgress&&paperReady===tileReady) return;
    tilePhase=phase;tileProgress=progress;tileReady=paperReady;
    const unfold = phase==='fold' ? Math.sin(progress*Math.PI/2) : 1;
    const length = BRIDGE.w*unfold;
    const plate = {...BRIDGE,w:length};
    const lift = (x) => phase==='fold' ? (1-unfold)*((x-plate.x)/Math.max(1,length))*70 : 0;
    const cp=(x,y,z=0)=>Point(x,y,profile(x)+lift(x)+z);
    const a=cp(plate.x,plate.y), b=cp(plate.x+plate.w,plate.y),
      c=cp(plate.x+plate.w,plate.y+plate.h), d=cp(plate.x,plate.y+plate.h);
    underside.replaceChildren();
    if (phase==='cross'||phase==='done') cast(workshopMeshes.bridge,(x,y,z)=>point(cp(plate.x+x*plate.w,plate.y+5+y*(plate.h-8),-18+z*14)),underside,['#ae9083','#bc9c83','#d1b093','#987d82']);
    slab.setAttribute('points',polygonPoints([a,b,c,d]));
    slabSide.setAttribute('points',polygonPoints([d,c,cp(c.x,c.y,-9),cp(d.x,d.y,-9)]));
    for(let i=0;i<3;i++) {
      const x=plate.x+plate.w*(i+1)/4;
      creases[i].setAttribute('points',polygonPoints([cp(x,plate.y,1),cp(x,plate.y+plate.h,1)]));
    }
    const center=point(cp(plate.x+plate.w*.5,plate.y+plate.h*.57,3));
    label.setAttribute('x',center.x);
    label.setAttribute('y',center.y);
    label.textContent=copy;
    tile.classList.toggle('paper-rendered',paperReady);
  }
  return {
    draw(room, title, reduced) {
      dot.dataset.boardX=room.x;
      dot.dataset.boardY=room.y;
      place(dot,projected(room.x,room.y,8));
      const pts=room.phase==='select' ? linePoints([...room.trail.points,room]) : '';
      if(pts!==previousTrail) trail.setAttribute('points',previousTrail=pts);
      const path=room.phase==='preview' ? linePoints(room.selection) : '';
      if(path!==previousSelection) selected.setAttribute('points',previousSelection=path);
      const t=room.phase==='fold'&&!reduced?Math.max(.015,Math.min(1,(room.time-room.foldAt)/.4)):1;
      syncTile(room.phase,t,room.tools.fal==='ready',title);
    }
  };
}
