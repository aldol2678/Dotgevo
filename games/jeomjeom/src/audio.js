/**
 * Sponsor audio (ElevenLabs, browser-generated 2026-12-07) + WebAudio fallback.
 *
 * - 15 SFX MP3s + 4 narration lines (Amara, Eleven v4) live preloaded under
 *   sponsors/elevenlabs/ (see sponsors/elevenlabs/GENERATION_LOG.md). No runtime
 *   API calls: everything is bundled and preloaded, the in-game "generation"
 *   is pretend (GDD §2.7.1).
 * - Narration decision (Option A, Aldol 2026-12-07): the 1.5 s in GDD §2.7 is the
 *   voice-wave STUN duration (balance.json AI_ELEVEN_STUN_S), not the voice
 *   line. The recorded lines run 2.5–2.9 s and play over the stun.
 * - WebAudio synthesis stays as the fallback when an MP3 fails to load, and
 *   for playRollBeat / playLunge (no MP3 in this batch) and the BGM pulse.
 * - Gracefully silent if muted or AudioContext unavailable.
 */
const NOTES = {
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  G4: 392.00,
  A4: 440.00,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  G5: 783.99,
  A5: 880.00,
  C6: 1046.50,
};

// Paths are relative to the document (index.html at games/jeomjeom/).
const MP3_BASE = 'sponsors/elevenlabs/';
const SFX_FILES = {
  start: 'sfx/sfx-01-start.mp3',
  pickup: 'sfx/sfx-02-pickup.mp3',
  dash: 'sfx/sfx-03-dash.mp3',
  magnet: 'sfx/sfx-04-magnet.mp3',
  shot: 'sfx/sfx-05-shot.mp3',
  cut: 'sfx/sfx-06-cut.mp3',
  faceClose: 'sfx/sfx-07-face-close.mp3',
  hit: 'sfx/sfx-08-hit.mp3',
  evolve: 'sfx/sfx-09-evolve.mp3',
  fold: 'sfx/sfx-10-fold.mp3',
  toast: 'sfx/sfx-11-toast.mp3',
  voiceWave: 'sfx/sfx-12-voice-wave.mp3',
  land: 'sfx/sfx-13-land.mp3',
  blast: 'sfx/sfx-14-blast.mp3', // v2: ink blast (4+ hostiles in one close)
  tear: 'sfx/sfx-15-tear.mp3', // v2: window tear (escape UI lassoed)
};
const PAPER_SFX = {
  dotToLine: 'dot-to-line.wav',
  faceClose: 'face-close.wav',
  fold: 'plane-to-crane.wav',
  eraser: 'eraser-land.wav',
  pickup: 'ink-pickup.wav',
  hit: 'paper-hit.wav',
};
const PAPER_AUDIO_BASE = 'assets/paper/audio/';
// v2 Fold Studio cues (Ark, 2026-12-12): game-ready re-encodes, kept apart from the sponsor originals.
const FOLD_AUDIO_BASE = 'assets/v2/fold/sfx/';
const FOLD_VOLUME = { airWing: 0.7, bulwark: 0.7, block: 0.55, reflect: 0.75, wash: 0.6, hanji: 0.65, prism: 0.75, unfold: 0.55 };
const NARR_FILES = {
  n1: 'narr/narr-01-dot-to-line.mp3', // 0D → 1D
  n2: 'narr/narr-02-line-to-face.mp3', // 1D → 2D
  n3: 'narr/narr-03-face-to-fold.mp3', // 2D → 3D
  n4: 'narr/narr-04-dot-becomes-world.mp3', // ending
};

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.musicLayer = 0;
    this.lastNote = 'C4';
    this._bgmTimer = 0;
    this._bgmStep = 0;
    // MP3 load state per key: true = playable, false = failed (use synth
    // fallback), undefined = not yet known. Preload starts at construction so
    // the first user gesture can play immediately.
    this._mp3Ok = {};
    this._activeClips = new Map(); // Audio element -> base volume
    this._narrClip = null;
    this.paused = false;
    this._heldClips = new Set(); // clips stopped by a game pause, to carry on afterwards
    this._preloadMp3s();
  }

  _preloadMp3s() {
    if (typeof Audio === 'undefined') return;
    for (const [key, file] of [...Object.entries(SFX_FILES), ...Object.entries(NARR_FILES)]) {
      try {
        const probe = new Audio();
        probe.preload = 'auto';
        probe.src = MP3_BASE + file;
        probe.addEventListener('canplaythrough', () => { this._mp3Ok[key] = true; }, { once: true });
        probe.addEventListener('error', () => { this._mp3Ok[key] = false; }, { once: true });
        probe.load();
      } catch {
        this._mp3Ok[key] = false;
      }
    }
  }

  /**
   * Play a preloaded MP3. Returns the element, or null when the file is known
   * bad (caller falls back to synthesis). A play() rejection (e.g. file 404s
   * at play time) marks the file bad and runs `fallback` once.
   */
  _playMp3(key, file, { rate = 1, volume = 0.8, narration = false, fallback = null, base = MP3_BASE } = {}) {
    if (this.muted) return null;
    if (this._mp3Ok[key] === false) {
      if (fallback) fallback();
      return null;
    }
    if (typeof Audio === 'undefined') {
      if (fallback) fallback();
      return null;
    }
    if (narration && this._narrClip) {
      try { this._narrClip.pause(); this._narrClip.currentTime = 0; } catch { /* ignore */ }
      this._activeClips.delete(this._narrClip);
      this._narrClip = null;
    }
    const el = new Audio(base + file);
    el.preload = 'auto';
    el.playbackRate = rate;
    // A changed rate is a changed note (the face-close chain climbs a scale), not a faster clip.
    if (rate !== 1) {
      el.preservesPitch = false;
      el.mozPreservesPitch = false;
      el.webkitPreservesPitch = false;
    }
    el.volume = volume;
    if (narration) this._narrClip = el;
    this._activeClips.set(el, volume);
    el.addEventListener('ended', () => {
      this._activeClips.delete(el);
      if (this._narrClip === el) this._narrClip = null;
    });
    el.play().catch(() => {
      this._mp3Ok[key] = false;
      this._activeClips.delete(el);
      if (this._narrClip === el) this._narrClip = null;
      if (fallback) fallback();
    });
    return el;
  }

  playPaperCue(cue, volume = 0.32) {
    if (!this.paused && Object.hasOwn(PAPER_SFX, cue)) {
      this._playMp3(`paper:${cue}`, PAPER_SFX[cue], { volume, base: PAPER_AUDIO_BASE });
    }
  }

  /** v2 only: probe the fold cues so the first one plays without a gap. `files` is FOLD_CUES. */
  preloadFoldCues(files) {
    this._foldFiles = files;
    if (typeof Audio === 'undefined') return;
    for (const [cue, file] of Object.entries(files)) {
      try {
        const probe = new Audio();
        probe.preload = 'auto';
        probe.src = FOLD_AUDIO_BASE + file;
        probe.addEventListener('error', () => { this._mp3Ok[`fold:${cue}`] = false; }, { once: true });
        probe.load();
      } catch {
        this._mp3Ok[`fold:${cue}`] = false;
      }
    }
  }

  /** A Fold Studio cue through the same mute, pause and volume path as every other clip. */
  playFoldCue(cue, fallback = null) {
    const file = this._foldFiles?.[cue];
    if (this.paused || !file) return null;
    return this._playMp3(`fold:${cue}`, file, { volume: FOLD_VOLUME[cue] ?? 0.65, base: FOLD_AUDIO_BASE, fallback });
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.45;
      this.master.connect(this.ctx.destination);
    } catch {
      this.ctx = null;
    }
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.45, this.ctx.currentTime, 0.02);
    }
    for (const [el, base] of this._activeClips) {
      try { el.volume = this.muted ? 0 : base; } catch { /* ignore */ }
    }
    if (this.muted && this._narrClip) {
      try { this._narrClip.pause(); } catch { /* ignore */ }
    }
  }

  /**
   * Hold the clips that are sounding while the game is paused (or its tab is
   * hidden) and let them carry on afterwards. `resume: false` drops them
   * instead: a run restarted from the pause menu must not finish the old
   * run's narration.
   */
  setPaused(flag, { resume = true } = {}) {
    const paused = !!flag;
    if (paused === this.paused) return;
    this.paused = paused;
    if (paused) {
      for (const el of this._activeClips.keys()) {
        if (el.paused) continue; // already stopped by mute; not ours to restart
        try { el.pause(); } catch { /* ignore */ }
        this._heldClips.add(el);
      }
      return;
    }
    const drop = (el) => {
      this._activeClips.delete(el);
      if (this._narrClip === el) this._narrClip = null;
    };
    for (const el of this._heldClips) {
      if (resume && !this.muted && this._activeClips.has(el)) el.play().catch(() => drop(el));
      else drop(el);
    }
    this._heldClips.clear();
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return this.muted;
  }

  setMusicLayer(layer) {
    this.musicLayer = Math.max(0, Math.min(4, layer));
  }

  _tone(freq, dur, type = 'sine', gainVal = 0.14, slideTo = null) {
    if (this.muted || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    }
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(gainVal, now + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  playStart() {
    this.unlock();
    this.lastNote = 'C4';
    this._playMp3('start', SFX_FILES.start, {
      fallback: () => this._tone(NOTES.C4, 0.16, 'triangle', 0.16, NOTES.D4),
    });
  }

  playPickup(combo = 0) {
    // MP3 pitch can't shift, so the combo ladder is a playback-rate rise.
    const rate = 1 + Math.min(combo, 15) * 0.02;
    this._playMp3('pickup', SFX_FILES.pickup, {
      rate,
      volume: 0.7,
      fallback: () => {
        const pitch = NOTES.C4 * (1 + Math.min(combo, 15) * 0.04);
        this._tone(pitch, 0.07, 'sine', 0.09);
      },
    });
  }

  playDash() {
    this._playMp3('dash', SFX_FILES.dash, {
      fallback: () => this._tone(NOTES.D4, 0.12, 'triangle', 0.14, NOTES.G4),
    });
  }

  playMagnet() {
    this._playMp3('magnet', SFX_FILES.magnet, {
      fallback: () => this._tone(NOTES.E4 * 0.5, 0.32, 'sine', 0.14, NOTES.E4),
    });
  }

  playShot(color = 'ink') {
    this._playMp3('shot', SFX_FILES.shot, {
      volume: 0.7,
      fallback: () => {
        const base = color === 'vermilion' ? 460 : color === 'cobalt' ? 380 : color === 'ochre' ? 540 : 420;
        this._tone(base, 0.08, 'square', 0.07, base * 0.6);
      },
    });
  }

  playCut() {
    this._playMp3('cut', SFX_FILES.cut, {
      fallback: () => this._tone(NOTES.G4, 0.11, 'sawtooth', 0.11, NOTES.C5),
    });
  }

  playRollBeat() {
    // No MP3 in this batch — synthesis stays.
    this._tone(130, 0.06, 'triangle', 0.11, 80);
  }

  playLand() {
    // Paper touching down after a jump or a fall in 3D. The clip peaks at full
    // scale and lands often, so it sits well under the other effects.
    this._playMp3('land', SFX_FILES.land, {
      volume: 0.5,
      fallback: () => this.playRollBeat(),
    });
  }

  playLunge() {
    // No MP3 in this batch — synthesis stays.
    this._tone(NOTES.D5, 0.15, 'triangle', 0.15, NOTES.G5);
  }

  /** `semitones` raises the close for each face of a chain (balance d2.P2_CHAIN_PITCH_STEPS). */
  playFaceClose(big = false, semitones = 0) {
    const rate = 2 ** (Math.max(0, semitones) / 12);
    this._playMp3('faceClose', SFX_FILES.faceClose, {
      rate,
      volume: big ? 0.9 : 0.8,
      fallback: () => {
        this._tone((big ? NOTES.G5 : NOTES.D5) * rate, 0.28, 'triangle', 0.18, (big ? NOTES.C6 : NOTES.G5) * rate);
        this._tone(NOTES.C4 * rate, 0.22, 'sine', 0.12);
      },
    });
  }

  playHit() {
    this._playMp3('hit', SFX_FILES.hit, {
      fallback: () => this._tone(160, 0.22, 'sawtooth', 0.18, 65),
    });
  }

  /** v2 ink blast: 4+ hostiles closed in one lasso. MP3 is the explosion SFX (sfx-14). */
  playBlast() {
    this._playMp3('blast', SFX_FILES.blast, {
      volume: 0.9,
      fallback: () => {
        this._tone(120, 0.5, 'sine', 0.2, 50); // deep paper boom
        this._tone(NOTES.A5, 0.4, 'triangle', 0.14, NOTES.C6); // bright chime burst
      },
    });
  }

  /** v2 window tear: escape UI lassoed, the window rips open. MP3 is the tear SFX (sfx-15). */
  playTear() {
    this._playMp3('tear', SFX_FILES.tear, {
      volume: 0.85,
      fallback: () => {
        this._tone(900, 0.35, 'sawtooth', 0.08, 240); // crisp paper rip
        this._tone(196, 0.5, 'sine', 0.12, 147); // low warm tone
      },
    });
  }

  playToast() {
    this._playMp3('toast', SFX_FILES.toast, {
      volume: 0.6,
      fallback: () => this._tone(680, 0.05, 'triangle', 0.06, 900),
    });
  }

  playEvolve(noteName = 'D4') {
    this.lastNote = noteName;
    const freq = NOTES[noteName] || NOTES.D4;
    this._playMp3('evolve', SFX_FILES.evolve, {
      fallback: () => {
        this._tone(freq, 0.35, 'triangle', 0.18);
        this._tone(freq * 1.5, 0.28, 'sine', 0.08);
      },
    });
  }

  playFold(step) {
    this._playMp3('fold', SFX_FILES.fold, {
      fallback: () => {
        if (step === 1) this._tone(320, 0.18, 'triangle', 0.1, 220);
        else if (step === 2) this._tone(NOTES.A4 * 0.5, 0.55, 'sine', 0.14, NOTES.A4);
        else if (step === 3) {
          this.lastNote = 'C6';
          this._tone(NOTES.A5, 0.45, 'triangle', 0.16, NOTES.C6);
        }
      },
    });
    if (step === 3) this.lastNote = 'C6';
  }

  /**
   * Tool 7 (ElevenLabs): the sonic ring attack. The MP3 is the ring SFX
   * (sfx-12); the spoken narration lines are playNarration(), not this.
   * The 1.5 s stun lives in balance.json (AI_ELEVEN_STUN_S), not here.
   */
  playVoiceWave() {
    this._playMp3('voiceWave', SFX_FILES.voiceWave, {
      volume: 0.9,
      fallback: () => {
        this._tone(196, 0.5, 'sawtooth', 0.07, 147);
        this._tone(392, 0.42, 'triangle', 0.09, 294);
        this._tone(88, 0.6, 'sine', 0.16, 55);
      },
    });
  }

  /**
   * Spoken narration (Option A): one line per dimension transition.
   * Lines run 2.5–2.9 s and play over the 1.5 s stun. Single channel: a new
   * line stops the previous one. No synth fallback — if the file is missing
   * the line is silently skipped (warned once in the console).
   */
  playNarration(line) {
    const file = NARR_FILES[line];
    if (!file) return;
    if (this._mp3Ok[line] === false) {
      console.warn('[JeomJeom] narration file unavailable:', line);
      return;
    }
    this._playMp3(line, file, { volume: 0.9, narration: true });
  }

  update(dt) {
    if (this.muted || !this.ctx || !this.master || this.musicLayer <= 0) return;
    this._bgmTimer += dt;
    const interval = 0.42;
    if (this._bgmTimer < interval) return;
    this._bgmTimer -= interval;
    const step = this._bgmStep++;

    // Layer 1: soft bass pulse
    if (step % 2 === 0) {
      const bass = [130.81, 146.83, 164.81, 130.81][(step >> 1) % 4];
      this._tone(bass, 0.2, 'sine', 0.045);
    }
    // Layer 2: light pentatonic arpeggio
    if (this.musicLayer >= 2) {
      const arp = [NOTES.C4, NOTES.D4, NOTES.E4, NOTES.G4, NOTES.A4, NOTES.G4, NOTES.E4, NOTES.D4];
      this._tone(arp[step % arp.length], 0.14, 'triangle', 0.032);
    }
    // Layer 3+: warm pad chord tone
    if (this.musicLayer >= 3 && step % 4 === 0) {
      const pad = this.musicLayer >= 4 ? NOTES.A5 * 0.5 : NOTES.G4 * 0.5;
      this._tone(pad, 0.75, 'sine', 0.03);
    }
  }
}
