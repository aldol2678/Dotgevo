import {
  ELEMENT_LIST,
  PALETTE,
  mulberry32,
  generateRunId,
  createPaperTextureCanvas,
  clamp,
} from './rng.js';
import { AUGMENT_ENABLED, AugmentArchive, createAugmentState, handoffAugments, offerAugments, pickAugment, readHandoffAugments } from './augments.js';
import { AugmentChoice, showAugmentResult } from './augment-ui.js';
import { AudioSystem } from './audio.js';
import { PaperEffects, paperBitmap } from './paper-assets.js';
import { ParticlePool } from './particles.js';
import { HudController } from './hud.js';
import { resultHeading, restartLabel } from './result.js';
import { Stage0D } from './stage0d.js';
import { makeFaceHistory, readLegacy, recordFace } from './legacy.js';
import { OPENING_SECONDS, CRUMPLE_SECONDS, drawOpening, drawFirstLine, drawFirstTriangle, drawCrumple } from './paper-motion.js';
import { EraserExe } from './eraser-exe.js';
import { earnedStamps } from './stamps.js';

const COLOR_NAME = { ink: 'Ink', vermilion: 'Vermilion', cobalt: 'Cobalt', ochre: 'Ochre' };

/**
 * Core Game Engine: fixed 60Hz logic step, Canvas2D render, shared run state,
 * 0D -> 1D -> 2D -> Fold -> 3D -> Result/Archive lifecycle.
 * The 3D stage is WebGL (stage3d.js) when available; the Canvas2D fold + placeholder remain as fallback.
 */
export class GameEngine {
  constructor(balance, stageFactories = {}) {
    this.balance = balance;
    this.stageFactories = stageFactories;
    this.W = balance.common.WORLD_W;
    this.H = balance.common.WORLD_H;
    this.FIXED_DT = 1 / balance.common.LOGIC_HZ;

    this.canvas = document.getElementById('game-canvas');
    this.ctx = this.canvas.getContext('2d');
    this.paperBg = createPaperTextureCanvas(this.W, this.H);

    this.audio = new AudioSystem();
    this.paperEffects = new PaperEffects();
    this.particles = new ParticlePool(balance.common.PARTICLE_CAP);
    this.hud = new HudController(
      balance,
      (color) => this.pickColor(color),
      () => this.toggleMute(),
      () => this.triggerBgEasterEgg(),
      (slot) => {
        if (this.mode === '3d' && !this.paused && !this.choice.active) this.input.toolPressed = slot;
      },
    );

    this.augmentsEnabled = (balance.common.AUGMENT_ENABLED ?? AUGMENT_ENABLED) &&
      new URLSearchParams(window.location.search).get('augments') !== 'off';
    this.choice = new AugmentChoice();
    this.augmentArchive = new AugmentArchive();
    this.heldKeys = new Set();
    this.blockedKeys = new Set();
    this.pauseOverlay = document.getElementById('pause-overlay');
    this.glLostOverlay = document.getElementById('gl-lost-overlay');
    this.glLost = false;
    this.glLostAt = 0;
    this.lastHandoffState = null;
    this.resultOverlay = document.getElementById('result-overlay');

    // Input state
    this.input = {
      up: false, down: false, left: false, right: false,
      // Burst (Space) and the ink action (left click or F): held state plus a one-frame press.
      spaceDown: false, spacePressed: false,
      fDown: false, fPressed: false,
      mouseX: this.W / 2, mouseY: this.H / 2,
      mouseDown: false, mousePressed: false,
      mouseMoved: false, // the pointer moved or clicked this frame: the line aims at it from then on
      toolPressed: 0, // 1 | 2 | 3 on the frame a 3D tool slot was pressed or clicked
    };
    // A one-line message that takes over the hint for a moment (an empty colour, a missing cost).
    this.tip = { text: '', left: 0 };
    this.wheelAt = -Infinity;

    // Performance metrics
    this.fps = 60;
    this.frameCount = 0;
    this.fpsTimer = 0;
    this.fpsSamples = [];
    this.firstFrameRenderedAt = null;
    this.bootTime = performance.now();

    // Post-evolution action lock (§5.1): Space/F/click are ignored for a moment after a dimension change,
    // and anything held across the change stays ignored until it is released.
    this.actionLockTimer = 0;
    this.heldLatch = { space: false, f: false, mouse: false };

    // Global visual juice
    this.hitstopTimer = 0;
    this.hitstopKeepsInput = false;
    this.slowmoTimer = 0;
    this.flashTimer = 0;
    this.flashColor = PALETTE.paper;
    this.shakeTimer = 0;
    this.shakeMag = 0;
    this.bgHiddenTimer = 0;

    // Eye & animation shared state
    this.eyeX = this.W / 2;
    this.eyeY = this.H / 2;
    this.eyeExpression = 'idle';
    this.eyeExprTimer = 0;
    this.blinkPhase = 0;

    // Lifecycle
    this.mode = 'ready'; // ready | 0d | 1d | 2d | fold | 3d | result
    this.paused = false;
    this.lastTs = 0;
    this.accum = 0;

    this.stage0d = new Stage0D(this);
    this.stage1d = null;
    this.stage2d = null;
    this.fold3d = null;
    this.stage3d = null;
    this.stage3dGL = null; // prewarmed WebGL stage, reused across runs
    this.foldSnapshot = document.createElement('canvas');
    this.foldSnapshot.width = this.W;
    this.foldSnapshot.height = this.H;
    this.trackLog = [];
    this.resultCtrl = null;
    this.paperOpening = new URLSearchParams(window.location?.search).get('opening') !== 'dot';
    this.reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.previousImprint = null;
    this.eraserExe = new EraserExe();

    this._initRunState();
    this._bindInputs();
    this._exposeContract();
  }

