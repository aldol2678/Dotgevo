import { alliesOn, finishOf, pattern, unfold, tickFold, enemySpeed } from './folds.js';
// v2.0 core: one action from start to finish. Wrap a loop of ink round enemies, bullets or the UI lying on
// the canvas and everything inside is cut out at once (the "Ctrl+X" cut). DOM-free on purpose: the browser
// entry (main.js) feeds it input and draws `events`, and node tests drive whole runs with a bot.

import { offerCards, applyCard } from './augments.js';
import { mulberry32 } from '../rng.js';
import { Trail, captures, grazes, distToSegment, polygonCentroid } from './lasso.js';
import { KINDS, WINDOWS, WINDOW_ORDER, farSpot } from './windows.js';
import { makePaperImprint } from './paper-imprint.js';
import { armStencil, tickStencil } from './stencil.js';
import { levelOf, tuningFor } from './difficulty.js';
import { catchInk, tickInk } from './ink-return.js';
import { RouteRun } from './route.js';

export { WINDOW_ORDER };

export class CoreGame {
  /**
   * @param tuning balance.json `v2`
   * @param opts.seed run seed · opts.god no ink loss · opts.noAugments baseline simulation
   *   opts.difficulty easy | normal | hard · opts.toolCombo true | false: override the PAINT tool combo for QA
   *   opts.route true: route mode (route.js). Off, the run is the default one and `this.route` stays null
   */
  constructor(tuning, opts = {}) {
    this.base = tuning;
    this.opts = opts;
    this.W = 1280;
    this.H = 720;
    this.reset(opts.seed ?? 1);
  }

  reset(seed = this.seed + 1) {
    // Private copies for this run. A card must never modify the next run or another game.
    this.difficulty = levelOf(this.opts.difficulty);
    const T = this.T = tuningFor(this.base, this.difficulty);
    this.toolBoost = 1; // how much longer a PAINT tool lasts while its loop is being resolved
    this.picks = [];
    this.offer = null;
    this.refill = 0;
    this.reverbCd = 0;
    this.reserve = 0;
    // Fold allies (proposal): shapes folded this run, and what the caps have already given out.
    this.allyUse = { shapes: [], dragons: 0, butterflies: 0, foxInk: 0 };
    this.seed = seed >>> 0;
    this.rand = mulberry32(this.seed);
    this.arena = { ...T.ARENA };
    this.mode = 'ready'; // ready | play | rip | augment | clear | result
    this.time = 0; // play time (excludes hitstop)
    this.events = [];
    this.paperImprint = null;
    this.stencil = null;
    this.stencilPrint = null;
    this.imprintShape = null;
    this.inkRoom = null;
    this.inkLessonUsed = false;
    this.entities = [];
    this.hazards = [];
    this.pillars = [];
    this.nextId = 1;
    this.player = {
      x: this.arena.x + this.arena.w / 2, y: this.arena.y + this.arena.h / 2, r: T.PLAYER_R,
      ink: T.INK_MAX, shield: T.VITALS.SHIELD_START, shieldCap: T.VITALS.SHIELD_CAP, invuln: 0, dashT: 0, dashCd: 0, dirX: 1, dirY: 0, moving: false,
    };
    this.trail = new Trail(T.TRAIL);
    this.trail.reset(this.player.x, this.player.y);
    this.hitstop = 0;
    this.shake = 0;
    this.dashBuffered = false;
    this.score = 0;
    this.combo = 0;
    this.comboTimer = 0;
    this.buffs = { eraser: 0, eye: 0, freeze: 0 };
    this.boss = null;
    this.won = false;
    this.endTimer = 0;
    this.stats = {
      folds: 0, foldKills: 0, foldBlocks: 0, allies: 0, allyHealed: 0, captures: 0, loops: 0, emptyLoops: 0, biggest: 0, maxCombo: 0, grazes: 0, hits: 0, absorbed: 0, healed: 0, dashKills: 0,
      trailFades: 0, trailCuts: 0, closeCalls: 0, weapons: 0, windowTimes: [], bossHits: 0, firstCutAt: null,
      toolCombos: 0,
    };
    this.usedUi = new Set(); // UI kinds the player has looped at least once this run (drives the on-canvas hints)
    this.route = this.opts.route ? new RouteRun(this) : null;
    this._enterWindow(this.opts.startWindow ?? 0);
  }

  // ------------------------------------------------------------ helpers used by windows.js
  get WT() { return this.T[this.window.key]; }
  get multiplier() { return Math.min(this.T.COMBO_CAP, 1 + this.combo * this.T.COMBO_STEP); }

