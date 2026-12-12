import { PAPER_MESH } from './viewport-mesh-data.js';

// Render Blender-authored geometry with the existing board camera. No extra GL passes,
// collision bodies, network assets, RNG draws or depth discontinuity under WebGL fallback.
export const CUBE_PAPERS = [
  { paper:'#a3a5a6', side:'#686a72', shade:'#404352', lid:'#d6d3cc', crease:'#323540', label:'#f1cd7e' },
  { paper:'#ff9a78', side:'#cf614f', shade:'#98443e', lid:'#ffd9bc', crease:'#7e3f38', label:'#fbe0a4' },
  { paper:'#91bbfa', side:'#4d7fc4', shade:'#31588f', lid:'#d8e8ff', crease:'#2d5380', label:'#fff1ae' },
  { paper:'#e8bb66', side:'#bb8d47', shade:'#845a33', lid:'#fbdfa2', crease:'#774f2f', label:'#f5e7c6' },
];
const clipColors={paper:'#536576',side:'#3d4656',shade:'#2c3441',lid:'#576b79',metal:'#728290',crease:'#303947',label:'#8b7055'};

export function paperForCube(id) {
  return CUBE_PAPERS[Math.abs(Math.trunc(id) || 0) % CUBE_PAPERS.length];
}

export function drawPaperMesh(c, cam, mesh, colors, x, y, h, scale, yaw = 0) {
  const co=Math.cos(yaw), si=Math.sin(yaw);
  const p=mesh.v.map(([u,v,z])=>cam.project(x+(u*co-v*si)*scale,y+(u*si+v*co)*scale,h+z*scale));
  const visible=[];
  for(let i=0;i<mesh.f.length;i++){
    const poly=mesh.f[i]; let area=0, depth=0;
    for(let j=0;j<poly.length;j++){
      const a=p[poly[j]],b=p[poly[(j+1)%poly.length]];
      area+=a.x*b.y-b.x*a.y;depth+=a.s;
    }
    if(area>0.001) visible.push({poly,depth:depth/poly.length,i});
  }
  visible.sort((a,b)=>a.depth-b.depth || a.i-b.i);
  c.save();
  c.lineJoin='round';
  for(const {poly,i} of visible){
    const role=mesh.roles[i];
    c.beginPath();
    poly.forEach((k,n)=>{const {x,y}=p[k];if(n)c.lineTo(x,y);else c.moveTo(x,y);});
    c.closePath();
    c.fillStyle=colors[role]??colors.paper;
    c.strokeStyle=c.fillStyle;
    c.lineWidth=0.8; // close Canvas edge seams, not an outline or a hit-radius change
    c.stroke();c.fill();
  }
  c.restore();
}

export function drawPaperCube(c, cam, e) {
  const yaw = (e.id % 3 - 1) * 0.16 + 0.31;
  drawPaperMesh(c,cam,PAPER_MESH.cube,paperForCube(e.id),e.x,e.y,e.z||0,e.r*0.9,yaw);
}

export function drawViewportClips(c, cam, a) {
  // Quiet document clamps at the two far corners; scenery only, below all live objects.
  for(const [x,y,angle] of [[a.x+30,a.y+19,0],[a.x+a.w-30,a.y+19,0]]){
    const p=cam.project(x,y,0);
    c.save();c.fillStyle='rgba(0,0,0,0.22)';
    c.beginPath();c.ellipse(p.x,p.y,18*p.s,6*p.s,0,0,Math.PI*2);c.fill();c.restore();
    drawPaperMesh(c,cam,PAPER_MESH.clip,clipColors,x,y,0,15,angle);
  }
}
