import { area, splitFace, foldPreview, previewProjector, FACES } from './geometry.js';
const $=id=>document.getElementById(id),sheet=$('sheet'),preview=$('preview');
const ns='http://www.w3.org/2000/svg', fields=['ax','ay','bx','by'];
let side=1,active=null,committed=false,previous=null,lastState=null;
const read=()=>fields.map(id=>$(id).valueAsNumber);
const write=(a,b)=>[a.x,a.y,b.x,b.y].forEach((v,i)=>{$(fields[i]).value=Math.round(v);});
const face=()=>FACES[$('shape').value];
function el(root,tag,attrs){const node=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(attrs))node.setAttribute(k,String(v));root.append(node);return node;}
const points=poly=>poly.map(p=>p.x+','+p.y).join(' ');
function polygon(root,poly,fill,stroke){el(root,'polygon',{points:points(poly),fill,stroke,'stroke-width':2,'stroke-linejoin':'round'});}
function line(root,a,b,stroke,width=2,dash=''){el(root,'line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke,'stroke-width':width,'stroke-dasharray':dash,'stroke-linecap':'round'});}
function grid(root,color){for(let i=20;i<400;i+=20){line(root,{x:i,y:0},{x:i,y:400},color,.5);line(root,{x:0,y:i},{x:400,y:i},color,.5);}}

const messages={'invalid-face':'Invalid face.','short-axis':'Crease endpoints must be different.','no-split':'The crease must divide the face into two usable pieces.','short-stroke':'Extend the crease across both edges.'};
function render(){
  const [ax,ay,bx,by]=read(),a={x:ax,y:ay},b={x:bx,y:by},poly=face(),angle=+$('angle').value;
  const inRange=[ax,ay,bx,by].every(v=>Number.isFinite(v)&&v>=0&&v<=400);
  const split=inRange?splitFace(poly,a,b):{ok:false,reason:'short-stroke'};
  const geom=foldPreview(split,angle,side),project=previewProjector(poly,split);
  sheet.replaceChildren();preview.replaceChildren();grid(sheet,'#d7d2c8');grid(preview,'#48525f');
  polygon(sheet,poly,'#d5dce3','#626c7a');
  if(split.ok){
    polygon(sheet,side===1?split.negative:split.positive,'#b8c4d3','#657a90');
    polygon(sheet,side===1?split.positive:split.negative,'#87adc9','#416b92');
  }
  if(inRange){line(sheet,a,b,'#b34b36',2.5,'7 5');for(const q of [a,b])el(sheet,'circle',{cx:q.x,cy:q.y,r:4,fill:'#b34b36'});}
  polygon(preview,poly.map(p=>project({...p,z:0})),'#384552','#738090');
  if(geom){polygon(preview,geom.fixed.map(project),'#9eabb9','#d0dbe4');
    polygon(preview,geom.moving.map(project),committed?'#74b39c':'#80a9d0','#d3e5f5');
    line(preview,project(geom.axis[0]),project(geom.axis[1]),'#f2b290',3,'7 5');}
  $('degrees').textContent=angle+'°';$('apply').disabled=!geom||committed||!!active;
  $('flip').setAttribute('aria-pressed',String(side===-1));
  $('status').dataset.valid=String(!!geom);
  const status=geom?(committed?'Fold committed. Edit to create a new preview.':'Valid crease. Adjust angle or commit.'):messages[split.reason]||'Invalid crease.';
  if($('status').textContent!==status)$('status').textContent=status;
  $('areas').textContent=geom?'Face area: '+area(poly).toFixed(1)+' | Split: '+area(split.positive).toFixed(1)+' + '+area(split.negative).toFixed(1):'';
  document.body.dataset.valid=String(!!geom);document.body.dataset.committed=String(committed);
  lastState={split,geom,angle,side,committed};return lastState;
}
function change(){committed=false;render();}
function endStroke(){const id=active?.id;active=null;previous=null;if(id!==undefined&&sheet.hasPointerCapture(id))sheet.releasePointerCapture(id);}
function reset(){endStroke();side=1;committed=false;$('angle').value=90;write({x:200,y:20},{x:200,y:380});render();}
function local(e){const m=sheet.getScreenCTM();if(!m)return null;const q=new DOMPoint(e.clientX,e.clientY).matrixTransform(m.inverse());return {x:Math.max(0,Math.min(400,q.x)),y:Math.max(0,Math.min(400,q.y))};}
sheet.addEventListener('pointerdown',e=>{
  if(active||e.button!==0)return;
  const start=local(e);if(!start)return;
  previous={coords:read(),committed};active={id:e.pointerId,start};
  sheet.setPointerCapture(e.pointerId);write(start,start);change();
});
sheet.addEventListener('pointermove',e=>{if(active?.id===e.pointerId){const q=local(e);if(q){write(active.start,q);change();}}});
sheet.addEventListener('pointerup',e=>{if(active?.id===e.pointerId){const q=local(e);if(q)write(active.start,q);endStroke();change();}});
function cancel(e){if(active?.id!==e.pointerId)return;const old=previous;endStroke();
  old.coords.forEach((v,i)=>{$(fields[i]).value=Number.isFinite(v)?v:'';});committed=old.committed;render();}
sheet.addEventListener('pointercancel',cancel);sheet.addEventListener('lostpointercapture',cancel);
for(const id of [...fields,'angle'])$(id).addEventListener('input',()=>{endStroke();change();});
$('shape').addEventListener('change',reset);$('reset').addEventListener('click',reset);
$('flip').addEventListener('click',()=>{endStroke();side=-side;change();});
$('apply').addEventListener('click',()=>{if(active||!lastState?.geom||committed)return;committed=true;render();});
reset();
window.__freeFoldLab={state:()=>structuredClone(lastState)}; // snapshot must not redraw or mutate UI