  // `type` and `t` are the event's own: a payload field with the same name must not replace them.
  emit(type, data = {}) { this.events.push({ ...data, type, t: this.time }); }

  spawn(kind, x, y, props = {}) {
    const K = KINDS[kind];
    if (!K) throw new Error(`unknown kind ${kind}`);
    if (!K.ui && !K.boss && this.entities.length >= this.T.ENTITY_CAP) return null;
    const e = { id: this.nextId++, kind, x, y, vx: 0, vy: 0, r: K.r, t: 0, dead: false };
    K.init?.(e, this);
    Object.assign(e, props);
    this.entities.push(e);
    return e;
  }

  count(kind) {
    let n = 0;
    for (const e of this.entities) if (!e.dead && e.kind === kind) n++;
    return n;
  }

  addScore(points, x, y) {
    const p = Math.round(points);
    if (p <= 0) return 0;
    this.score += p;
    this.emit('score', { x, y, points: p });
    return p;
  }

  weapon(name, x, y, extra = {}) {
    this.stats.weapons++;
    this.emit('weapon', { name, x, y, ...extra });
  }

  damageBoss(n, by) {
    const b = this.boss;
    if (!b || b.dead || b.hitCd > 0) return false;
    const wasFirst = b.hp > this.WT.PHASE_TWO_HP;
    b.hp -= n;
    b.evade = null;
    b.exposed = false;
    b.recovery = 0;
    if (wasFirst && b.hp > 0 && b.hp <= this.WT.PHASE_TWO_HP) {
      this.emit('bossPhase', { phase: 2 });
    }
    b.hitCd = this.WT.BOSS_HIT_INVULN_S;
    b.stun = Math.max(b.stun, 0.8);
    b.tele = null;
    this.stats.bossHits++;
    this.hitstop = Math.max(this.hitstop, this.T.CUT_HITSTOP_MAX);
    this.shake = Math.max(this.shake, 16);
    this.addScore(1000 * this.multiplier, b.x, b.y);
    this.emit('bossHit', { x: b.x, y: b.y, hp: b.hp, by });
    if (b.hp <= 0) {
      b.dead = true;
      this.emit('bossDown', { x: b.x, y: b.y });
      this._finish(true);
    }
    return true;
  }

  // ------------------------------------------------------------ flow
  /** Choose the level on the title. Once a run has started it keeps the level it started with. */
  setDifficulty(level) {
    if (this.mode !== 'ready') return this.difficulty;
    this.opts.difficulty = levelOf(level);
    this.reset(this.seed);
    return this.difficulty;
  }

  start() {
    if (this.mode !== 'ready') return;
    this.mode = 'play';
    this.emit('start');
  }

  _offerCards() {
    if (this.opts.noAugments || this.mode !== 'play' || this.picks.some(p => p.stage === this.windowIndex)) return;
    this.offer = offerCards(this.seed, this.windowIndex);
    this.mode = 'augment';
    this.dashBuffered = false;
    this.emit('offer', { stage: this.windowIndex });
  }

  pick(index) {
    if (this.mode !== 'augment' || !Number.isInteger(index) || !this.offer?.[index]) return false;
    const id = this.offer[index];
    this.picks.push({ stage: this.windowIndex, id });
    this.offer = null;
    this.mode = 'play';
    applyCard(this, id);
    this.player.invuln = Math.max(this.player.invuln, this.T.RIP_INVULN_S);
    this.emit('picked', { id });
    return true;
  }

  has(id) { return this.picks.some(p => p.id === id); }

  // Route mode only (route.js). Each returns false, and changes nothing, outside its own screen.
  chooseNode(index) { return !!this.route?.choose(this, index); }
  pickReward(index) { return !!this.route?.pick(this, index); }
  useItem(slot) { return !!this.route?.useItem(this, slot); }

  /** Returns the ink actually restored. `by` names a fold source (hanji, fox, butterfly) for sound and art. */
  _recover(health, guard = 0, by) {
    const p = this.player;
    if (p.ink <= 0 || this.mode !== 'play') return 0;
    const heal = Math.min(health, this.T.INK_MAX - p.ink);
    const shield = Math.min(guard, p.shieldCap - p.shield);
    p.ink += heal;
    p.shield += shield;
    this.stats.healed += heal;
    if (heal || shield) this.emit('recover', { x: p.x, y: p.y, heal, shield, by });
    return heal;
  }

