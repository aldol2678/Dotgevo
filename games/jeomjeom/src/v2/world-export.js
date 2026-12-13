import { polygonArea } from './lasso.js';

const KEY = 'dotgevo.world-imprint.v1';
const SAMPLE = [
  {x:-.48,y:-.20},{x:-.15,y:-.46},{x:.32,y:-.37},{x:.50,y:.06},
  {x:.20,y:.44},{x:-.32,y:.36},
];

export function validOutline(input) {
  if (!Array.isArray(input) || input.length < 3 || input.length > 4096) return null;
  if (!input.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y) &&
    Math.abs(p.x) <= .51 && Math.abs(p.y) <= .51)) return null;
  const count = Math.min(input.length, 180);
  const out = Array.from({length:count}, (_,i) => {
    const {x,y} = input[Math.floor(i*input.length/count)];
    return {x,y};
  });
  return polygonArea(out) > .003 ? out : null;
}

export function saveImprint(storage, outline) {
  try {
    const points = validOutline(outline);
    if (!points) storage?.removeItem(KEY);
    else storage?.setItem(KEY, JSON.stringify(points));
    return !!points;
  } catch { return false; }
}

export function readImprint(storage) {
  let outline = null;
  try {
    const raw = storage?.getItem(KEY);
    if (raw && raw.length <= 18000) outline = validOutline(JSON.parse(raw));
  } catch {}
  return { outline: outline ?? SAMPLE.map(p => ({...p})), player: !!outline };
}
