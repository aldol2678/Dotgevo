// M3: a paper leaf rotates around the centreline of its existing M2 wall.
// Board coordinates (x,y,height). The ground collision strip is intentionally unchanged.
export function foldAxis(wall, arena, depth) {
  const horizontal = wall.w > wall.h;
  const side = horizontal ? (wall.y <= arena.y+arena.h/2 ? 1 : -1) : (wall.x <= arena.x+arena.w/2 ? 1 : -1);
  const half = (horizontal ? wall.w : wall.h)/2;
  const room = horizontal ? (side>0 ? arena.y+arena.h-wall.y : wall.y-arena.y) :
    (side>0 ? arena.x+arena.w-wall.x : wall.x-arena.x);
  return {
    ax:wall.x-(horizontal?half:0), ay:wall.y-(horizontal?0:half),
    bx:wall.x+(horizontal?half:0), by:wall.y+(horizontal?0:half),
    nx:horizontal?0:side, ny:horizontal?side:0, depth:Math.min(depth,room),
  };
}
export function foldGeometry(axis, degrees) {
  const rad=Math.max(0,Math.min(90,degrees))*Math.PI/180;
  const d=axis.depth*Math.cos(rad), h=axis.depth*Math.sin(rad);
  return [
    {x:axis.ax,y:axis.ay,h:0}, {x:axis.bx,y:axis.by,h:0},
    {x:axis.bx+axis.nx*d,y:axis.by+axis.ny*d,h},
    {x:axis.ax+axis.nx*d,y:axis.ay+axis.ny*d,h},
  ];
}
