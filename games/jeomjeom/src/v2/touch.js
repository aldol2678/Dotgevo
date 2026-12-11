// RC2 opt-in touch controls. Pointer capture; no gameplay rules or RNG.
import { COPY } from './copy.js';

export function mountTouchControls({ begin, dash, pause, mute, restart }) {
  const panel = document.createElement('section');
  panel.id = 'touch-controls';
  const stick = document.createElement('div');
  stick.id = 'touch-stick';
  stick.setAttribute('aria-label', COPY.mobile.move);
  stick.textContent = COPY.mobile.move;
  const knob = document.createElement('span');
  knob.id = 'touch-knob'; knob.setAttribute('aria-hidden', 'true'); stick.append(knob);
  const actions = document.createElement('div'); actions.id = 'touch-actions';
  function button(id, label, action) {
    const b = document.createElement('button'); b.type = 'button'; b.id = id;
    b.textContent = label; b.addEventListener('click', action); actions.append(b); return b;
  }
  button('touch-dash', COPY.mobile.dash, dash);
  const pauseBtn = button('touch-pause', COPY.mobile.pause, pause);
  button('touch-mute', COPY.mobile.mute, mute);
  const restartBtn = button('touch-restart', COPY.mobile.restart, restart);
  panel.append(stick, actions); document.body.append(panel);
  document.body.classList.add('touch-game');
  let active = null, x = 0, y = 0, ox = 0, oy = 0;
  const clear = () => {
    const id = active; active = null; x = 0; y = 0; knob.style.transform = '';
    if (id !== null && stick.hasPointerCapture(id)) stick.releasePointerCapture(id);
  };
  const move = ev => {
    if (ev.pointerId !== active) return;
    const dx = ev.clientX-ox, dy = ev.clientY-oy, len = Math.hypot(dx,dy);
    const scale = len < 5 ? 0 : Math.min(1, (len-5)/29) / len;
    x = dx*scale; y = dy*scale;
    knob.style.transform = 'translate(' + (x*26) + 'px,' + (y*26) + 'px)';
  };
  stick.addEventListener('pointerdown', ev => {
    if (active !== null || ev.button !== 0) return;
    ev.preventDefault(); active = ev.pointerId; ox = ev.clientX; oy = ev.clientY;
    stick.setPointerCapture(active); begin();
  });
  stick.addEventListener('pointermove', move);
  for (const type of ['pointerup','pointercancel','lostpointercapture'])
    stick.addEventListener(type, ev => { if (ev.pointerId === active) clear(); });
  window.addEventListener('blur', clear);
  document.addEventListener('visibilitychange', () => { if (document.hidden) clear(); });
  return { clear, vector: () => ({x,y}), update(mode,paused,lock) {
    pauseBtn.disabled = mode !== 'play' && mode !== 'rip';
    const label = paused ? COPY.mobile.resume : COPY.mobile.pause;
    if (pauseBtn.textContent !== label) pauseBtn.textContent = label;
    pauseBtn.setAttribute('aria-pressed', String(paused));
    restartBtn.disabled = mode !== 'result' || lock > 0;
  }};
}