  _initRunState(seed = null) {
    this.paperEffects.clear();
    this.seed = seed ?? (Math.floor(Date.now() % 900000) + 100000);
    this.runId = generateRunId();
    this.choice.reset();
    this.tip = { text: '', left: 0 };
    this.legend = [];
    this.crumple = null;
    this.eraserExe.reset();
    this.augmentState = createAugmentState();
    this.augment3D = null;
    this.resultCommitted = false;
    this.playStartedAt = null;
    this.finishedWallMs = null;
    this.firstDirectFace = null;
    this.choice.showStamps([], {}, '0D');
    this.startedAt = Date.now();
    this.rand = mulberry32(this.seed);

    this.timeMs = 0;
    this.time0dEndMs = null;
    this.time1dEndMs = null;
    this.time2dEndMs = null;
    this.firstFaceCloseMethod = null;
    this.firstFaceCloseMs = null;
    this.pickupMarks = [];
    this.firstImprint = null;
    this.firstFaceOutline = null;
    this.openingDirection = { x: 0, y: 0 };

    this.score = 0;
    this.scoreBreakdown = {
      drops: 0,
      vertices: 0,
      faces: 0,
      purified: 0,
      enemies: 0,
      quills: 0,
      boss: 0,
      bonuses: 0,
    };
    this.combo = 0;
    this.comboTimer = 0;
    this.comboMax = 1.0;

    this.ink = this.balance.common.INK_MAX;
    this.invulnTimer = 0;
    this.hitCount = 0;

    // v1.6 run counters: the face chain, what the eraser rubbed out and what came back, how the
    // boss was called, and the challenge stamps the finished run earned.
    this.faceChainMax = 0;
    this.linesErased = 0;
    this.residuesRestored = 0;
    this.bossEnteredBy = null;
    this.stamps = [];

    // Inherited resources (§3.9)
    this.dropsByColor = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0 };
    this.dropsCollectedByColor = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0 };
    this.dotsCollectedTotal = 0;
    this.selectedColor = 'ink';

    this.quills = 0;
    this.quillsTotal = 0;
    this.quillsSpent = 0;

    this.vertices = 0;
    this.legacyMarks = { pins: [], smudges: [] };
    this.purifiedCount = 0;
    this.generation = 1;
    this.completeness = 0;
    this.collectedFaces = [];
    this.faceHistory = makeFaceHistory();
    this.purifiedArtworkFaces = this.faceHistory.purifiedFaces;
    this.firstArtworkFace = null;
    this.dashMarks = [];
    this.style0D = 'whip';
    this.style1D = 'ward';
    this.facesTotal = 0;
    this.facesByColor = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0, none: 0 };
    this.traits = new Set();

    // Archive layers (§3.10)
    this.dotPath = [];
    this.lineStrokes = [];
    this.origamiSilhouette = [];

    this.reachedDimension = '0D';
    this.won = false;
    this.handoffPayload = null;
    clearTimeout(this.restartButtonTimeout);
    this.restartReadyAt = 0;
    this.trackLog = [];
    this.actionLockTimer = 0;
    this.heldLatch = { space: false, f: false, mouse: false };
    this.timeCapUsed = { d0: false, d1: false };
    this.glLost = false;
    this.lastHandoffState = null;
    if (this.glLostOverlay) this.glLostOverlay.classList.add('hidden');
    if (this.stage3d && this.stage3d.exit) this.stage3d.exit();
    this.stage3d = null;

    this.particles.clear();
    this.hud.reset();
    this.pauseOverlay.classList.add('hidden');
    this.resultOverlay.classList.add('hidden');
  }

  get multiplier() {
    const c = this.balance.common;
    return Math.min(c.COMBO_CAP, 1.0 + c.COMBO_STEP * Math.min(this.combo, 30));
  }

  get totalDropsRemaining() {
    return (
      this.dropsByColor.ink +
      this.dropsByColor.vermilion +
      this.dropsByColor.cobalt +
      this.dropsByColor.ochre
    );
  }

  start() {
    this.mode = 'ready';
    this.stage0d.enter(true);
    this.lastTs = performance.now();
    requestAnimationFrame((ts) => this._loop(ts));
  }

  restart(autoStart = true) {
    this._initRunState();
    this.paused = false;
    this.audio.setPaused(false, { resume: false });
    if (autoStart) {
      this._beginPlay();
    } else {
      this.mode = 'ready';
      this.stage0d.enter(true);
    }
  }

  /** A short pause for something the player did. Unlike a hit, it does not drop the keys pressed during it. */
  holdBeat(seconds) {
    if (!(seconds > 0)) return;
    if (this.hitstopTimer <= 0) this.hitstopKeepsInput = true;
    this.hitstopTimer = Math.max(this.hitstopTimer, seconds);
  }

  _beginPlay(direction = { x: 0, y: 0 }) {
    this.openingDirection = direction;
    this.playStartedAt = performance.now();
    this.audio.playStart();
    this.audio.setMusicLayer(1);
    this.mode = '0d';
    this.reachedDimension = '0D';
    this.hud.setState('playing');
    this.stage0d.enter(true);
    this.particles.ring(this.W / 2, this.H / 2, 160, 'ink', 0.4);
  }

  toggleMute() {
    const muted = this.audio.toggleMute();
    this.hud.setMutedVisual(muted);
  }

  triggerBgEasterEgg() {
    if (this.mode === '2d') {
      this.bgHiddenTimer = 0.5;
    }
  }

  selectColor(colorKey) {
    if (!ELEMENT_LIST.includes(colorKey)) return false;
    if ((this.dropsByColor[colorKey] || 0) <= 0) return false;
    this.selectedColor = colorKey;
    return true;
  }

  /** Colours are loaded and spent only on the line and the plane. */
  get colorsInPlay() {
    return this.mode === '1d' || this.mode === '2d';
  }

  /** 1–4 or a swatch: load that colour, or say why not when its bottle is empty. */
  pickColor(colorKey) {
    if (this.selectColor(colorKey)) return true;
    if (COLOR_NAME[colorKey] && this.colorsInPlay) {
      this.hud.shakeSwatch(colorKey);
      this.showTip(`No ${COLOR_NAME[colorKey]} drops yet`);
    }
    return false;
  }

  /** Scroll or E: step to the next colour that still has drops. Empty bottles are skipped. */
  cycleColor(step) {
    if (!this.colorsInPlay) return false;
    const n = ELEMENT_LIST.length;
    const at = ELEMENT_LIST.indexOf(this.selectedColor);
    for (let i = 1; i < n; i++) {
      const next = ELEMENT_LIST[(((at + step * i) % n) + n) % n];
      if ((this.dropsByColor[next] || 0) > 0) {
        this.selectedColor = next;
        return true;
      }
    }
    return false;
  }

  showTip(text, seconds = 1.6) {
    this.tip.text = text;
    this.tip.left = seconds;
  }

  ensureValidSelectedColor() {
    if ((this.dropsByColor[this.selectedColor] || 0) > 0) return;
    for (const c of ELEMENT_LIST) {
      if ((this.dropsByColor[c] || 0) > 0) {
        this.selectedColor = c;
        return;
      }
    }
    this.selectedColor = 'ink';
  }

  addDropToInventory(colorKey, amount = 1) {
    const cap = this.balance.d0.P0_DROP_CAP;
    const room = Math.max(0, cap - this.totalDropsRemaining);
    const added = Math.min(amount, room);
    if (added > 0) {
      this.dropsByColor[colorKey] = (this.dropsByColor[colorKey] || 0) + added;
    }
    this.dropsCollectedByColor[colorKey] = (this.dropsCollectedByColor[colorKey] || 0) + amount;
    this.dotsCollectedTotal += amount;
    this.ensureValidSelectedColor();
  }

  stockBonusDrop(colorKey) {
    if (!ELEMENT_LIST.includes(colorKey) || this.totalDropsRemaining >= this.balance.d0.P0_DROP_CAP) return false;
    this.dropsByColor[colorKey]++;
    this.ensureValidSelectedColor();
    return true;
  }

  collectInkDrop(colorKey, x, y) {
    if (this.mode === '0d') {
      this.pickupMarks.push({ x, y, color: colorKey });
      if (this.pickupMarks.length > 8) this.pickupMarks.shift();
    }
    this.addDropToInventory(colorKey, 1);
    this.addCombo(1);
    const pts = Math.round(10 * this.multiplier);
    this.score += pts;
    this.scoreBreakdown.drops += pts;
    if (this.mode === '2d') {
      this.completeness = clamp(this.completeness + this.balance.completeness.COMPLETE_PER_DROP, 0, 100);
    }
    this.audio.playPickup(this.combo);
    this.audio.playPaperCue?.('pickup', 0.24);
    this.paperEffects?.add('inkPickup', x, y, 58);
  }

  addQuills(amount) {
    const cap = this.balance.d1.P1_QUILL_CAP;
    const next = Math.min(cap, this.quills + amount);
    const gained = next - this.quills;
    this.quills = next;
    this.quillsTotal += Math.max(0, gained);
  }

  spendQuills(amount) {
    if (this.quills < amount) return false;
    this.quills -= amount;
    this.quillsSpent += amount;
    const pts = 30 * amount;
    this.score += pts;
    this.scoreBreakdown.quills += pts;
    return true;
  }

  addVertex(x, y) {
    if (this.mode === '1d' && this.legacyMarks.pins.length < this.balance.d2.PURIFY_PIN_MAX) {
      this.legacyMarks.pins.push({ x, y });
    }
    this.vertices += 1;
    const pts = Math.round(250 * this.multiplier);
    this.score += pts;
    this.scoreBreakdown.vertices += pts;
    this.particles.floatText(x, y - 16, `+${pts}`, 'vermilion', 0.8);
  }

  addEnemyScore(x, y) {
    this.addCombo(2);
    this.score += 50;
    this.scoreBreakdown.enemies += 50;
    this.particles.floatText(x, y - 14, '+50', 'ink', 0.6);
  }

  addCombo(steps) {
    this.combo = Math.min(30, this.combo + steps);
    this.comboTimer = this.balance.common.COMBO_WINDOW_S;
    if (this.multiplier > this.comboMax) {
      this.comboMax = this.multiplier;
    }
  }

  grantInvuln(sec) {
    this.invulnTimer = Math.max(this.invulnTimer, sec);
  }

  /**
   * `spareLastInk` leaves the final drop in place (the hit still lands and is counted);
   * `invulnS` replaces the usual grace period after the hit.
   */
  damageEye(x, y, onGaugePenalty, { spareLastInk = false, invulnS } = {}) {
    if (this.invulnTimer > 0 || this.choice.active || this.mode === 'result') return false;
    const defense = this.nextAugmentDefense();
    if (defense) {
      this.consumeCharge(defense);
      this.grantInvuln(this.balance.common.INVULN_S);
      this.particles.ring(x, y, 52, 'ochre', 0.35);
      return false;
    }
    const spared = spareLastInk && this.ink <= 1;
    if (!spared) this.ink = Math.max(0, this.ink - 1);
    if (this.mode === '0d' || this.mode === '1d') {
      this.legacyMarks.smudges.push({ x, y });
      if (this.legacyMarks.smudges.length > this.balance.d2.PURIFY_SMUDGE_MAX) {
        this.legacyMarks.smudges.shift();
      }
    }
    this.hitCount += 1;
    this.combo = 0;
    this.comboTimer = 0;
    this.invulnTimer = invulnS ?? this.balance.common.INVULN_S;
    this.hitstopTimer = this.balance.common.HITSTOP_MS / 1000;
    this.hitstopKeepsInput = false;
    this.shakeTimer = 0.22;
    this.shakeMag = 7;
    this.flashTimer = 0.16;
    this.flashColor = PALETTE.vermilion;
    this.eyeExpression = 'hit';
    this.eyeExprTimer = 0.5;
    // The page crumples around the hit, and ERASER.EXE reports what it took.
    this.crumple = { x, y, age: 0, seed: this.hitCount };
    if (spared) this.eraserExe?.say('spared');
    else if (this.ink === 1) this.eraserExe?.say('lastInk');
    else if (this.ink > 0) this.eraserExe?.say('hit', this.hitCount);
    if (onGaugePenalty) onGaugePenalty();
    this.audio.playHit();
    this.audio.playPaperCue?.('hit');
    this.paperEffects?.add('paperHit', x, y, 84);
    this.particles.burst(x, y, 14, 'vermilion', 180, 'scrap', 0.45);
    this.particles.ring(x, y, 65, 'vermilion', 0.35);

    if (this.ink <= 0) {
      if (this.mode === '3d') window.JeomJeom.complete3D({ ok: false, reason: 'ink' });
      else this.finishRun(false);
    } else if (this.mode === '3d') {
      this.restoreInk();
    }
    return true;
  }

  get wallMs() {
    return this.finishedWallMs ?? (this.playStartedAt === null ? 0 : Math.round(performance.now() - this.playStartedAt));
  }

  recordFirstDirectFace() {
    if (this.firstDirectFace) return;
    this.firstDirectFace = {
      playMs: Math.round(this.timeMs), wallMs: this.wallMs, choiceMs: this.augmentState.choiceMs,
      route: this.stage1d?.circuit.closedBy ?? 'cap', caps: { ...this.timeCapUsed },
      methods: this.augmentState.picks.map(p => p.method),
    };
    this.track('first_direct_face', this.firstDirectFace);
  }

  hasAugment(id) {
    if (!this.augmentsEnabled) return false;
    if (this.mode === '3d' && this.augment3D) return this.augment3D.picks.includes(id);
    return this.augmentState.picks.some(p => p.id === id);
  }

  get augmentCharges() {
    return this.augment3D?.charges ?? this.augmentState.charges;
  }

  get selectedAugments() {
    return this.augment3D ? this.augment3D.picks.filter(Boolean) : this.augmentState.picks.map(p => p.id);
  }

  updateAugmentStamps() {
    this.choice.showStamps(this.selectedAugments, this.augmentCharges, this.reachedDimension);
  }

  consumeCharge(id) {
    this.augmentCharges[id] = 0;
    this.updateAugmentStamps();
    this.track('augment_effect', { id, remaining: 0, dimension: this.reachedDimension });
  }

  nextAugmentDefense() {
    if (this.augmentCharges.margin === 1) return 'margin';
    if (this.mode === '3d' && this.augmentCharges.fortress === 1) return 'fortress';
    return null;
  }

  canRestoreInk() {
    return this.mode === '3d' && this.augmentCharges.restore === 1;
  }

  restoreInk() {
    if (!this.canRestoreInk() || this.ink <= 0 || this.ink >= this.balance.common.INK_MAX) return;
    this.consumeCharge('restore');
    this.ink++;
  }

  /** Lightweight analytics hook (§10): listeners can subscribe to `jeomjeom:track`. */
  track(name, detail = {}) {
    const entry = { name, ...detail };
    this.trackLog.push(entry);
    if (this.trackLog.length > 64) this.trackLog.shift();
    window.dispatchEvent(new CustomEvent('jeomjeom:track', { detail: entry }));
  }

  get _glReady() {
    return !!this.stage3dGL && !this.stage3dGL.contextLost;
  }

  /** WebGL context lost while the GL stage is on screen: freeze the run instead of showing a blank stage. */
  onGLContextLost(stage) {
    if (this.mode !== '3d' || this.stage3d !== stage) return; // prewarmed or result screen: nothing to freeze
    this.glLost = true;
    this.glLostAt = performance.now();
    if (this.glLostOverlay) this.glLostOverlay.classList.remove('hidden');
    this.track('gl_context_lost', { timeMs: Math.round(this.timeMs) });
  }

  onGLContextRestored(stage) {
    if (!this.glLost || this.stage3d !== stage) return;
    this.glLost = false;
    if (this.glLostOverlay) this.glLostOverlay.classList.add('hidden');
    this.hud.showNotice('Canvas restored', this.timeMs / 1000, this.audio);
    this.track('gl_context_restored', { timeMs: Math.round(this.timeMs) });
  }

  /** The context did not come back in time: carry the run on in the Canvas2D stage with the same handoff. */
  _fallbackFromLostGL() {
    const remaining = this.stage3d?.parts;
    this.glLost = false;
    if (this.glLostOverlay) this.glLostOverlay.classList.add('hidden');
    if (this.stage3d && this.stage3d.exit) this.stage3d.exit();
    this.track('gl_fallback', { timeMs: Math.round(this.timeMs) });
    if (this.stageFactories.create3D && this.lastHandoffState) {
      this.stage3d = this.stageFactories.create3D(this);
      this.stage3d.enter(this.lastHandoffState, remaining);
      this.hud.showNotice('Continuing in a simpler view', this.timeMs / 1000, this.audio);
    } else {
      this.stage3d = null;
      this.finishRun(true);
    }
  }

  /** Called by main.js once the WebGL stage module has loaded. Builds and prewarms it off the critical path. */
  install3D(Stage3DClass) {
    if (this.stage3dGL || !Stage3DClass || !Stage3DClass.isSupported()) return false;
    try {
      this.stage3dGL = new Stage3DClass(this);
      return true;
    } catch (err) {
      console.warn('[JeomJeom] WebGL 3D stage unavailable, using Canvas2D fallback:', err);
      this.stage3dGL = null;
      return false;
    }
  }

  triggerEvolution(noteName, filename, x, y) {
    this.audio.playEvolve(noteName);
    this.slowmoTimer = 0.15;
    this.flashTimer = 0.25;
    this.flashColor = PALETTE.paper;
    this.eyeExpression = 'sparkle';
    this.eyeExprTimer = 0.6;
    this.hud.pulseGauge();
    if (filename) this.hud.setFrame(this.hud._cache.frame || 'terminal', filename);
    this.particles.ring(x, y, 140, 'ink', 0.5);
    this.particles.burst(x, y, 18, 'vermilion', 160, 'scrap', 0.5);
  }

  recordDotPath(x, y) {
    if (this.dotPath.length < this.balance.archive.ART_DOT_PATH_MAX) {
      this.dotPath.push({ x, y });
    }
  }

  recordLineStroke(x1, y1, x2, y2, color) {
    if (this.lineStrokes.length < this.balance.archive.ART_STROKES_MAX) {
      this.lineStrokes.push({ x1, y1, x2, y2, color });
    }
  }

  _lockActions() {
    this.actionLockTimer = this.balance.common.EVOLVE_INPUT_LOCK_S;
  }

  /** Hide action inputs from the stage while locked; returns the real held state to restore afterwards. */
  _maskActions(dt) {
    const inp = this.input;
    const latch = this.heldLatch;
    const locked = this.actionLockTimer > 0;
    if (locked) {
      this.actionLockTimer = Math.max(0, this.actionLockTimer - dt);
      if (inp.spaceDown) latch.space = true;
      if (inp.fDown) latch.f = true;
      if (inp.mouseDown) latch.mouse = true;
      inp.spacePressed = false;
      inp.fPressed = false;
      inp.mousePressed = false;
      inp.toolPressed = 0;
    }
    if (!locked && !latch.space && !latch.f && !latch.mouse) return null;
    const real = { spaceDown: inp.spaceDown, fDown: inp.fDown, mouseDown: inp.mouseDown };
    if (locked || latch.space) inp.spaceDown = false;
    if (locked || latch.f) inp.fDown = false;
    if (locked || latch.mouse) inp.mouseDown = false;
    return real;
  }

  /** Safety net (§3.3, v1.2.2): 0D after 30s and 1D after 28s move on regardless of gauge. */
  _checkTimeCaps() {
    const nowS = this.timeMs / 1000;
    if (this.mode === '0d' && !this.timeCapUsed.d0 && nowS >= this.balance.d0.P0_TIME_CAP_S) {
      this.timeCapUsed.d0 = true;
      this.hud.showNotice('Time is up. On to the next dimension.', nowS, this.audio);
      this.track('time_cap', { dim: '0D', timeMs: Math.round(this.timeMs) });
      this.stage0d.completeByTimeCap();
    } else if (
      this.mode === '1d' && this.stage1d && !this.timeCapUsed.d1 &&
      nowS - (this.time0dEndMs ?? 0) / 1000 >= this.balance.d1.P1_TIME_CAP_S
    ) {
      this.timeCapUsed.d1 = true;
      this.hud.showNotice('Time is up. On to the next dimension.', nowS, this.audio);
      this.track('time_cap', { dim: '1D', timeMs: Math.round(this.timeMs) });
      this.stage1d.completeByTimeCap();
    }
  }

  recordLegacyFace(face) {
    // The first accepted contour belongs to the artwork even if twelve larger faces displace its part.
    if (!this.firstArtworkFace) {
      this.firstArtworkFace = {
        id: face.id, elementColor: face.elementColor,
        ...(face.purified && { purified: true, pos: { ...face.pos } }),
        outline: face.points.map(({ x, y }) => [x, y]),
      };
    }
    recordFace(this.faceHistory, face);
  }

  _offerEvolution(stage, advance) {
    const from = ['0d', '1d', '2d'][stage - 1];
    if (this.mode !== from || this.choice.active || this.ink <= 0) return;
    const offer = this.augmentsEnabled ? offerAugments(this.augmentState, this.seed, stage) : null;
    if (!offer) { advance(); return; }
    if (this.augmentState.picks.some(p => p.stage === stage)) return;
    const reason = (stage === 1 && this.timeCapUsed.d0) || (stage === 2 && this.timeCapUsed.d1) ? 'cap' : 'natural';
    const context = { seed: this.seed, mode: 'free', stage, poolVersion: this.augmentState.poolVersion, ids: offer.ids, reason };
    this.track('augment_offer', { ...context, playMs: Math.round(this.timeMs), wallMs: this.wallMs });
    this.captureChoiceInputs();
    const runId = this.runId;
    this.choice.open(offer, (id, method, ms) => {
      if (this.runId !== runId || this.mode !== from) return;
      if (!pickAugment(this.augmentState, stage, id, method, this.timeMs, ms)) return;
      this.captureChoiceInputs();
      this.track('augment_pick', {
        ...context, id, method, playMs: Math.round(this.timeMs), choiceMs: ms,
        wallMs: this.wallMs, charges: { ...this.augmentState.charges },
      });
      advance();
      this.updateAugmentStamps();
    });
    this.choice.suspend(this.paused || document.hidden || !document.hasFocus());
  }

  captureChoiceInputs() {
    for (const code of this.heldKeys) this.blockedKeys.add(code);
    const i = this.input;
    i.up = i.down = i.left = i.right = false;
    if (i.spaceDown) this.heldLatch.space = true;
    if (i.fDown) this.heldLatch.f = true;
    if (i.mouseDown) this.heldLatch.mouse = true;
    this._clearOneShotInputs();
  }

  on0DComplete() {
    this._offerEvolution(1, () => this._enter1D());
  }

  _enter1D() {
    this.style0D = this.balance.legacy?.LEGACY_ENABLED !== false &&
      this.stage0d.dashUses >= (this.balance.legacy?.L0_STYLE_DASH_MIN ?? 5) && this.stage0d.dashUses > this.stage0d.pullUses ? 'blade' : 'whip';
    this._lockActions();
    this.time0dEndMs = this.timeMs;
    this.triggerEvolution('G4', 'PAINT_1D.BMP', this.eyeX, this.eyeY);
    this.paperEffects?.add('dotToLine', this.eyeX, this.eyeY, 136);
    this.audio.playPaperCue?.('dotToLine');
    this.audio.playNarration('n1'); // "A dot learns to draw a line." (Option A: plays over the 1.5 s stun)
    this.audio.setMusicLayer(2);
    if (this.stageFactories.create1D) {
      this.mode = '1d';
      this.reachedDimension = '1D';
      this.stage1d = this.stageFactories.create1D(this);
      this.stage1d.enter(this.eyeX, this.eyeY);
    } else {
      // Stage 1 prototype checkpoint before Stage 2 (1D) is implemented
      this.finishRun(true);
    }
  }

  on1DComplete() {
    this._offerEvolution(2, () => this._enter2D());
  }

  _enter2D() {
    this.style1D = this.balance.legacy?.LEGACY_ENABLED !== false && this.stage1d.cutsCount >= (this.balance.legacy?.L1_STYLE_CUTS_MIN ?? 5) ? 'spike' : 'ward';
    this._lockActions();
    this.time1dEndMs = this.timeMs;
    this.triggerEvolution('D5', 'CANVAS_2D.PSD', this.eyeX, this.eyeY);
    this.audio.playNarration('n2'); // "A line learns to close a face."
    this.audio.setMusicLayer(3);
    if (this.stageFactories.create2D) {
      this.mode = '2d';
      this.reachedDimension = '2D';
      this.stage2d = this.stageFactories.create2D(this);
      this.stage2d.enter(this.eyeX, this.eyeY);
    } else {
      this.finishRun(true);
    }
  }

  on2DComplete() {
    if (this.mode === 'result') return;
    this._offerEvolution(3, () => this._beginFold());
  }

  _beginFold() {
    this._lockActions();
    this.audio.playNarration('n3'); // "A flat face learns to fold."
    this._render();
    this.paperEffects?.add('crane', this.W / 2, this.H * 0.34, 170);
    this.audio.playPaperCue?.('fold');
    this.time2dEndMs = this.timeMs;
    this.completeness = Math.max(90, this.completeness);
    this.generation = 5;
    this.handoffPayload = this.buildHandoffSnapshot();
    if (this._glReady) {
      // Real 3D: the handoff happens the moment the fold starts (§7.1) and the 3D scene owns the 2.6s fold.
      // The last 2D frame becomes the paper texture, so nothing is cut.
      const sctx = this.foldSnapshot.getContext('2d');
      sctx.clearRect(0, 0, this.W, this.H);
      sctx.drawImage(this.canvas, 0, 0);
      this.executeHandoff();
    } else if (this.stageFactories.createFold3D) {
      this.mode = 'fold';
      this.fold3d = this.stageFactories.createFold3D(this);
      this.fold3d.enter(this.canvas);
    } else {
      this.finishRun(true);
    }
  }

  buildHandoffSnapshot() {
    const legacy = readLegacy(this);
    const frameMap = { terminal: 'terminal', paint: 'paint', photoshop: 'photoshop', blender: 'blender' };
    return {
      schema: 'jeomjeom.handoff/v2',
      ...(legacy && { legacy }),
      ...(this.augmentsEnabled ? { augments: handoffAugments(this.augmentState) } : {}),
      run: {
        runId: this.runId,
        seed: this.seed,
        startedAt: this.startedAt,
        timeMs: Math.round(this.timeMs),
        mode: 'free',
      },
      score: {
        total: Math.round(this.score),
        comboMax: Number(this.comboMax.toFixed(2)),
        breakdown: {
          drops: this.scoreBreakdown.drops,
          faces: this.scoreBreakdown.faces,
          boss: this.scoreBreakdown.boss,
        },
      },
      eye: {
        x: Number(this.eyeX.toFixed(1)),
        y: Number(this.eyeY.toFixed(1)),
        radius: this.balance.d2.P2_EYE_R,
        blinkPhase: Number((this.blinkPhase % 1).toFixed(2)),
        expression: this.eyeExpression,
      },
      body: {
        shape: this.stage2d && this.stage2d.shape === 'square' ? 'square' : 'triangle',
        vertices: this.stage2d && this.stage2d.shape === 'square' ? 4 : 3,
        radius: this.stage2d && this.stage2d.shape === 'square' ? this.balance.d2.P2_SQUARE_R : this.balance.d2.P2_TRI_R,
        rotation: this.stage2d ? Number(this.stage2d.angle.toFixed(3)) : 0,
        fill: `gen${this.generation}`,
        elementColor: this.selectedColor,
      },
      traits: Array.from(this.traits),
      graphics: {
        generation: this.generation,
        completeness: Math.round(this.completeness),
        palette: 'paper_ink',
        ...(this.firstArtworkFace && { firstFace: {
          id: this.firstArtworkFace.id,
          elementColor: this.firstArtworkFace.elementColor,
          ...(this.firstArtworkFace.purified && { purified: true, pos: { ...this.firstArtworkFace.pos } }),
          outline: this.firstArtworkFace.outline.map(([x, y]) => [x, y]),
        } }),
        ...(this.purifiedArtworkFaces.length && {
          purifiedFaces: this.purifiedArtworkFaces.map(({ id, pos, outline, elementColor }) => ({
            id, pos: { ...pos }, outline: outline.map(point => [...point]), elementColor, purified: true,
          })),
        }),
        frame: frameMap[this.hud._cache.frame] || 'photoshop',
      },
      resources: {
        ink: this.ink,
        inkMax: this.balance.common.INK_MAX,
        dotsCollected: this.dotsCollectedTotal,
      },
      inheritedResources: {
        points: {
          total: this.dotsCollectedTotal,
          byColor: { ...this.dropsCollectedByColor },
          remaining: this.totalDropsRemaining,
        },
        lines: {
          total: this.quillsTotal,
          spent: this.quillsSpent,
          remaining: this.quills,
        },
        coloredFaces: {
          total: this.facesTotal,
          byColor: { ...this.facesByColor },
        },
      },
      // Top 12 by area (ties: most recent first). `outline` is ending-only; 3D balance uses tier + elementColor.
      collectedFaces: this.collectedFaces
        .slice()
        .sort((a, b) => b.areaPx2 - a.areaPx2 || b.closedAtMs - a.closedAtMs)
        .slice(0, this.balance.d2.P2_FACE_CAP)
        .map((f) => ({
          id: f.id,
          areaPx2: f.areaPx2,
          elementColor: f.elementColor,
          tier: f.tier,
          vertices: f.vertices,
          closedAtMs: f.closedAtMs,
          pos: f.pos,
          outline: f.outline,
          ...(f.purified === true && { purified: true }),
        })),
      world: {
        width: this.W,
        height: this.H,
        view: 'topdown',
        paperFold: { angleDeg: 15, axis: 'x' },
      },
      accent: {
        x: this.balance.d2.P2_RED_DOT_POS.x,
        y: this.balance.d2.P2_RED_DOT_POS.y,
        anchor: 'tail_tip',
        visible: true,
      },
      audio: {
        musicLayer: this.audio.musicLayer,
        lastNote: this.audio.lastNote,
        muted: this.audio.muted,
      },
      platform: {
        playerId: null,
        handle: 'guest',
        signedIn: false,
      },
    };
  }

  executeHandoff() {
    const snapshot = this.handoffPayload ?? this.buildHandoffSnapshot();
    this.handoffPayload = snapshot;
    window.dispatchEvent(new CustomEvent('jeomjeom:dimension-complete', { detail: snapshot }));
    const res = window.JeomJeom.handoff(snapshot);
    if (!res || !res.ok) {
      // Retry once per §7.1
      window.JeomJeom.handoff(snapshot);
    }
  }

  /** `JeomJeom.complete3D` — { ok, clearanceMs, scoreBonus, origamiSilhouette } or { ok:false, reason }. */
  complete3D(resultInfo = {}) {
    if (this.mode !== '3d') return { ok: false, reason: 'not_in_3d' };
    if (resultInfo.ok === false) {
      this.reachedDimension = '3D';
      this.fail3DReason = resultInfo.reason || 'unknown';
      this.finishRun(false);
      return { ok: true };
    }
    this.on3DComplete(resultInfo);
    return { ok: true };
  }

  on3DComplete(resultInfo = {}) {
    if (resultInfo.scoreBonus) {
      this.score += resultInfo.scoreBonus;
      this.scoreBreakdown.bonuses += resultInfo.scoreBonus;
    }
    if (resultInfo.origamiSilhouette) {
      this.origamiSilhouette = resultInfo.origamiSilhouette;
    }
    this.reachedDimension = '3D';
    this.finishRun(true);
  }

  finishRun(won) {
    if (this.resultCommitted || this.mode === 'result') return;
    this.resultCommitted = true;
    this.finishedWallMs = this.wallMs;
    this.choice.reset();
    this.won = won;
    this.previousImprint = this.firstImprint;
    this.mode = 'result';
    this.audio.setMusicLayer(0);
    if (won) this.audio.playNarration('n4'); // "The dot becomes a world." (ending only)

    // Apply end-of-run bonuses (§6.1)
    const time2dSec = (this.time2dEndMs ?? this.timeMs) / 1000;
    const clearBonus = won ? Math.max(0, Math.round((this.balance.common.RUN_PAR_S - time2dSec) * 40)) : 0;
    const inkBonus = 400 * this.ink;
    const compBonus = Math.round(20 * this.completeness);
    const handoffBonus = 300 * Math.min(this.collectedFaces.length, this.balance.d2.P2_FACE_CAP);
    const bonusSum = clearBonus + inkBonus + compBonus + handoffBonus;
    this.score += bonusSum;
    this.scoreBreakdown.bonuses += bonusSum;

    this.stamps = earnedStamps(this, { cleared: won && this.reachedDimension === '3D' });
    if (this.stamps.length) this.track('stamps', { stamps: [...this.stamps] });

    // A lost run can be retried almost at once; a cleared one keeps its lock so the honours are not skipped by accident.
    const common = this.balance.common;
    const lockS = won ? common.RESTART_DELAY_S : (common.RESTART_DELAY_FAIL_S ?? common.RESTART_DELAY_S);
    this.restartReadyAt = performance.now() + lockS * 1000;
    this.restartButtonTimeout = setTimeout(() => this.updateRestartButton(), lockS * 1000);
    if (this.stageFactories.showResult) {
      this.stageFactories.showResult(this, won);
    } else {
      // Lightweight fallback for earlier stages before Stage 4 result archive is wired
      this._showBasicResult(won);
    }
    const lineageKey = won ? this.handoffPayload?.legacy?.lineageTitle ?? null : null;
    const fresh = this.augmentsEnabled ? this.augmentArchive.record({
      runId: this.runId, seed: this.seed, poolVersion: this.augmentState.poolVersion,
      picks: this.selectedAugments, lineageKey, success: won,
      reached: this.reachedDimension, score: Math.round(this.score), timeMs: Math.round(this.timeMs),
    }) : [];
    showAugmentResult(this, fresh);
  }

  get resultReadyTimer() {
    return Math.max(0, (this.restartReadyAt - performance.now()) / 1000);
  }

  updateRestartButton() {
    if (this.mode !== 'result') return;
    const button = document.getElementById('btn-restart');
    if (!button) return;
    const seconds = Math.ceil(this.resultReadyTimer);
    button.disabled = seconds > 0;
    const label = restartLabel(seconds);
    if (button.textContent !== label) button.textContent = label;
  }

  _showBasicResult(won) {
    document.getElementById('result-heading').textContent = resultHeading(this.reachedDimension, won);
    document.getElementById('res-score').textContent = Math.floor(this.score).toLocaleString('en-US');
    document.getElementById('res-time').textContent = `${(this.timeMs / 1000).toFixed(2)}s`;
    document.getElementById('res-combo').textContent = `×${this.comboMax.toFixed(1)}`;
    document.getElementById('res-best').textContent = Math.floor(this.score).toLocaleString('en-US');
    document.getElementById('result-breakdown').textContent =
      `Drops ${this.dotsCollectedTotal} · Line fragments ${this.quillsTotal} · Faces closed ${this.facesTotal}`;
    const btnRestart = document.getElementById('btn-restart');
    btnRestart.disabled = this.resultReadyTimer > 0;
    btnRestart.textContent = restartLabel(this.resultReadyTimer);
    this.resultOverlay.classList.remove('hidden');
  }

  _bindInputs() {
    const setKey = (code, down) => {
      if (code === 'KeyW' || code === 'ArrowUp') this.input.up = down;
      if (code === 'KeyS' || code === 'ArrowDown') this.input.down = down;
      if (code === 'KeyA' || code === 'ArrowLeft') this.input.left = down;
      if (code === 'KeyD' || code === 'ArrowRight') this.input.right = down;
      if (code === 'Space') {
        if (down && !this.input.spaceDown) this.input.spacePressed = true;
        this.input.spaceDown = down;
        if (!down) this.heldLatch.space = false;
      }
      if (code === 'KeyF') {
        if (down && !this.input.fDown) this.input.fPressed = true;
        this.input.fDown = down;
        if (!down) this.heldLatch.f = false;
      }
    };

    document.getElementById('title-start').addEventListener('click', () => {
      if (this.mode !== 'ready') return;
      this._beginPlay();
      this.canvas.focus({ preventScroll: true });
    });
    const pauseBtn = document.getElementById('pause-btn');
    const resumeBtn = document.getElementById('btn-resume');
    const setPaused = (paused) => {
      if (this.mode === 'ready' || this.mode === 'result' || this.glLost) return;
      this.paused = paused;
      this.audio.setPaused(paused);
      this.pauseOverlay.classList.toggle('hidden', !paused);
      if (this.choice.active) {
        this.choice.suspend(paused || document.hidden || !document.hasFocus());
        this.choice.dialog.classList.toggle('hidden', paused);
      }
      if (paused) this.hud.setPauseKeys(this._stageHud().keys);
      if (paused) resumeBtn?.focus({ preventScroll: true });
      else if (this.choice.active) this.choice.highlight();
      else this.canvas.focus({ preventScroll: true });
    };
    pauseBtn?.addEventListener('click', () => setPaused(true));
    resumeBtn?.addEventListener('click', () => setPaused(false));
    document.getElementById('btn-pause-restart')?.addEventListener('click', () => this.restart(true));
    window.addEventListener('keydown', (e) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.isComposing) return;
      const held = this.heldKeys.has(e.code);
      this.heldKeys.add(e.code);
      if (this.blockedKeys.has(e.code)) { e.preventDefault(); return; }
      const fresh = !held && !e.repeat;
      if (this.paused && !held && e.code !== 'Tab') {
        // A key first pressed in the menu belongs to it until keyup, even after Resume.
        this.blockedKeys.add(e.code);
      }
      if (this.mode !== 'ready' && this.mode !== 'result' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        if (fresh) setPaused(!this.paused);
        return;
      }
      if (this.choice.active) {
        if (this.paused) return; // Allow the native pause-menu buttons and Tab navigation.
        e.preventDefault();
        if (fresh) this.choice.handleKey(e.code, e.shiftKey);
        return;
      }
      if (e.code === 'Tab') return;
      if ((e.code === 'Enter' || e.code === 'Space') && e.target?.closest?.('button, summary')) return;
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (this.mode === 'ready') {
        setKey(e.code, true);
        this._beginPlay({
          x: Number(this.input.right) - Number(this.input.left),
          y: Number(this.input.down) - Number(this.input.up),
        });
        return;
      }
      if (this.mode === 'result') {
        if (e.code === 'KeyR' && fresh && this.resultReadyTimer <= 0) {
          this.restart(true);
        } else if (e.code === 'Enter' && this.stageFactories.downloadArchivePng) {
          this.stageFactories.downloadArchivePng(this);
        }
        return;
      }
      if (e.code === 'KeyR') {
        if (fresh) this.restart(true);
        return;
      }
      if (e.code === 'KeyM') {
        if (fresh) this.toggleMute();
        return;
      }
      if (this.paused) return;
      const digit = Number(/^Digit([1-7])$/.exec(e.code)?.[1] || 0);
      if (digit && fresh) {
        if (this.mode === '3d') {
          // 1/2/3 are the tool slots. 5/6/7 still answer, untaught, for anyone who learned the old keys.
          const slot = digit <= 3 ? digit : digit >= 5 ? digit - 4 : 0;
          if (slot) this.input.toolPressed = slot;
        } else if (digit <= 4 && this.colorsInPlay) {
          this.pickColor(ELEMENT_LIST[digit - 1]);
        }
      }
      if (e.code === 'KeyE' && fresh) this.cycleColor(1);
      // Shift is the old dash key: it still answers in 0D, untaught.
      if (/^Shift/.test(e.code) && fresh && this.mode === '0d') this.input.spacePressed = true;
      setKey(e.code, true);
    });

    window.addEventListener('keyup', (e) => {
      this.heldKeys.delete(e.code);
      this.blockedKeys.delete(e.code);
      setKey(e.code, false);
    });

    const suspendChoice = () => this.choice.suspend(this.paused || document.hidden || !document.hasFocus());
    window.addEventListener('blur', () => {
      // A keyup can land on the window that stole focus.
      for (const code of this.heldKeys) setKey(code, false);
      this.heldKeys.clear();
      this.blockedKeys.clear();
      this.input.mouseDown = false;
      this.heldLatch.mouse = false;
      this._clearOneShotInputs();
      this.choice.suspend(true);
    });
    window.addEventListener('focus', suspendChoice);

    // Auto-pause on tab blur (§5.1)
    document.addEventListener('visibilitychange', () => {
      if (this.choice.active) {
        suspendChoice();
      } else if (document.hidden && this.mode !== 'ready' && this.mode !== 'result') {
        this.paused = true;
        this.pauseOverlay.classList.remove('hidden');
      }
      // Nothing keeps sounding behind the pause menu or from a tab nobody is looking at.
      this.audio.setPaused(this.paused || document.hidden);
    });

    // Prevent right-click menu on canvas (§5.1)
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.getElementById('stage-shell').addEventListener('contextmenu', (e) => e.preventDefault());

    const toLogical = (ev) => {
      const rect = this.canvas.getBoundingClientRect();
      return {
        x: ((ev.clientX - rect.left) / rect.width) * this.W,
        y: ((ev.clientY - rect.top) / rect.height) * this.H,
      };
    };

    this.canvas.addEventListener('mousemove', (e) => {
      const p = toLogical(e);
      if (Math.hypot(p.x - this.input.mouseX, p.y - this.input.mouseY) > 2) this.input.mouseMoved = true;
      this.input.mouseX = p.x;
      this.input.mouseY = p.y;
    });

    this.canvas.addEventListener('mousedown', (e) => {
      if (this.paused || this.choice.active) return;
      const p = toLogical(e);
      this.input.mouseX = p.x;
      this.input.mouseY = p.y;
      if (this.mode === 'ready') {
        this._beginPlay({ x: Math.sign(p.x - this.W / 2), y: Math.sign(p.y - this.H / 2) });
        return;
      }
      if (e.button === 0) {
        this.input.mouseDown = true;
        this.input.mousePressed = true;
        this.input.mouseMoved = true;
      }
    });

    // The wheel steps through the loaded colours: one step per notch, however many events a notch sends.
    this.canvas.addEventListener('wheel', (e) => {
      if (this.mode === 'ready' || this.mode === 'result') return;
      e.preventDefault();
      if (this.paused || this.choice.active || !e.deltaY || e.timeStamp - this.wheelAt < 120) return;
      this.wheelAt = e.timeStamp;
      this.cycleColor(Math.sign(e.deltaY));
    }, { passive: false });

    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) {
        this.input.mouseDown = false;
        this.heldLatch.mouse = false;
      }
    });

    const btnRestart = document.getElementById('btn-restart');
    if (btnRestart) {
      btnRestart.addEventListener('click', () => {
        if (this.resultReadyTimer <= 0) this.restart(true);
      });
    }
    const btnSave = document.getElementById('btn-save-png');
    if (btnSave) {
      btnSave.addEventListener('click', () => {
        if (this.stageFactories.downloadArchivePng) {
          this.stageFactories.downloadArchivePng(this);
        }
      });
    }
  }

  _exposeContract() {
    const qa = new URLSearchParams(window.location.search).has('qa');
    window.JeomJeom = {
      // QA only (?qa): direct engine access for automated tests.
      debugEngine: qa ? this : null,
      handoff: (state) => {
        if (!state || state.schema !== 'jeomjeom.handoff/v2') {
          return { ok: false, reason: 'invalid_schema' };
        }
        if (this.resultCommitted) {
          // Acknowledge a late retry of the accepted handoff without reopening the result.
          const accepted = this.lastHandoffState;
          if (state === accepted || (state.run?.runId && state.run.runId === accepted?.run?.runId)) return { ok: true };
          return { ok: false, reason: 'run_finished' };
        }
        if (this.mode === '3d') return { ok: true }; // already accepted (retry safety)
        this.lastHandoffState = state;
        this.choice.reset();
        this.augment3D = readHandoffAugments(this.augmentsEnabled ? state.augments : null);
        if (this._glReady) {
          this.mode = '3d';
          this.reachedDimension = '3D';
          this.stage3d = this.stage3dGL;
          this.stage3d.enter(state, this.foldSnapshot);
          this.restoreInk();
          this.updateAugmentStamps();
          return { ok: true };
        }
        if (this.stageFactories.create3D) {
          this.mode = '3d';
          this.reachedDimension = '3D';
          this.stage3d = this.stageFactories.create3D(this);
          this.stage3d.enter(state);
          this.restoreInk();
          this.updateAugmentStamps();
          return { ok: true };
        }
        this.finishRun(true);
        return { ok: true };
      },
      complete3D: (result) => this.complete3D(result),
      restart2D: () => {
        this.restart(true);
      },
      getDebugState: () => ({
        mode: this.mode,
        // The run's outcome while the result sheet is up; null before it and again after a restart.
        won: this.mode === 'result' ? this.won : null,
        paused: this.paused,
        wallMs: this.wallMs,
        firstDirectFace: this.firstDirectFace,
        augments: {
          enabled: this.augmentsEnabled, offered: this.augmentState.offered, picks: this.augmentState.picks,
          charges: { ...this.augmentCharges }, choiceMs: this.augmentState.choiceMs,
          pending: this.choice.active ? this.choice.offer.stage : null,
        },
        glLost: this.glLost,
        eraserExe: this.eraserExe.state(),
        honours: {
          faceChainMax: this.faceChainMax, linesErased: this.linesErased,
          residuesRestored: this.residuesRestored, bossEnteredBy: this.bossEnteredBy, stamps: [...this.stamps],
        },
        crumple: this.crumple ? { x: Math.round(this.crumple.x), y: Math.round(this.crumple.y) } : null,
        timeMs: Math.round(this.timeMs),
        time0dEndMs: this.time0dEndMs ? Math.round(this.time0dEndMs) : null,
        time1dEndMs: this.time1dEndMs ? Math.round(this.time1dEndMs) : null,
        time2dEndMs: this.time2dEndMs ? Math.round(this.time2dEndMs) : null,
        firstFaceCloseMs: this.firstFaceCloseMs === null ? null : Math.round(this.firstFaceCloseMs),
        firstFaceCloseMethod: this.firstFaceCloseMethod,
        score: Math.round(this.score),
        ink: this.ink,
        combo: this.combo,
        multiplier: Number(this.multiplier.toFixed(2)),
        fps: Math.round(this.fps),
        fpsSamples: this.fpsSamples.slice(-10),
        firstFrameMs: this.firstFrameRenderedAt !== null ? Math.round(this.firstFrameRenderedAt - this.bootTime) : null,
        actionLock: Number(this.actionLockTimer.toFixed(2)),
        dropsByColor: { ...this.dropsByColor },
        totalDrops: this.totalDropsRemaining,
        quills: this.quills,
        facesTotal: this.facesTotal,
        completeness: Math.round(this.completeness),
        generation: this.generation,
        stage0d: this.mode === '0d' ? {
          stage: this.stage0d.stage,
          gauge: Number(this.stage0d.gauge.toFixed(2)),
          x: Math.round(this.stage0d.x),
          y: Math.round(this.stage0d.y),
          drops: this.stage0d.drops.length,
          enemies: this.stage0d.enemies.length,
        } : null,
        stage1d: this.mode === '1d' && this.stage1d ? this.stage1d.getDebug() : null,
        stage2d: this.mode === '2d' && this.stage2d ? this.stage2d.getDebug() : null,
        stage3d: this.mode === '3d' && this.stage3d ? this.stage3d.getDebug() : null,
        webgl3d: !!this.stage3dGL,
        trackLog: this.trackLog.slice(),
        handoffPayload: this.handoffPayload,
        particleCount: this.particles.activeCount(),
        toastCount: this.hud.toastCount,
        legend: (this.legend || []).map(k => ({ keys: k.keys, label: k.label, fresh: !!k.fresh, off: !!k.off })),
        selectedColor: this.selectedColor,
        tip: this.tip.left > 0 ? this.tip.text : '',
      }),
      // Test helper to validate 0-resource clearability (§9.1 #13 / §9.4 #6)
      zeroResourcesForTest: () => {
        this.dropsByColor = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0 };
        this.quills = 0;
        this.collectedFaces = [];
        if (this.stage3d && this.stage3d.parts) {
          this.stage3d.parts = [];
        }
      },
      // QA only (enabled with ?qa in the URL): jump straight to the 2D→3D fold.
      // opts.loops = [[{x,y},...]] closed loops committed through the normal 2D face path; opts.drops = colour stock.
      // A loop is [{x,y},...] or the handoff outline form [[x,y],...], optionally wrapped as { color, pts }.
      // Anything else is rejected before the run is touched.
      debugSkipTo3D: (opts = {}) => {
        if (!new URLSearchParams(window.location.search).has('qa')) return { ok: false, reason: 'qa_only' };
        if (!this.stageFactories.create2D) return { ok: false, reason: 'no_2d' };
        const loops = [];
        for (const [index, loop] of (opts.loops || []).entries()) {
          const raw = Array.isArray(loop) ? loop : loop && loop.pts;
          const pts = Array.isArray(raw)
            ? raw.map((p) => (Array.isArray(p) ? { x: Number(p[0]), y: Number(p[1]) } : { x: Number(p && p.x), y: Number(p && p.y) }))
            : [];
          if (pts.length < 3 || !pts.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))) {
            return { ok: false, reason: 'invalid_loop', index };
          }
          loops.push({ color: Array.isArray(loop) ? null : loop.color, pts });
        }
        if (this.mode === 'ready' || this.mode === 'result') this.restart(true);
        this.mode = '2d';
        this.reachedDimension = '2D';
        this.stage2d = this.stageFactories.create2D(this);
        this.stage2d.enter(opts.x ?? 1150, opts.y ?? 120);
        this.eyeX = this.stage2d.x;
        this.eyeY = this.stage2d.y;
        if (opts.drops) this.dropsByColor = { ink: 0, vermilion: 0, cobalt: 0, ochre: 0, ...opts.drops };
        this.ensureValidSelectedColor();
        // This QA shortcut models late 2D so supplied paint stock can still produce coloured 3D parts.
        if (loops.length && this.totalDropsRemaining > 0) this.generation = 3;
        for (const loop of loops) {
          if (loop.color) this.selectColor(loop.color);
          this.stage2d._tryCommitFace(loop.pts);
        }
        this._render();
        this.on2DComplete();
        return { ok: true, faces: this.collectedFaces.length };
      },
      // Direct access for automated playtest agents to inspect entity positions
      getWorldEntities: () => {
        if (this.mode === '0d') {
          return {
            player: { x: this.stage0d.x, y: this.stage0d.y },
            drops: this.stage0d.drops.map((d) => ({ x: d.x, y: d.y, color: d.color })),
            enemies: this.stage0d.enemies.map((e) => ({ x: e.x, y: e.y, type: e.type })),
          };
        }
        if (this.mode === '1d' && this.stage1d) return this.stage1d.getEntities();
        if (this.mode === '2d' && this.stage2d) return this.stage2d.getEntities();
        if (this.mode === '3d' && this.stage3d) return this.stage3d.getEntities();
        return {};
      },
    };
  }

  _loop(ts) {
    const rawDt = Math.min(0.1, (ts - this.lastTs) / 1000);
    this.lastTs = ts;

    // FPS tracking
    this.frameCount++;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.5) {
      this.fps = this.frameCount / this.fpsTimer;
      this.fpsSamples.push(Math.round(this.fps));
      if (this.fpsSamples.length > 60) this.fpsSamples.shift();
      this.frameCount = 0;
      this.fpsTimer = 0;
    }

    if (this.glLost && performance.now() - this.glLostAt >= this.balance.common.GL_RESTORE_WAIT_S * 1000) {
      this._fallbackFromLostGL();
    }
    if (this.choice.active) {
      this.accum = 0;
      this.choice.advance(ts);
    } else if (!this.paused && !this.glLost) {
      this.accum += rawDt;
      while (this.accum >= this.FIXED_DT && !this.choice.active) {
        this._fixedUpdate(this.FIXED_DT);
        this.accum -= this.FIXED_DT;
      }
    }

    this._render();
    if (this.firstFrameRenderedAt === null) {
      this.firstFrameRenderedAt = performance.now();
    }

    requestAnimationFrame((nextTs) => this._loop(nextTs));
  }

  _fixedUpdate(dt) {
    if (this.choice.active) return;
    this.blinkPhase += dt * 0.35;
    if (this.eyeExprTimer > 0) {
      this.eyeExprTimer -= dt;
      if (this.eyeExprTimer <= 0) this.eyeExpression = 'idle';
    }
    if (this.flashTimer > 0) this.flashTimer = Math.max(0, this.flashTimer - dt);
    if (this.shakeTimer > 0) this.shakeTimer = Math.max(0, this.shakeTimer - dt);
    if (this.bgHiddenTimer > 0) this.bgHiddenTimer = Math.max(0, this.bgHiddenTimer - dt);

    if (this.mode === 'ready') {
      this.stage0d.updateReady(dt);
      this._clearOneShotInputs();
      return;
    }

    if (this.mode === 'result') {
      this.updateRestartButton();
      this._clearOneShotInputs();
      return;
    }

    // Active run timer
    this.timeMs += dt * 1000;
    this.paperEffects.advance(dt);
    this.audio.update(dt);
    this.hud.updateToasts(dt, this.timeMs / 1000);
    if (this.tip.left > 0) this.tip.left -= dt;
    if (this.crumple && (this.crumple.age += dt) >= CRUMPLE_SECONDS) this.crumple = null;
    this.eraserExe.update(dt);

    // Hitstop pauses simulation briefly for tactile impact
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.particles.update(dt * 0.35);
      // A hit swallows the keys pressed during it. A beat the player earned keeps them for the next step.
      if (!this.hitstopKeepsInput) this._clearOneShotInputs();
      return;
    }
    this.hitstopKeepsInput = false;

    const simDt = this.slowmoTimer > 0 ? dt * 0.35 : dt;
    if (this.slowmoTimer > 0) this.slowmoTimer = Math.max(0, this.slowmoTimer - dt);

    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - simDt);
    if (this.comboTimer > 0) {
      this.comboTimer -= simDt;
      if (this.comboTimer <= 0) this.combo = 0;
    }

    const realHeld = this._maskActions(dt);
    if (this.mode === '0d') {
      this.stage0d.update(simDt, this.input);
    } else if (this.mode === '1d' && this.stage1d) {
      this.stage1d.update(simDt, this.input);
    } else if (this.mode === '2d' && this.stage2d) {
      this.stage2d.update(simDt, this.input);
    } else if (this.mode === 'fold' && this.fold3d) {
      this.fold3d.update(dt);
    } else if (this.mode === '3d' && this.stage3d) {
      this.stage3d.update(simDt, this.input);
    }
    if (realHeld) Object.assign(this.input, realHeld);
    if (!this.choice.active) this._checkTimeCaps();
    if (this.choice.active) return;

    this.particles.update(simDt);
    this._syncHud();
    this._clearOneShotInputs();
  }

  _clearOneShotInputs() {
    this.input.spacePressed = false;
    this.input.fPressed = false;
    this.input.mousePressed = false;
    this.input.mouseMoved = false;
    this.input.toolPressed = 0;
  }

  _stageHud() {
    if (this.mode === '0d') return this.stage0d.getHudInfo();
    if (this.mode === '1d' && this.stage1d) return this.stage1d.getHudInfo();
    if (this.mode === '2d' && this.stage2d) return this.stage2d.getHudInfo();
    if (this.mode === 'fold') return { gaugeText: 'FOLD', dimLabel: '2D→3D', hint: 'The paper folds' };
    if (this.mode === '3d' && this.stage3d) return this.stage3d.getHudInfo();
    return { gaugeText: '0/0', dimLabel: this.reachedDimension, hint: '' };
  }

  /** The legend sits over the lower-left of the paper; it fades while the player is under it. */
  _playerUnderLegend() {
    const stage = this.mode === '0d' ? this.stage0d : this.mode === '1d' ? this.stage1d : this.mode === '2d' ? this.stage2d : null;
    return !!stage && stage.y > this.H - 110 && stage.x < this.W * 0.5;
  }

  _syncHud() {
    const stageInfo = this._stageHud();
    this.legend = stageInfo.keys || [];

    this.hud.sync({
      timeMs: this.timeMs,
      score: this.score,
      multiplier: this.multiplier,
      ink: this.ink,
      gaugeText: stageInfo.gaugeText,
      circuitStep: stageInfo.circuitStep,
      dimLabel: stageInfo.dimLabel,
      dropsByColor: this.dropsByColor,
      selectedColor: this.selectedColor,
      quills: this.quills,
      facesCount: this.collectedFaces.length,
      firstFaceOutline: this.firstFaceOutline,
      generation: this.generation,
      completeness: this.completeness,
      partsRemaining: this.mode === '3d' && this.stage3d ? this.stage3d.parts.length : this.collectedFaces.length,
      hint: this.tip.left > 0 ? this.tip.text : stageInfo.hint,
      keys: this.legend,
      keysLocked: this.actionLockTimer > 0,
      keysDim: this._playerUnderLegend(),
      promptText: stageInfo.promptText,
      promptProgress: stageInfo.promptProgress,
      tools: stageInfo.tools,
      keyCue: stageInfo.keyCue,
    });
  }

  /** Where the paper starts under the frame's top bar and left toolbar, in logical px. */
  _paperCorner() {
    const width = this.canvas.clientWidth;
    if (!width) return { x: 14, y: 14 };
    if (this._cornerFor !== `${width}:${this.mode}`) {
      const scale = this.W / width;
      const top = document.getElementById('frame-top')?.offsetHeight || 0;
      const left = document.getElementById('frame-left-bar')?.offsetWidth || 0;
      this._cornerFor = `${width}:${this.mode}`;
      this._corner = { x: Math.round(left * scale) + 14, y: Math.round(top * scale) + 12 };
    }
    return this._corner;
  }

  /** ERASER.EXE is drawn before the stage, so nothing that plays is ever under it. */
  _renderEraserExe(ctx, alpha = 1) {
    if (!this.eraserExe.visible) return;
    const { x, y } = this._paperCorner();
    this.eraserExe.render(ctx, x, y, { alpha, still: !!this.reducedMotion?.matches });
  }

  _renderCrumple(ctx) {
    if (this.crumple && !this.reducedMotion?.matches) drawCrumple(ctx, this.crumple, this.W, this.H);
  }

  _render() {
    const ctx = this.ctx;
    // WebGL 3D: the 2D canvas is a transparent overlay (particles, flash) above the GL canvas.
    const gl3d = !!this.stage3d && this.stage3d.isWebGL && (this.mode === '3d' || (this.mode === 'result' && this.reachedDimension === '3D'));
    if (gl3d) {
      ctx.clearRect(0, 0, this.W, this.H);
      this.stage3d.render();
      if (this.mode === '3d') {
        this._renderEraserExe(ctx, 0.9);
        if (this.stage3d.renderOverlay) this.stage3d.renderOverlay(ctx);
        this._renderCrumple(ctx);
        this.particles.render(ctx);
        this.paperEffects.draw(ctx);
      }
      if (this.flashTimer > 0) {
        ctx.save();
        ctx.fillStyle = this.flashColor;
        ctx.globalAlpha = Math.min(0.32, this.flashTimer * 1.4);
        ctx.fillRect(0, 0, this.W, this.H);
        ctx.restore();
      }
      return;
    }
    ctx.save();

    if (this.shakeTimer > 0 && !this.reducedMotion?.matches) {
      const s = this.shakeMag * (this.shakeTimer / 0.22);
      ctx.translate((Math.random() - 0.5) * s * 2, (Math.random() - 0.5) * s * 2);
    }

    // Paper canvas base (or temporary black during 2D layer Easter Egg)
    if (this.bgHiddenTimer > 0) {
      ctx.fillStyle = PALETTE.ink;
      ctx.fillRect(0, 0, this.W, this.H);
    } else if (this.mode !== 'fold' && this.mode !== '3d') {
      ctx.drawImage(this.paperBg, 0, 0);
      ctx.save();
      ctx.globalAlpha = 0.32;
      paperBitmap(ctx, 'paper-quiet.webp', 0, 0, this.W, this.H);
      ctx.restore();
    }

    if (this.mode === 'ready') {
      const center = { x: this.W / 2, y: this.H / 2, scale: 1.22 };
      if (this.paperOpening) {
        drawOpening(ctx, center, center, 0, this.openingDirection, this.previousImprint);
      } else {
        this.stage0d.renderReady(ctx);
      }
    } else if (this.mode === '0d') {
      const progress = this.timeMs / (OPENING_SECONDS * 1000);
      const unfolding = this.paperOpening && progress < 1 && !this.reducedMotion?.matches;
      if (unfolding) {
        drawOpening(ctx, { scale: 1.22 }, this.stage0d, progress, this.openingDirection, this.previousImprint);
      }
      if (!unfolding) this._renderEraserExe(ctx);
      this.stage0d.render(ctx, !unfolding);
    } else if (this.mode === '1d' && this.stage1d) {
      this._renderEraserExe(ctx);
      this.stage1d.render(ctx);
      if (!this.reducedMotion?.matches) {
        drawFirstLine(ctx, this.pickupMarks, this.stage1d, (this.timeMs - this.time0dEndMs) / 300);
      }
    } else if (this.mode === '2d' && this.stage2d) {
      this._renderEraserExe(ctx);
      this.stage2d.render(ctx);
      if (!this.reducedMotion?.matches) {
        const color = this.totalDropsRemaining ? this.selectedColor : 'none';
        drawFirstTriangle(ctx, this.stage2d, this.balance.d2.P2_TRI_R, color, (this.timeMs - this.time1dEndMs) / 300);
      }
    } else if (this.mode === 'fold' && this.fold3d) {
      this.fold3d.render(ctx);
    } else if (this.mode === '3d' && this.stage3d) {
      this.stage3d.render(ctx);
    }

    if (this.mode !== 'ready' && this.mode !== 'fold') {
      if (this.mode !== 'result') this._renderCrumple(ctx);
      this.particles.render(ctx);
    }

    if (this.mode !== 'ready' && this.mode !== 'result') this.paperEffects.draw(ctx);

    // Visual flash cue (< 0.4s, single flash for photosensitive safety §5.4)
    if (this.flashTimer > 0) {
      ctx.save();
      ctx.fillStyle = this.flashColor;
      ctx.globalAlpha = Math.min(0.32, this.flashTimer * 1.4);
      ctx.fillRect(0, 0, this.W, this.H);
      ctx.restore();
    }

    ctx.restore();
  }
}
