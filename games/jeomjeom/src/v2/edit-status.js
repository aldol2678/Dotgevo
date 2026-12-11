// Presentation-only edit status; no simulation or RNG mutations.
import { COPY } from './copy.js';
export function editStatus(g) {
  const e=g.edit;
  if(!e || g.windowName==='txt') return null;
  let text;
  if(!e.clipboard.fragment) text=g.windowName==='paint'?COPY.sprite.clipboardPaint:COPY.sprite.clipboardViewport;
  else if(e.walls.length>=e.T.WALL_CAP) text=COPY.sprite.clipboardLimit;
  else if(e.cooldown>0) text=COPY.sprite.clipboardWait(e.cooldown);
  else text=COPY.sprite.clipboardReady;
  const combo=!!(g.boss&&!g.boss.dead&&e.walls.some(w=>w.fold?.done&&w.life>1e-9&&w.hp>0));
  return {text,combo};
}
