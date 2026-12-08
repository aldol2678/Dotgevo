import { ELEMENT_LIST, formatTime } from './rng.js';
import { drawEditorMark } from './editor-marks.js';

/**
 * Manages the Hybrid Art DOM Frame (§2.6), HUD (§5.4), and Unlock Toasts (§5.6).
 * Dirty-checks DOM values to avoid unnecessary layout/reflow.
 */
export class HudController {
  constructor(balance, onSelectColor, onToggleMute, onToggleBgEasterEgg, onTool) {
    this.balance = balance;
    this.app = document.getElementById('app');
    this.shell = document.getElementById('stage-shell');
    this.elFilename = document.getElementById('frame-filename');
    this.elEditorMark = document.getElementById('editor-mark');
    this.elTime = document.getElementById('hud-time');
    this.elScore = document.getElementById('hud-score');
    this.elCombo = document.getElementById('hud-combo');
    this.elInk = document.getElementById('hud-ink');
    this.elProgress = document.getElementById('hud-progress');
    this.elProgressLabel = document.getElementById('hud-progress-label');
    this.elInkPips = Array.from(document.querySelectorAll('#hud-ink .ink-pip'));
    this.elGaugeRing = document.getElementById('hud-gauge-ring');
    this.elGaugeText = document.getElementById('hud-gauge-text');
    this.elDimLabel = document.getElementById('hud-dim-label');
    this.elSwatches = Array.from(document.querySelectorAll('#hud-palette .swatch'));
    this.elQuillPill = document.getElementById('hud-quill');
    this.elQuillCnt = document.getElementById('hud-quill-cnt');
    this.elFacesPill = document.getElementById('hud-faces');
    this.elFacesCnt = document.getElementById('hud-faces-cnt');
    this.elGenDots = Array.from(document.querySelectorAll('#hud-gen-dots .gen-dot'));
    this.elComplete = document.getElementById('hud-complete');
    this.elPartsCnt = document.getElementById('hud-parts-cnt');
    this.elHint = document.getElementById('hud-hint');
    this.elPromptText = document.getElementById('hud-prompt-text');
    this.elPromptFill = document.getElementById('hud-prompt-fill');
    this.elKeyCue = document.getElementById('hud-key-cue');
    this.elKeyCueKey = document.getElementById('hud-key-cue-key');
    this.elKeyCueLabel = document.getElementById('hud-key-cue-label');
    this.elAiTools = Array.from(document.querySelectorAll('#hud-ai-tools .ai-tool'));
    this.elKeys = document.getElementById('hud-keys');
    this.elPauseKeys = document.getElementById('pause-keys');
    this.elToast = document.getElementById('unlock-toast');
    this.elMuteBtn = document.getElementById('mute-btn');
    this.elToolSlots = Array.from(document.querySelectorAll('#frame-left-bar .tool-slot'));
    this.elLayerBg = document.getElementById('layer-bg');
    this.elLayerSketch = document.getElementById('layer-sketch');
    this.elLayerColor = document.getElementById('layer-color');
    this.elLayerShadow = document.getElementById('layer-shadow');

    // Toast queue (§5.6: min 6s gap, max 8 per run, 1.2s show + 0.2s fade)
    this.toastShownIds = new Set();
    this.toastCount = 0;
    this.lastToastAt = -999;
    this.toastTimer = 0;
    this.toastQueue = [];

    // Cache to prevent redundant DOM writes
    this._cache = {};

    // Bind palette click
    this.elSwatches.forEach((sw) => {
      sw.addEventListener('click', (e) => {
        e.stopPropagation();
        const color = sw.dataset.color;
        if (onSelectColor) onSelectColor(color);
        if (e.detail > 0) this.shell.querySelector('#game-canvas')?.focus({ preventScroll: true });
      });
    });

    // 3D tool slots are buttons: a click is the same press as 1 / 2 / 3.
    this.elAiTools.forEach((tool, i) => {
      tool.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onTool) onTool(i + 1);
        if (e.detail > 0) this.shell.querySelector('#game-canvas')?.focus({ preventScroll: true });
      });
    });

    // 2D Layer background Easter Egg (§2.6)
    if (this.elLayerBg) {
      this.elLayerBg.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onToggleBgEasterEgg) onToggleBgEasterEgg();
      });
    }

    if (this.elMuteBtn) {
      this.elMuteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (onToggleMute) onToggleMute();
        if (e.detail > 0) this.shell.querySelector('#game-canvas')?.focus({ preventScroll: true });
      });
    }
  }

  reset() {
    this.toastShownIds.clear();
    this.toastCount = 0;
    this.lastToastAt = -999;
    this.toastTimer = 0;
    this.toastQueue = [];
    this.elToast.classList.remove('show');
    this.elToast.innerHTML = '';
    this._cache = {};
    this.setState('ready');
    this.setFrame('terminal', 'UNTITLED.TXT');
  }

  setState(stateName) {
    if (this._cache.state !== stateName) {
      this.app.dataset.state = stateName;
      this._cache.state = stateName;
    }
  }

  setFrame(frameName, filename) {
    if (this._cache.frame !== frameName) {
      this.app.dataset.frame = frameName;
      this._cache.frame = frameName;
      drawEditorMark(this.elEditorMark, frameName, this._cache.firstFaceOutline);
      const toolMap = { terminal: 'pencil', paint: 'line', photoshop: 'lasso', blender: 'cube' };
      const activeTool = toolMap[frameName] || 'pencil';
      this.elToolSlots.forEach((slot) => {
        slot.classList.toggle('active', slot.dataset.tool === activeTool);
      });
    }
    if (filename && this._cache.filename !== filename) {
      this.elFilename.textContent = filename;
      this._cache.filename = filename;
    }
  }

  /** An empty bottle was asked for: its swatch shakes its head. */
  shakeSwatch(colorKey) {
    const sw = this.elSwatches[ELEMENT_LIST.indexOf(colorKey)];
    if (!sw) return;
    sw.classList.remove('refuse');
    void sw.offsetWidth;
    sw.classList.add('refuse');
  }

  /** Key legend chips: only what the player can do right now, in the words of this dimension. */
  _renderKeys(el, keys) {
    el.replaceChildren(...keys.map((k) => {
      const chip = document.createElement('span');
      chip.className = `key-chip${k.fresh ? ' new' : ''}${k.off ? ' off' : ''}`;
      k.keys.forEach((cap, i) => {
        if (i) chip.append('/');
        const kbd = document.createElement('kbd');
        kbd.textContent = cap;
        chip.append(kbd);
      });
      const label = document.createElement('span');
      label.className = 'key-label';
      label.textContent = k.label;
      chip.append(label);
      return chip;
    }));
  }

  /** The pause menu lists the same keys, without the first-use highlight. */
  setPauseKeys(keys) {
    if (this.elPauseKeys) this._renderKeys(this.elPauseKeys, (keys || []).map(k => ({ ...k, fresh: false, off: false })));
  }

  pulseGauge() {
    this.elGaugeRing.classList.remove('pulse');
    void this.elGaugeRing.offsetWidth;
    this.elGaugeRing.classList.add('pulse');
    setTimeout(() => this.elGaugeRing.classList.remove('pulse'), 300);
  }

  queueToast(id, text, nowSec, audio) {
    const fx = this.balance.effects;
    if (this.toastShownIds.has(id)) return;
    if (this.toastCount >= fx.TOAST_MAX_PER_RUN) return;
    this.toastShownIds.add(id);
    if (nowSec - this.lastToastAt >= fx.TOAST_MIN_GAP_S && this.toastTimer <= 0) {
      this._showToastNow(text, nowSec, audio);
    } else {
      this.toastQueue.push({ text, audio });
    }
  }

  /** System notice (`[Notice]` unless tagged otherwise): shown immediately, outside the unlock-toast gap and per-run cap (§5.6). */
  showNotice(text, nowSec, audio, tag = 'Notice') {
    this.lastToastAt = nowSec;
    this.toastTimer = this.balance.effects.TOAST_SHOW_S;
    this.elToast.innerHTML = `<span class="toast-tag">[${tag}]</span>${text}`;
    this.elToast.classList.add('show');
    if (audio) audio.playToast();
  }

  _showToastNow(text, nowSec, audio) {
    const fx = this.balance.effects;
    if (this.toastCount >= fx.TOAST_MAX_PER_RUN) return;
    this.toastCount++;
    this.lastToastAt = nowSec;
    this.toastTimer = fx.TOAST_SHOW_S;
    this.elToast.innerHTML = `<span class="toast-tag">[Unlocked]</span>${text}`;
    this.elToast.classList.add('show');
    if (audio) audio.playToast();
  }

  updateToasts(dt, nowSec) {
    const fx = this.balance.effects;
    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) {
        this.elToast.classList.remove('show');
      }
    } else if (this.toastQueue.length > 0 && nowSec - this.lastToastAt >= fx.TOAST_MIN_GAP_S) {
      const next = this.toastQueue.shift();
      this._showToastNow(next.text, nowSec, next.audio);
    }
  }

  setMutedVisual(muted) {
    this.elMuteBtn.classList.toggle('muted', muted);
    this.elMuteBtn.textContent = muted ? '✕' : '♪';
    this.elMuteBtn.setAttribute('aria-pressed', String(muted));
    this.elMuteBtn.title = muted ? 'Unmute sound (M)' : 'Mute sound (M)';
  }

  sync(state) {
    if (this._cache.firstFaceOutline !== state.firstFaceOutline) {
      this._cache.firstFaceOutline = state.firstFaceOutline;
      drawEditorMark(this.elEditorMark, this._cache.frame, state.firstFaceOutline);
    }
    const timeStr = formatTime(state.timeMs);
    if (this._cache.time !== timeStr) {
      this.elTime.textContent = timeStr;
      this._cache.time = timeStr;
    }

    const scoreStr = Math.floor(state.score).toLocaleString('en-US');
    if (this._cache.score !== scoreStr) {
      this.elScore.textContent = scoreStr;
      this._cache.score = scoreStr;
    }

    const comboStr = `×${state.multiplier.toFixed(1)}`;
    if (this._cache.combo !== comboStr) {
      this.elCombo.textContent = comboStr;
      this.elCombo.classList.toggle('hot', state.multiplier >= 2.0);
      this._cache.combo = comboStr;
    }

    if (this._cache.ink !== state.ink) {
      const previous = this._cache.ink;
      this.elInkPips.forEach((pip, idx) => {
        const lost = previous !== undefined && idx >= state.ink && idx < previous;
        pip.classList.remove('lost');
        pip.classList.toggle('empty', idx >= state.ink);
        if (lost) {
          void pip.offsetWidth;
          pip.classList.add('lost');
        }
      });
      this.elInk.dataset.low = String(state.ink === 1);
      this.elInk.setAttribute('aria-label', `Ink ${state.ink} of ${this.elInkPips.length}`);
      this._cache.ink = state.ink;
    }

    const dim = state.dimLabel.slice(0, 2);
    const gaugeKey = `${dim}|${state.gaugeText}|${state.circuitStep || ''}`;
    if (this._cache.gaugeKey !== gaugeKey) {
      this.elGaugeText.textContent = state.gaugeText;
      const label = state.circuitStep === 'minus' ? 'Reach −' : state.circuitStep === 'plus' ? 'Circuit'
        : dim === '2D' ? 'Filled' : (dim === '0D' || dim === '1D') ? 'Next' : '';
      this.elProgress.classList.toggle('circuit-timer', state.circuitStep === 'minus');
      this.elProgressLabel.textContent = label;
      this.elProgressLabel.hidden = !label;
      const ratio = /^(\d+)\s*\/\s*(\d+)$/.exec(state.gaugeText);
      const percent = /^(\d+)%$/.exec(state.gaugeText);
      const fill = ratio && +ratio[2] > 0 ? (100 * +ratio[1]) / +ratio[2] : percent ? +percent[1] : 0;
      this.elProgress.style.setProperty('--fill', `${Math.max(0, Math.min(100, fill))}%`);
      this.elProgress.classList.toggle('has-progress', Boolean(ratio || percent));
      this._cache.gaugeKey = gaugeKey;
    }

    if (this._cache.dimLabel !== state.dimLabel) {
      this.elDimLabel.textContent = state.dimLabel;
      this._cache.dimLabel = state.dimLabel;
    }

    // Palette counts
    for (let i = 0; i < ELEMENT_LIST.length; i++) {
      const c = ELEMENT_LIST[i];
      const cnt = state.dropsByColor[c] || 0;
      const sel = state.selectedColor === c;
      const key = `sw_${c}`;
      const sig = `${cnt}_${sel}`;
      if (this._cache[key] !== sig) {
        const sw = this.elSwatches[i];
        sw.querySelector('.sw-cnt').textContent = cnt;
        sw.classList.toggle('selected', sel);
        sw.setAttribute('aria-pressed', String(sel));
        sw.setAttribute('aria-label', `${sw.dataset.label}, ${cnt} ${cnt === 1 ? 'drop' : 'drops'}`);
        sw.classList.toggle('empty', cnt <= 0);
        this._cache[key] = sig;
      }
    }

    if (this._cache.quills !== state.quills) {
      this.elQuillCnt.textContent = state.quills;
      this.elQuillPill.classList.toggle('empty', state.quills <= 0);
      this._cache.quills = state.quills;
    }

    if (this._cache.faces !== state.facesCount) {
      this.elFacesCnt.textContent = state.facesCount;
      this.elFacesPill.classList.toggle('empty', state.facesCount <= 0);
      this._cache.faces = state.facesCount;
    }

    if (this._cache.gen !== state.generation) {
      this.elGenDots.forEach((dot, i) => dot.classList.toggle('on', i < state.generation));
      this.elLayerBg.classList.toggle('on', true);
      this.elLayerSketch.classList.toggle('on', state.generation >= 1);
      this.elLayerColor.classList.toggle('on', state.generation >= 3);
      this.elLayerShadow.classList.toggle('on', state.generation >= 4);
      this.elLayerSketch.querySelector('span').textContent = state.generation >= 1 ? '◉' : '○';
      this.elLayerColor.querySelector('span').textContent = state.generation >= 3 ? '◉' : '○';
      this.elLayerShadow.querySelector('span').textContent = state.generation >= 4 ? '◉' : '○';
      this._cache.gen = state.generation;
    }

    const compStr = `${Math.floor(state.completeness)}%`;
    if (this._cache.complete !== compStr) {
      this.elComplete.textContent = compStr;
      this._cache.complete = compStr;
    }

    if (this._cache.parts !== state.partsRemaining) {
      this.elPartsCnt.textContent = state.partsRemaining;
      this._cache.parts = state.partsRemaining;
    }

    const keys = state.keys || [];
    const keySig = keys.map(k => `${k.keys.join('+')}|${k.label}|${+k.fresh}${+k.off}`).join(';');
    if (this._cache.keys !== keySig && this.elKeys) {
      this._cache.keys = keySig;
      this._renderKeys(this.elKeys, keys);
    }
    const keyState = `${+!!state.keysLocked}${+!!state.keysDim}${+!!state.keyCue}`;
    if (this._cache.keyState !== keyState && this.elKeys) {
      this._cache.keyState = keyState;
      this.elKeys.classList.toggle('locked', !!state.keysLocked);
      this.elKeys.classList.toggle('dim', !!state.keysDim);
      this.elKeys.classList.toggle('raised', !!state.keyCue);
    }

    const hint = state.hint || '';
    if (this._cache.hint !== hint) {
      this.elHint.textContent = hint;
      this.elHint.title = hint;
      this._cache.hint = hint;
    }

    // 3D prompt bar + tool slots 1/2/3 (§2.7)
    const promptText = state.promptText || '';
    if (this._cache.promptText !== promptText) {
      this.elPromptText.textContent = promptText;
      this._cache.promptText = promptText;
    }
    const fill = state.promptProgress >= 0 ? Math.round(state.promptProgress * 50) * 2 : -1;
    if (this._cache.promptFill !== fill) {
      this.elPromptFill.style.width = fill < 0 ? '0%' : `${fill}%`;
      this._cache.promptFill = fill;
    }
    // First-use key callout next to the count it explains (3D: F beside the glider count).
    const cue = state.keyCue ? `${state.keyCue.key}|${state.keyCue.label}` : '';
    if (this._cache.keyCue !== cue && this.elKeyCue) {
      this._cache.keyCue = cue;
      this.elKeyCue.classList.toggle('show', !!cue);
      this.elGaugeText.classList.toggle('cued', !!cue);
      if (state.keyCue) {
        this.elKeyCueKey.textContent = state.keyCue.key;
        this.elKeyCueLabel.textContent = state.keyCue.label;
      }
    }
    if (state.tools) {
      state.tools.forEach((tool, i) => {
        const el = this.elAiTools[i];
        if (!el) return;
        const cd = Math.round(tool.cd * 20) * 5;
        const sig = `${cd}_${tool.busy}_${tool.locked}`;
        if (this._cache[`tool${i}`] === sig) return;
        this._cache[`tool${i}`] = sig;
        el.classList.toggle('busy', tool.busy);
        el.classList.toggle('cooling', cd > 0);
        el.classList.toggle('locked', tool.locked);
        el.setAttribute('aria-disabled', String(tool.locked || tool.busy || cd > 0));
        el.querySelector('.ai-cd').style.height = `${cd}%`;
      });
    }
  }
}