  _rewardCut() {
    if (this.mode !== 'play') return;
    const { VITALS: v, AUGMENT: a } = this.T;
    if (++this.refill >= v.HEAL_EVERY) {
      this.refill = 0;
      this._recover(v.HEAL + (this.has('purification') ? a.HEAL_BONUS : 0));
    }
    if (this.has('reverberation') && !this.reverbCd) {
      this.buffs.freeze = Math.max(this.buffs.freeze, a.FREEZE);
      this.reverbCd = a.FREEZE_CD;
    }
  }

  _enterWindow(index) {
    this.offer = null;
    this.dashBuffered = false;
    this.player.dashT = 0;
    this.player.dashCd = 0;
    this.fold = null;
    this.foldTimer = 0;
    this.carryFold = index === 2 ? this.imprintShape : null;
    this.stencil = null;
    this.allyUse.butterflies = 0;
    this.allyUse.foxInk = 0;
    this.windowIndex = index;
    this.windowName = WINDOW_ORDER[index];
    this.inkRoom = null;
    this.window = WINDOWS[this.windowName];
    this.windowTime = 0;
    // Result advice is based on this window, even after a difficult TXT run.
    const { hits, trailCuts, trailFades, emptyLoops } = this.stats;
    this.windowStart = { hits, trailCuts, trailFades, emptyLoops };
    this.enemyLoops = 0;
    this.blasts = 0;
    this.rip = 0;
    this.floorCredit = 0;
    this.tearSources = { loop: 0, bonus: 0, dash: 0, blast: 0, fold: 0, eraser: 0, assist: 0, tool: 0 };
    this.dashTear = 0;
    this.exitSpawned = false;
    this.entities = [];
    this.hazards = [];
    this.pillars = [];
    this.boss = null;
    this.buffs = { eraser: 0, eye: 0, freeze: 0 };
    this.timers = {};
    this.route?.arriveWindow(this); // route mode: the program's first node may lay a preset over its tuning
    this.window.enter(this);
    this.emit('window', { name: this.windowName, index });
    this.route?.enterWindow(this);
  }

  _beginRip(exit) {
    this.mode = 'rip';
    this.ripTimer = this.T.RIP_S;
    this.stats.windowTimes.push(+this.windowTime.toFixed(2));
    this.emit('ripStart', { from: this.windowName, to: WINDOW_ORDER[this.windowIndex + 1], x: exit.x, y: exit.y });
  }

  _finish(won) {
    if (this.mode === 'clear' || this.mode === 'result') return;
    this.won = won;
    if (won) this.stats.windowTimes.push(+(this.windowTime + (this.route?.banked ?? 0)).toFixed(2)); // rooms of this window included
    this.mode = won ? 'clear' : 'result';
    this.endTimer = won ? this.T.RESULT_DELAY_WIN_S : this.T.RESULT_DELAY_FAIL_S;
    this.emit(won ? 'clear' : 'fail', { score: this.score, time: this.time });
  }

  /** Seconds until R restarts, once the result is up. */
  get restartLock() { return this.mode === 'result' ? Math.max(0, this.endTimer) : Infinity; }

