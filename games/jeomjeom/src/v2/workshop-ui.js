import { Workshop, NEAR, FAR, RAILS, BRIDGE } from './workshop.js';

const $ = id => document.getElementById(id);
const raw = new URLSearchParams(location.hash.slice(1)).get('ink');
const room = new Workshop(raw === null ? 1 : Number(raw));
const svg = (tag, attrs, parent) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  parent.append(el);
  return el;
};
const rect = (r, klass, parent) => svg('rect', {x:r.x,y:r.y,width:r.w,height:r.h,rx:3,class:klass}, parent);
for (const r of [NEAR, FAR]) rect(r, 'bank', $('land'));
for (const r of RAILS) rect(r, 'rail', $('rail'));
rect(BRIDGE, 'tile', $('tile'));
svg('path', { d: 'M400 302H610l-11 9H412z', class: 'fold-edge' }, $('tile'));
svg('path', { d: 'M452 227l14 74m39-74v74m54-74l-14 74', class: 'fold-creases' }, $('tile'));
const label = svg('text', { x: 505, y: 269 }, $('tile'));
const held = new Set();
const key = { KeyW:'up', ArrowUp:'up', KeyA:'left', ArrowLeft:'left', KeyS:'down', ArrowDown:'down', KeyD:'right', ArrowRight:'right' };
let oldPhase, meshState, sound;
const ink = Math.round(room.ink * 100);
$('ink-ring').setAttribute('stroke-dasharray', ink === 100 ? 'none' : `${ink} 100`);
$('ink-ring').classList.toggle('low', room.ink < .25);
$('ink-ring').style.visibility = room.ink > 0 ? 'visible' : 'hidden';
$('ink-number').textContent = ink + '%';
function play() {
  sound ??= new Audio('./sponsors/elevenlabs/sfx/sfx-13-land.mp3');
  sound.currentTime = 0;
  sound.play().catch(() => {});
}
function apply() {
  if (!room.apply()) return;
  play();
  $('board').focus({preventScroll:true});
}
$('apply').addEventListener('click', apply);
$('listen').addEventListener('click', play);
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (key[e.code]) { e.preventDefault(); held.add(key[e.code]); }
  if (e.code === 'Enter' && !e.repeat && !e.target.closest('button,a,summary')) apply();
});
window.addEventListener('keyup', e => { if (key[e.code]) held.delete(key[e.code]); });
window.addEventListener('blur', () => held.clear());

const line = pts => pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
const copy = {
  select: ['SOURCE', 'MISSING TILE', 'Outline the missing tile.', 'Draw a loop around the missing tile. The dotted edit rail is safe to walk on.'],
  preview: ['PATCH PREVIEW', 'PREVIEW ONLY', 'Inspect the patch, then apply.', 'Patch only the selected gap. All other tiles are locked.'],
  fold: ['APPLYING', 'FOLDING', 'Unfolding the bridge…', 'Applying the patch.'],
  cross: ['REVISION 01', 'BRIDGE 01', 'Cross the bridge and reach the marker.', 'Bridge applied. Your original scene is intact.'],
  done: ['COMPLETE', 'BRIDGE 01', 'Revision complete. You crossed your own edit.', 'Revision complete.'],
};
let last = performance.now(), accumulated = 0;
function frame(now) {
  accumulated += Math.min(.08, (now-last)/1000);
  last = now;
  while (accumulated >= 1/60) {
    room.step(1/60, Number(held.has('right'))-Number(held.has('left')), Number(held.has('down'))-Number(held.has('up')));
    accumulated -= 1/60;
  }
  $('dot').setAttribute('transform', `translate(${room.x},${room.y})`);
  $('ink-path').setAttribute('points', room.phase === 'select' ? line([...room.trail.points, room]) : '');
  if (room.phase !== oldPhase) {
    oldPhase = room.phase;
    document.body.dataset.phase = room.phase;
    const [version, tile, objective, reply] = copy[room.phase];
    $('version').textContent = version; label.textContent = tile;
    $('objective').textContent = objective; $('reply').textContent = reply;
    $('calls').hidden = $('apply').hidden = room.phase !== 'preview';
    $('selected').setAttribute('points', room.phase === 'preview' ? line(room.selection) : '');
    if (room.phase === 'preview') $('prompt').textContent = 'Bridge the missing tile in Selection 01.';
  }
  $('tile').classList.toggle('paper-rendered', room.tools.fal === 'ready');
  if (room.phase === 'preview') {
    const t = room.tools;
    if (meshState !== t.mesh) {
      meshState = t.mesh;
      $('mesh').textContent = t.mesh === 'ready' ? 'Ready' : 'Meshing';
      $('apply').disabled = t.mesh !== 'ready';
    }
    const fal = t.fal === 'ready' ? 'Ready' : 'Rendering';
    if ($('fal').textContent !== fal) $('fal').textContent = fal;
  }
  if (room.phase !== 'done') requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
