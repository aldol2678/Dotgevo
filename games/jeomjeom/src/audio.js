/**
 * Synthesized WebAudio pentatonic SFX ladder (§5.3) + subtle 3-layer BGM pulse.
 * An optional bundled sponsor cue, never an external request; gracefully silent if muted or AudioContext unavailable.
 */
import { PULSE_MP3_BASE64 } from './sponsor-pulse.js';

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

export class AudioSystem {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.musicLayer = 0;
    this.lastNote = 'C4';
    this._bgmTimer = 0;
    this._bgmStep = 0;
    this._pulseBuffer = null;
    this._pulseSource = null;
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
      if (PULSE_MP3_BASE64) {
        try {
          const bytes = Uint8Array.from(atob(PULSE_MP3_BASE64), (c) => c.charCodeAt(0));
          this.ctx.decodeAudioData(bytes.buffer)
            .then((buffer) => { this._pulseBuffer = buffer; })
            .catch(() => {});
        } catch { /* the synthesized pulse remains available */ }
      }
    } catch {
      this.ctx = null;
    }
  }

  setMuted(flag) {
    this.muted = !!flag;
    if (this.muted) this.stopVoiceWave();
    if (this.master && this.ctx) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.45, this.ctx.currentTime, 0.02);
    }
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
    this._tone(NOTES.C4, 0.16, 'triangle', 0.16, NOTES.D4);
  }

  playPickup(combo = 0) {
    const pitch = NOTES.C4 * (1 + Math.min(combo, 15) * 0.04);
    this._tone(pitch, 0.07, 'sine', 0.09);
  }

  playDash() {
    this._tone(NOTES.D4, 0.12, 'triangle', 0.14, NOTES.G4);
  }

  playMagnet() {
    this._tone(NOTES.E4 * 0.5, 0.32, 'sine', 0.14, NOTES.E4);
  }

  playShot(color = 'ink') {
    const base = color === 'vermilion' ? 460 : color === 'cobalt' ? 380 : color === 'ochre' ? 540 : 420;
    this._tone(base, 0.08, 'square', 0.07, base * 0.6);
  }

  playCut() {
    this._tone(NOTES.G4, 0.11, 'sawtooth', 0.11, NOTES.C5);
  }

  playRollBeat() {
    this._tone(130, 0.06, 'triangle', 0.11, 80);
  }

  playLunge() {
    this._tone(NOTES.D5, 0.15, 'triangle', 0.15, NOTES.G5);
  }

  playFaceClose(big = false) {
    this._tone(big ? NOTES.G5 : NOTES.D5, 0.28, 'triangle', 0.18, big ? NOTES.C6 : NOTES.G5);
    this._tone(NOTES.C4, 0.22, 'sine', 0.12);
  }

  playHit() {
    this._tone(160, 0.22, 'sawtooth', 0.18, 65);
  }

  playToast() {
    this._tone(680, 0.05, 'triangle', 0.06, 900);
  }

  playEvolve(noteName = 'D4') {
    this.lastNote = noteName;
    const freq = NOTES[noteName] || NOTES.D4;
    this._tone(freq, 0.35, 'triangle', 0.18);
    this._tone(freq * 1.5, 0.28, 'sine', 0.08);
  }

  playFold(step) {
    if (step === 1) this._tone(320, 0.18, 'triangle', 0.1, 220);
    else if (step === 2) this._tone(NOTES.A4 * 0.5, 0.55, 'sine', 0.14, NOTES.A4);
    else if (step === 3) {
      this.lastNote = 'C6';
      this._tone(NOTES.A5, 0.45, 'triangle', 0.16, NOTES.C6);
    }
  }

  /** Tool 7 starts the cue at the same event as the shockwave, not as a timer. */
  playVoiceWave() {
    if (this.muted) return;
    if (this._pulseBuffer && this.ctx?.state === 'running' && this.master) {
      this.stopVoiceWave();
      const voice = this.ctx.createBufferSource();
      voice.buffer = this._pulseBuffer;
      voice.connect(this.master);
      voice.onended = () => {
        voice.disconnect();
        if (this._pulseSource === voice) this._pulseSource = null;
      };
      this._pulseSource = voice;
      voice.start();
      return;
    }
    this._tone(196, 0.5, 'sawtooth', 0.07, 147);
    this._tone(392, 0.42, 'triangle', 0.09, 294);
    this._tone(88, 0.6, 'sine', 0.16, 55);
  }

  stopVoiceWave() {
    if (!this._pulseSource) return;
    const source = this._pulseSource;
    this._pulseSource = null;
    try { source.stop(); } catch { /* already ended */ }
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