  // ------------------------------------------------------------ tick
  /** input: { x, y } in -1..1 (move), dash: true on the frame Space went down */
  step(dt, input = {}) {
    if (this.mode === 'augment') {
      if (input.pick !== undefined) this.pick(input.pick);
      return;
    }
    // Route mode: the map and the reward stop the clock like a tool card does.
    if (this.mode === 'map' || this.mode === 'reward') {
      if (input.item !== undefined) this.useItem(input.item);
      if (this.mode === 'map' && input.node !== undefined) this.chooseNode(input.node);
      else if (this.mode === 'reward' && input.pick !== undefined) this.pickReward(input.pick);
      return;
    }
    if (input.dash && this.mode === 'play') this.dashBuffered = true;
    if (this.shake > 0) this.shake = Math.max(0, this.shake - dt * 40);
    if (this.mode === 'ready') return;
    if (this.mode === 'result') { this.endTimer -= dt; return; }
    if (this.hitstop > 0) { this.hitstop = Math.max(0, this.hitstop - dt); return; }
    if (this.mode === 'rip') {
      this.ripTimer -= dt;
      if (this.ripTimer <= 0) {
        this.ripTimer = 0;
        this._enterWindow(this.windowIndex + 1);
        this.mode = 'play';
        this.player.invuln = Math.max(this.player.invuln, this.T.RIP_INVULN_S);
        this.trail.reset(this.player.x, this.player.y);
        this._recover(this.T.VITALS.WINDOW_HEAL, this.T.VITALS.WINDOW_SHIELD);
        this._offerCards();
      }
      return;
    }

    // A soft-cap exit can appear even when nothing has been cut. In that
    // case show the first offer before the player can take the exit.
    const learned = this.stats.firstCutAt !== null && this.time - this.stats.firstCutAt >= this.T.AUGMENT.FIRST_DELAY;
    if (this.mode === 'play' && this.windowIndex === 0 && !this.picks.length &&
        !this.opts.noAugments && (learned || this.exitSpawned)) {
      this._offerCards();
      return;
    }
    this.reverbCd = Math.max(0, this.reverbCd - dt);
    this.time += dt;
    this.windowTime += dt;
    for (const k in this.buffs) this.buffs[k] = Math.max(0, this.buffs[k] - dt);
    if (this.comboTimer > 0) { this.comboTimer -= dt; if (this.comboTimer <= 0) this.combo = 0; }

    if (this.mode === 'clear') {
      this.endTimer -= dt;
      this._updateEntities(dt);
      if (this.endTimer <= 0) { this.mode = 'result'; this.endTimer = this.T.RESULT_DELAY_FAIL_S; this.emit('result', { won: true }); }
      return;
    }

    if (this.carryFold) {
      unfold(this, this.carryFold, this.player, { enemies: this.paperImprint?.enemies ?? 1, carried: true });
      this.carryFold = null;
    }
    this._movePlayer(dt, input);
    const tail = this.trail.points[0], faded = this.trail.faded;
    const closed = this.trail.update(dt, this.player.x, this.player.y);
    if (!faded && this.trail.faded) {
      this.stats.trailFades++;
      this.emit('trailFade', { x: tail.x, y: tail.y });
    }
    this.window.update(this, dt);
    this._updateEntities(dt);
    this._updateHazards(dt);
    this._updatePillars(dt);
    if (this.mode === 'play') tickInk(this, dt);
    if (closed) this._resolveLoop(closed);
    tickStencil(this);
    if (this.mode === 'play') tickFold(this, dt);
    if (this.mode === 'play') this.route?.tick(this);
    if (this.windowName === 'paint' && this.rip >= this.WT.RIP_GOAL) this._ripGauge();
    this._contacts();
    if (this.dashTear && this.player.dashT <= 0) {
      this.emit('dashTear', { amount: this.dashTear });
      this.dashTear = 0;
    }
    this._ripGauge();
    this.entities = this.entities.filter(e => !e.dead);
    if (this.boss?.dead) this.boss = null;
  }

