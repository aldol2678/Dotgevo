// M6 independent single-crease convex-face geometry. No DOM or combat dependencies.
const EPS=1e-7;
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const dist=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
// Bounded coordinates are the numerical contract of this editor, not a general CAD engine.
const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y)&&Math.abs(p.x)<=1e6&&Math.abs(p.y)<=1e6;
export function area(poly) {
  if (!poly.length) return 0;
  const o=poly[0];
  return Math.abs(poly.reduce((sum,p,i)=>{const q=poly[(i+1)%poly.length];return sum+(p.x-o.x)*(q.y-o.y)-(p.y-o.y)*(q.x-o.x);},0))/2;
}
export function validConvex(poly) {
  if(!Array.isArray(poly)||poly.length<3||poly.length>32||!poly.every(finite)||area(poly)<EPS)return false;
  const sign=Math.sign(cross(poly[0],poly[1],poly[2]));
  if(!sign)return false;
  for(let i=0;i<poly.length;i++){
    const a=poly[i],b=poly[(i+1)%poly.length];
    if(dist(a,b)<EPS)return false;
    for(let j=0;j<poly.length;j++){
      if(j===i||j===(i+1)%poly.length)continue;
      if(sign*cross(a,b,poly[j])<=EPS)return false;
    }
  }
  return true;
}
function compact(poly){
  const out=[];
  for(const p of poly)if(!out.length||dist(out[out.length-1],p)>EPS)out.push(p);
  if(out.length>1&&dist(out[0],out[out.length-1])<=EPS)out.pop();
  return out;
}
export function splitFace(poly,a,b) {
  if(!validConvex(poly))return {ok:false,reason:'invalid-face'};
  if(!finite(a)||!finite(b)||dist(a,b)<EPS)return {ok:false,reason:'short-axis'};
  const len=dist(a,b),ux=(b.x-a.x)/len,uy=(b.y-a.y)/len,nx=-uy,ny=ux;
  const d=p=>(p.x-a.x)*nx+(p.y-a.y)*ny;
  const t=p=>(p.x-a.x)*ux+(p.y-a.y)*uy;
  const clip=side=>{
    const out=[];
    for(let i=0;i<poly.length;i++){
      const p=poly[i],q=poly[(i+1)%poly.length],dp=d(p),dq=d(q);
      if(dp*side>=-EPS)out.push({...p});
      if((dp>EPS&&dq< -EPS)||(dp< -EPS&&dq>EPS)){
        const f=dp/(dp-dq);out.push({x:p.x+(q.x-p.x)*f,y:p.y+(q.y-p.y)*f});
      }
    }
    return compact(out);
  };
  const positive=clip(1),negative=clip(-1),total=area(poly);
  if(positive.length<3||negative.length<3||Math.min(area(positive),area(negative))<Math.max(EPS,total*0.005))
    return {ok:false,reason:'no-split'};
  const hinge=positive.filter(p=>Math.abs(d(p))<EPS*10).sort((a,b)=>t(a)-t(b));
  if(hinge.length<2)return {ok:false,reason:'no-split'};
  const start=hinge[0],end=hinge[hinge.length-1];
  if(t(start)< -EPS||t(end)>len+EPS)return {ok:false,reason:'short-stroke'};
  return {ok:true,positive,negative,axis:{a:start,b:end,ux,uy,nx,ny},total};
}
export function foldPreview(split,degrees,side=1) {
  if(!split?.ok||!Number.isFinite(degrees)||degrees<0||degrees>180||(side!==1&&side!==-1))return null;
  const {axis}=split,rad=degrees*Math.PI/180,cs=Math.cos(rad),sn=Math.sin(rad);
  const fold=p=>{
    const d=(p.x-axis.a.x)*axis.nx+(p.y-axis.a.y)*axis.ny;
    return {x:p.x+axis.nx*d*(cs-1),y:p.y+axis.ny*d*(cs-1),z:Math.abs(d)*sn};
  };
  return {fixed:(side===1?split.negative:split.positive).map(p=>({...p,z:0})),
    moving:(side===1?split.positive:split.negative).map(fold),axis:[{...axis.a,z:0},{...axis.b,z:0}]};
}
// Fit the entire possible sweep of both faces, not just the current angle.
export function previewProjector(poly,split) {
  const raw=p=>({x:p.x*.77+p.y*.25,y:p.y*.55-p.x*.12-(p.z||0)*.72});
  const bounds=poly.map(raw);
  if(split?.ok) for(const p of [...split.positive,...split.negative]){
    const a=split.axis,d=(p.x-a.a.x)*a.nx+(p.y-a.a.y)*a.ny;
    const center=raw({x:p.x-a.nx*d,y:p.y-a.ny*d});
    const rx=Math.abs(d*(a.nx*.77+a.ny*.25));
    const ry=Math.hypot(d*(a.ny*.55-a.nx*.12),.72*d);
    bounds.push({x:center.x-rx,y:center.y-ry},{x:center.x+rx,y:center.y+ry});
  }
  const xs=bounds.map(p=>p.x),ys=bounds.map(p=>p.y),l=Math.min(...xs),r=Math.max(...xs),t=Math.min(...ys),b=Math.max(...ys);
  const scale=Math.min(1,352/Math.max(r-l,1),352/Math.max(b-t,1));
  return p=>{const q=raw(p);return {x:200+(q.x-(l+r)/2)*scale,y:200+(q.y-(t+b)/2)*scale};};
}
export const FACES={
  square:[{x:80,y:80},{x:320,y:80},{x:320,y:320},{x:80,y:320}],
  triangle:[{x:200,y:58},{x:338,y:320},{x:62,y:320}],
  hexagon:[{x:200,y:62},{x:320,y:130},{x:320,y:270},{x:200,y:338},{x:80,y:270},{x:80,y:130}],
};
