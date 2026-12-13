import { Workshop } from './workshop.js';
import { buildStage } from './workshop-stage.js';
import { PaperFoley } from './workshop-foley.js';

const $ = id => document.getElementById(id);
const session = new URLSearchParams(location.hash.slice(1));
const raw = session.get('ink');
const room = new Workshop(raw === null ? 1 : Number(raw));
const stage = buildStage($('board'));
const foley = new PaperFoley();
let muted = session.get('mute') === '1';
const updateMute = () => { $('mute').textContent = muted ? 'M / Muted' : 'M / Sound'; $('mute').setAttribute('aria-pressed', String(muted)); };
const toggleMute = () => { muted = !muted; if (muted) { sound?.pause(); unfold?.pause(); foley.ctx?.suspend().catch(()=>{}); } updateMute(); };
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const held = new Set();
const key = { KeyW:'up', ArrowUp:'up', KeyA:'left', ArrowLeft:'left', KeyS:'down', ArrowDown:'down', KeyD:'right', ArrowRight:'right' };
let oldPhase, meshState, sound, unfold, title = 'MISSING TILE';
const ink = Math.round(room.ink * 100);
$('ink-ring').setAttribute('stroke-dasharray', ink === 100 ? 'none' : `${ink} 100`);
$('ink-ring').classList.toggle('low', room.ink < .25);
$('ink-ring').style.visibility = room.ink > 0 ? 'visible' : 'hidden';
$('ink-number').textContent = ink + '%';
$('ink-meter-fill').style.width = ink + '%';
function play() {
  if (muted) return;
  sound ??= new Audio('./sponsors/elevenlabs/sfx/sfx-13-land.mp3');
  sound.currentTime = 0;
  sound.play().catch(() => {});
}
function playUnfold() {
  if (muted) return;
  unfold ??= new Audio('./assets/v2/workshop/paper-unfold.ogg');
  unfold.volume = .65;
  unfold.currentTime = 0;
  unfold.play().catch(() => { if (!muted) foley.unfold(); });
}
function apply() {
  if (!room.apply()) return;
  playUnfold();
  $('board').focus({preventScroll:true});
}
$('mute').addEventListener('click', toggleMute);
updateMute();
$('apply').addEventListener('click', apply);
$('listen').addEventListener('click', playUnfold);
window.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.code === 'KeyM' && !e.repeat) toggleMute();
  if (key[e.code]) { e.preventDefault(); held.add(key[e.code]); if (!muted) foley.unlock(); }
  if (e.code === 'Enter' && !e.repeat && !e.target.closest('button,a,summary')) apply();
});
window.addEventListener('keyup', e => { if (key[e.code]) held.delete(key[e.code]); });
window.addEventListener('blur', () => held.clear());

const copy = {
  select: ['SOURCE', 'MISSING TILE', 'Outline the missing tile.', 'Outline the missing tile from the dotted edit rail.'],
  preview: ['PATCH PREVIEW', 'PREVIEW ONLY', 'Inspect the patch, then apply.', 'I’ll repair this gap and leave the rest of the scene untouched.'],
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
  if (room.phase !== oldPhase) {
    oldPhase = room.phase;
    document.body.dataset.phase = room.phase;
    const [version, tile, objective, reply] = copy[room.phase];
    $('version').textContent = version; title = tile;
    if (room.phase === 'preview' && !muted) foley.mark();
    if (room.phase === 'done') {
      play();
      $('world-export').hash = location.hash;
      $('world-export').hidden = false;
    }
    $('objective').textContent = objective; $('reply').textContent = reply;
    $('calls').hidden = $('apply').hidden = room.phase !== 'preview';
    $('apply-note').textContent = room.phase === 'preview' ? 'Apply when mesh is ready · paper can finish in the background.' : 'Circle a tile to attach a selection.';
    if (room.phase === 'preview') $('prompt').textContent = 'Bridge the missing tile in Selection 01.';
  }
  stage.draw(room, title, reduced);
  if (room.phase === 'preview') {
    const t = room.tools;
    if (meshState !== t.mesh) {
      meshState = t.mesh;
      $('mesh').textContent = t.mesh === 'ready' ? 'Ready' : 'Meshing';
      $('mesh').dataset.state = t.mesh;
      $('apply').disabled = t.mesh !== 'ready';
    }
    const fal = t.fal === 'ready' ? 'Ready' : 'Rendering';
    if ($('fal').textContent !== fal) {
      $('fal').textContent = fal;
      $('fal').dataset.state = t.fal;
    }
    const progress = `${1 + Number(t.mesh === 'ready') + Number(t.fal === 'ready')}/3 READY`;
    if ($('tool-progress').textContent !== progress) $('tool-progress').textContent = progress;
  }
  if (room.phase !== 'done') requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