  _movePlayer(dt, input) {
    const T = this.T, p = this.player;
    let mx = input.x || 0, my = input.y || 0;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    p.moving = len > 0.01;
    if (p.moving) { const l = Math.hypot(mx, my); p.dirX = mx / l; p.dirY = my / l; }
    p.invuln = Math.max(0, p.invuln - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    if (this.dashBuffered && p.dashCd <= 0 && p.dashT <= 0) {
      p.dashT = T.DASH_S;
      p.dashCd = T.DASH_CD;
      this.emit('dash', { x: p.x, y: p.y, dx: p.dirX, dy: p.dirY });
    }
    this.dashBuffered = false;
    let vx, vy;
    if (p.dashT > 0) {
      p.dashT -= dt;
      vx = p.dirX * T.DASH_SPEED; vy = p.dirY * T.DASH_SPEED;
    } else {
      vx = mx * T.PLAYER_SPEED; vy = my * T.PLAYER_SPEED;
    }
    const a = this.arena;
    p.x = Math.max(a.x + p.r, Math.min(a.x + a.w - p.r, p.x + vx * dt));
    p.y = Math.max(a.y + p.r, Math.min(a.y + a.h - p.r, p.y + vy * dt));
  }

  _updateEntities(dt) {
    const frozen = this.buffs.freeze > 0;
    for (const e of this.entities) {
      if (e.dead) continue;
      const speed = enemySpeed(this, e);
      e.t += dt * speed;
      const K = KINDS[e.kind];
      if (frozen && (K.harm && !K.boss)) continue;
      if (speed) K.update?.(e, this, dt * speed);
    }
  }

  _updateHazards(dt) {
    const p = this.player;
    for (const h of this.hazards) {
      h.t += dt;
      if (h.type !== 'band') continue;
      const inBand = (x, y) => distToSegment(x, y, h.x1, h.y1, h.x2, h.y2) <= h.w / 2;
      if (inBand(p.x, p.y)) this._hurt(p.x, p.y, 'rub');
      const cut = this.trail.cutWhere(pt => inBand(pt.x, pt.y));
      if (cut) { this.stats.trailCuts++; this.emit('trailCut', { x: cut.x, y: cut.y, by: 'rub' }); }
    }
    this.hazards = this.hazards.filter(h => h.t < h.life);
  }

  _updatePillars(dt) {
    for (const pl of this.pillars) {
      pl.t += dt;
      const b = this.boss;
      if (!pl.struck && b?.evade) {
        const t = Math.min(1, Math.max(0, (pl.t - this.WT.EVADE_WARN_S) / this.WT.EVADE_MOVE_S));
        const u = t * t * (3 - 2 * t);
        b.x = pl.x + (b.evade.x - pl.x) * u;
        b.y = pl.y + (b.evade.y - pl.y) * u;
      }
      if (pl.track && this.boss && pl.t < pl.delay) { pl.x = this.boss.x; pl.y = this.boss.y; }
      if (!pl.struck && pl.t >= pl.delay) {
        pl.struck = true;
        this.emit('pillar', { x: pl.x, y: pl.y, r: pl.r });
        this.shake = Math.max(this.shake, 14);
        if (b && Math.hypot(b.x - pl.x, b.y - pl.y) <= pl.r + b.r) this.damageBoss(1, 'extrude');
        else if (b?.evade) {
          b.evade = null;
          b.exposed = true; // cannot evade twice between hits
          this.timers.extrudeAt = Math.min(this.timers.extrudeAt, this.windowTime + this.WT.EVADE_RETRY_S);
          this.emit('evade', { x: b.x, y: b.y });
        }
        for (const e of this.entities) {
          if (e.dead || KINDS[e.kind].ui || KINDS[e.kind].boss) continue;
          if (Math.hypot(e.x - pl.x, e.y - pl.y) <= pl.r * 1.6) this._kill(e, 'pillar');
        }
      }
    }
    this.pillars = this.pillars.filter(pl => pl.t < pl.delay + 1.2);
  }

  _creditTear(by, amount) {
    if (!amount || !this.window.exitKind || (this.windowName === 'paint' && this.exitSpawned)) return;
    this.tearSources[by] = (this.tearSources[by] || 0) + amount;
    // New earnings replace the temporary 80% floor first.
    const replaced = Math.min(amount, this.floorCredit);
    this.floorCredit -= replaced;
    this.tearSources.assist -= replaced;
    this.rip += amount - replaced;
  }

  get loopBoost() {
    if (this.windowName !== 'paint' || this.exitSpawned) return 1;
    if (this.windowTime >= this.WT.STRONG_ASSIST_S) return 2;
    return this.windowTime >= this.WT.ASSIST_S ? 1.5 : 1;
  }

  _kill(e, by) {
    e.dead = true;
    const K = KINDS[e.kind];
    this._creditTear(by, K.rip || 0);
    this.addScore((K.value || 0) * 100 * this.multiplier, e.x, e.y);
    this._scrap(e, by);
  }

  // Snapshot just the visual data needed after the entity has left the board.
  _scrap(e, by) {
    const { id, kind, x, y, z, r, color, text, ch } = e;
    this.emit('scrap', { id, kind, x, y, z, r, color, text: text ?? ch, by });
    this.route?.onScrap(this, e, by);
  }

  /** The heart of the game: a loop closed. */
  _resolveLoop({ loop, area, centroid, closedBy }) {
    const T = this.T, p = this.player;
    this.stats.loops++;
    const caught = [];
    for (const e of this.entities) {
      if (e.dead) continue;
      const K = KINDS[e.kind];
      if (!K.capture) continue;
      if (captures(loop, e.x, e.y, e.r, K.capture)) caught.push(e);
    }
    if (!caught.length) {
      this.stats.emptyLoops++;
      const armed = armStencil(this, loop, centroid);
      this.emit('emptyLoop', { loop, area, closedBy, ...(armed ? { stencilArmed: true } : {}) });
      return;
    }
    // A close call: something that hurts was right next to the player when the loop shut.
    let closeCall = false;
    for (const e of this.entities) {
      if (e.dead || !KINDS[e.kind].harm || caught.includes(e)) continue;
      if (Math.hypot(e.x - p.x, e.y - p.y) - e.r - p.r <= T.CLOSE_CALL_R) { closeCall = true; break; }
    }
    if (!caught.some(e => KINDS[e.kind].exit)) catchInk(this, caught, closedBy);
    let units = 0, rip = 0, hostile = 0, enemies = 0, enemyTear = 0;
    let exit = null;
    const ui = [];
    for (const e of caught) {
      const K = KINDS[e.kind];
      if (K.boss) { K.onCapture(e, this); continue; }
      e.dead = true;
      units += K.value || 0;
      rip += K.rip || 0;
      if (e.kind === 'textline') rip += T.TXT.TEXT_LOOP_BONUS ?? 0;
      if (K.harm) {
        hostile++;
        if (!K.bullet) { enemies++; enemyTear += K.rip || 0; }
      }
      if (K.exit) exit = e;
      else if (K.ui) ui.push(e);
      this._scrap(e, 'lasso');
    }
    const shape = this.windowIndex > 0 && enemies > 0 ? pattern(loop, closedBy) : null;
    // Keep the first cut on a tie. A later blast, projectile or captured UI cannot improve it.
    if (this.windowName === 'paint' && enemies > (this.paperImprint?.enemies ?? 0)) {
      this.paperImprint = makePaperImprint(loop, enemies);
      this.imprintShape = shape;
    }
    const n = caught.length;
    this.combo++;
    this.comboTimer = T.COMBO_WINDOW_S;
    this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
    this.stats.captures += n;
    this.stats.biggest = Math.max(this.stats.biggest, n);
    if (this.stats.firstCutAt === null) this.stats.firstCutAt = +this.time.toFixed(2);
    if (closeCall) this.stats.closeCalls++;
    // Hard stops the size bonus growing past MULTI_COUNT_CAP things in one loop.
    const counted = Math.min(n, T.MULTI_COUNT_CAP ?? Infinity);
    const mult = this.multiplier * (1 + T.MULTI_BONUS * (counted - 1)) * (closeCall ? T.CLOSE_CALL_MULT : 1);
    const points = this.addScore(units * 100 * mult, centroid.x, centroid.y);
    this._creditTear('loop', rip);
    if (this.windowName === 'paint' && enemies) {
      const w = this.WT, guard = w.MULTI_GUARD_S;
      const bonus = enemies >= 3 ? Math.min(w.MULTI_TEAR_CAP ?? Infinity, Math.floor(enemies / 2)) : 0;
      if (bonus) {
        const duration = enemies >= 8 ? guard.large : enemies >= 5 ? guard.medium : guard.small;
        p.invuln = Math.max(p.invuln, duration);
        if (!this.exitSpawned) this.emit('multiTear', { bonus });
      }
      this._creditTear('bonus', bonus);
      this._creditTear('assist', enemyTear * (this.loopBoost - 1));
      if (this.windowTime >= w.SOFT_CAP_S) this._creditTear('assist', Math.max(0, w.RIP_GOAL - this.rip + this.floorCredit));
    }
    this.hitstop = Math.max(this.hitstop, Math.min(T.CUT_HITSTOP_MAX, T.CUT_HITSTOP_S + T.CUT_HITSTOP_PER * (n - 1)));
    this.shake = Math.max(this.shake, Math.min(T.SHAKE_MAX, T.SHAKE_BASE + T.SHAKE_PER * n));
    this.emit('cut', { loop, x: centroid.x, y: centroid.y, n, points, closeCall, combo: this.combo, closedBy });
    this._rewardCut();
    this.route?.onCut(this);
    const combo = this._toolCombo(ui, enemies);
    if (combo) {
      this.toolBoost = combo.boost;
      this.stats.toolCombos++;
      this._creditTear('tool', combo.tear);
      this.emit('toolCombo', { x: centroid.x, y: centroid.y, ...combo });
    }
    for (const e of ui) { this.usedUi.add(e.kind); KINDS[e.kind].onCapture?.(e, this); }
    this.toolBoost = 1;
    if (enemies) this.enemyLoops++;
    if (hostile >= T.BUCKET_MIN) {
      this.blasts++;
      this._inkBlast(centroid, hostile);
    }
    if (exit) { if (!this.route?.leave(this, exit)) this._beginRip(exit); }
    else if (shape) unfold(this, shape, centroid, { enemies });
  }

  /**
   * EXPERIMENT (PAINT.TOOL_COMBO): a tool looped together with enemies lasts longer and adds TEAR once.
   * Returns `{ boost, tear, enemies, tools }`, or null when the loop earns nothing extra.
   */
  _toolCombo(ui, enemies) {
    const c = this.WT.TOOL_COMBO;
    if (!c || !(this.opts.toolCombo ?? c.ENABLED) || enemies < c.MIN_ENEMIES) return null;
    const tools = ui.filter(e => KINDS[e.kind].tool).length;
    if (!tools) return null;
    return {
      boost: Math.min(c.BOOST_MAX, 1 + c.BOOST_PER_ENEMY * enemies),
      tear: Math.min(c.TEAR_MAX, c.TEAR_PER_ENEMY * enemies),
      enemies, tools,
    };
  }

  /** Catching many at once bursts the ink: everything hostile nearby goes too (the paint bucket). */
  _inkBlast(c, n) {
    const r = Math.min(260, this.T.BUCKET_R * (1 + 0.1 * (n - this.T.BUCKET_MIN)));
    let k = 0;
    for (const e of this.entities) {
      const K = KINDS[e.kind];
      if (e.dead || !K.harm || K.boss || K.ui) continue;
      if (Math.hypot(e.x - c.x, e.y - c.y) <= r) { this._kill(e, 'blast'); k++; }
    }
    this.emit('blast', { x: c.x, y: c.y, r, n: k });
  }

  _contacts() {
    const T = this.T, p = this.player;
    const dashing = p.dashT > 0;
    for (const e of this.entities) {
      if (e.dead) continue;
      const K = KINDS[e.kind];
      // The eraser buff has priority; otherwise the stroke absorbs its first cutting projectile only.
      if (K.cuts) {
        if (K.cuts === 'rect') {
          const cut = this.trail.cutWhere(pt => pt.x >= e.x - e.w / 2 - 4 && pt.x <= e.x + e.w / 2 + 4 && pt.y >= e.y - e.h / 2 - 4 && pt.y <= e.y + e.h / 2 + 4);
          if (cut) { this.stats.trailCuts++; this.emit('trailCut', { x: cut.x, y: cut.y, by: e.kind }); }
        } else if (this.buffs.eraser > 0 && K.bullet && this._touchesTrail(e)) {
          this._kill(e, 'eraser');
          continue;
        } else if (e.kind !== 'paint' || this.time >= this.trail.guardUntil) {
          if (this.route?.absorbCut(this, e, K)) { e.dead = true; continue; }
          const cut = this.trail.cutBy(e.x, e.y, e.r, { soften: K.bullet === true });
          if (cut) {
            if (e.kind === 'paint') {
              const guard = this.T.PAINT.LINE_GUARD_S;
              this.trail.guardUntil = this.time + (cut.nicked ? guard.nick : guard.cut);
            }
            if (cut.nicked) this.emit('trailNick', { x: cut.x, y: cut.y, by: e.kind });
            else {
              this.stats.trailCuts++;
              this.emit('trailCut', { x: cut.x, y: cut.y, by: e.kind });
            }
            // Both a nick and a cut consume the shot at the line, before the body check.
            if (K.bullet) { e.dead = true; continue; }
          }
        }
      }
      if (!K.harm || e.boundUntil > this.time) continue;
      const d = Math.hypot(e.x - p.x, e.y - p.y);
      if (dashing && K.dashKill && d <= e.r + T.DASH_KILL_R) {
        this.stats.dashKills++;
        const before = this.rip;
        this._kill(e, 'dash');
        if (this.windowName === 'paint') this.dashTear += this.rip - before;
        this.emit('dashKill', { x: e.x, y: e.y });
        continue;
      }
      if (d <= e.r + p.r) {
        if (!dashing) this._hurt(e.x, e.y, e.kind);
        if (K.bullet && !dashing) e.dead = true;
        continue;
      }
      if (!e.grazed && p.invuln <= 0 && grazes(p.x, p.y, p.r, e.x, e.y, e.r, T.GRAZE_BAND)) {
        e.grazed = true;
        this.stats.grazes++;
        this.comboTimer = Math.max(this.comboTimer, 0.6);
        this.addScore(T.GRAZE_SCORE * this.multiplier, p.x, p.y);
        this.emit('graze', { x: (p.x + e.x) / 2, y: (p.y + e.y) / 2 });
      }
    }
  }

  _touchesTrail(e) {
    const pts = this.trail.points;
    for (let i = 0; i < pts.length - 1; i++) {
      if (distToSegment(e.x, e.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= e.r) return true;
    }
    return false;
  }

  _hurt(x, y, by) {
    const p = this.player, T = this.T;
    if (p.invuln > 0 || this.mode !== 'play') return;
    const v = T.VITALS;
    const damage = by === 'rub' || by === 'boss' ? v.HEAVY : KINDS[by]?.bullet ? v.SHOT : v.BODY;
    const blocked = this.opts.god ? 0 : Math.min(p.shield, damage);
    const lost = this.opts.god ? 0 : Math.min(p.ink, damage - blocked);
    p.shield -= blocked;
    p.ink -= lost;
    this.stats.absorbed += blocked;
    p.invuln = T.INVULN_S;
    this.stats.hits++;
    this.combo = 0;
    this.comboTimer = 0;
    this.hitstop = Math.max(this.hitstop, T.HIT_HITSTOP_S);
    this.shake = Math.max(this.shake, 8);
    // Getting hit drops the loop you were drawing.
    this.trail.reset(p.x, p.y);
    this.emit('hit', { x, y, by, ink: p.ink, blocked, lost, shield: p.shield });
    if (p.ink <= 0) this._finish(false);
    else if (lost && this.reserve && p.ink <= T.AUGMENT.RESTORE_AT) {
      this._recover(this.reserve);
      this.reserve = 0;
    }
  }

  _ripGauge() {
    const w = this.window;
    if (!w.exitKind || this.exitSpawned || this.mode !== 'play') return;
    const goal = this.WT.RIP_GOAL;
    if (this.windowTime >= this.WT.SOFT_CAP_S) {
      if (this.windowName === 'paint') {
        // Keep the floor separate from earned progress. Waiting plus ten dash kills
        // must not substitute for the final enemy loop or 50 naturally earned TEAR.
        if (this.rip < goal * this.WT.ASSIST_FLOOR) {
          this.floorCredit = goal * this.WT.ASSIST_FLOOR - this.rip;
          this.tearSources.assist += this.floorCredit;
          this.rip += this.floorCredit;
        }
      } else this._creditTear('assist', Math.max(0, goal - this.rip));
    }
    if (this.rip >= goal) {
      this.exitSpawned = true;
      const s = farSpot(this, 240, 90);
      const e = this.spawn(w.exitKind, s.x, s.y);
      w.openExit?.(this, e);
      this.emit('exitSpawn', { x: e.x, y: e.y, label: w.exitLabel });
    }
  }

  /** Snapshot for HUD, QA (`window.__dotgevoV2.getDebugState()`) and tests. */
  debugState() {
    const p = this.player;
    return {
      mode: this.mode, difficulty: this.difficulty, window: this.windowName, windowIndex: this.windowIndex, windowTime: +this.windowTime.toFixed(2),
      time: +this.time.toFixed(2), score: this.score, combo: this.combo, multiplier: +this.multiplier.toFixed(2),
      fold: this.fold?.shape ?? null, ally: this.fold?.ally?.kind ?? null, allies: alliesOn(this), allyUse: { ...this.allyUse, shapes: [...this.allyUse.shapes] }, finish: finishOf(this), foldCooldown: +this.foldTimer.toFixed(2),
      inkMax: this.T.INK_MAX, shield: p.shield, shieldCap: p.shieldCap, refill: this.refill,
      offer: this.offer?.slice() ?? null, picks: this.picks.map(p => p.id), reserve: this.reserve,
      ink: p.ink, player: { x: +p.x.toFixed(1), y: +p.y.toFixed(1), invuln: +p.invuln.toFixed(2), dashCd: +p.dashCd.toFixed(2) },
      tearSources: { ...this.tearSources },
      trailPoints: this.trail.points.length, rip: +this.rip.toFixed(2), ripGoal: this.window.exitKind ? this.WT.RIP_GOAL : null,
      exitSpawned: this.exitSpawned, usedUi: [...this.usedUi].sort(), buffs: { ...this.buffs }, hitstop: +this.hitstop.toFixed(3),
      boss: this.boss ? { phase: this.boss.hp <= this.WT.PHASE_TWO_HP ? 2 : 1,
        evading: !!this.boss.evade, locked: !!this.boss.locked, exposed: !!this.boss.exposed,
        recovery: this.boss.recovery || 0, hp: this.boss.hp, x: +this.boss.x.toFixed(1), y: +this.boss.y.toFixed(1), stun: +this.boss.stun.toFixed(2) } : null,
      entities: this.entities.reduce((m, e) => { m[e.kind] = (m[e.kind] || 0) + 1; return m; }, {}),
      won: this.won, stats: { ...this.stats, windowTimes: [...this.stats.windowTimes] }, seed: this.seed,
      ...(this.route ? { route: this.route.debugState() } : {}),
    };
  }
}

export { polygonCentroid };
