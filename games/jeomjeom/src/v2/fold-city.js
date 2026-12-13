import { Trail, captures, pointInPolygon } from './lasso.js';

export const COURT = {x:52,y:125,w:348,h:420};
export const LOOKOUT = {x:400,y:416,w:151,h:90};
export const ALLEY = {x:400,y:224,w:268,h:104};
export const LANDING = {x:651,y:192,w:200,h:168};
export const FOLD_PIN = {x:315,y:274};
export const GATE = {x:403,y:237,h:78,length:77};
const contains = (r,x,y) => x>=r.x && x<=r.x+r.w && y>=r.y && y<=r.y+r.h;

export class FoldedCity {
  constructor(outline) {
    this.x = 190;
    this.y = 360;
    this.phase = 'select';
    this.time = 0;
    this.selection = [];
    this.plaza = outline.map(({x,y}) => ({x:746 + 298*x, y:270 + 278*y}));
    this.exit = {x:748,y:271};
    // Handles concave player outlines: choose a reachable point on the visible plaza.
    for (let r=0; r<=90; r+=8) {
      const c=[{x:748+r,y:271},{x:748-r,y:271},{x:748,y:271+r},{x:748,y:271-r}].find(p=>pointInPolygon(p.x,p.y,this.plaza)&&contains(LANDING,p.x,p.y));
      if(c){this.exit=c;break;}
    }
    this.trail = new Trail({life:10,maxLen:2400,snap:43,minArea:1800});
    this.trail.reset(this.x,this.y);
  }
  get folded() { return this.phase === 'walk' || this.phase === 'done'; }
  get hinge() { return this.folded ? 1 : this.phase==='fold' ? Math.max(0,Math.min(1,(this.time-this.foldAt)/.55)) : 0; }
  canWalk(x,y) {
    return [COURT,LOOKOUT].some(r=>contains(r,x,y)) ||
      (this.folded && ([ALLEY,LANDING].some(r=>contains(r,x,y)) || pointInPolygon(x,y,this.plaza)));
  }
  apply() {
    if(this.phase!=='preview') return false;
    this.phase='fold';
    this.foldAt=this.time;
    return true;
  }
  cancel() {
    if(this.phase!=='preview') return false;
    this.phase='select';
    this.selection=[];
    this.trail.reset(this.x,this.y);
    return true;
  }
  step(dt,dx,dy) {
    if(this.phase==='done') return;
    this.time+=dt;
    if(this.phase==='fold'){
      if(this.hinge>=1) this.phase='walk';
      else return;
    }
    const scale=300*dt/Math.max(1,Math.hypot(dx,dy));
    const x=this.x+dx*scale,y=this.y+dy*scale;
    if(this.canWalk(x,this.y)) this.x=x;
    if(this.canWalk(this.x,y)) this.y=y;
    if(this.phase==='select'){
      const face=this.trail.update(dt,this.x,this.y);
      if(face&&captures(face.loop,FOLD_PIN.x,FOLD_PIN.y)){
        this.selection=face.loop;
        this.phase='preview';
      }
    }
    if(this.phase==='walk'&&Math.hypot(this.x-this.exit.x,this.y-this.exit.y)<17) this.phase='done';
  }
}
