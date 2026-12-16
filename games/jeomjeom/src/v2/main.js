// v2.0 browser entry (index.html). Fixed 60 Hz simulation, Canvas2D drawing, ElevenLabs sound from v1.
// URL: ?seed=N  ?window=0|1|2 (start window, QA)  ?god=1 (no ink loss, QA)  ?bot=1 (lasso bot plays)
//      ?speed=1..8 (QA: simulation runs N× real time; drawing is unchanged)
//      ?difficulty=easy|normal|hard (otherwise the level chosen last time)
//      ?toolcombo=1 / ?toolcombo=0 (QA: force PAINT combo on / off; neither is recorded)
//      ?mode=route (start in route mode; R or the chip on the title switches it)  ?path=0,1 (bot: file at each fork)

import { cardAt } from './build-ui.js';
import { AudioSystem } from '../audio.js';
import { CoreGame } from './core.js';
import { Renderer } from './render.js';
import { LassoBot } from './bot.js';
import { loadBest, loadLevel, loadRecords, loadStamps, recordBest, recordStamps, ROUTE_MODE, saveLevel } from './summary.js';
import { LEVELS, levelOf } from './difficulty.js';
import { levelAt, routeChipAt } from './studio.js';
import { mapAt, mapEntries, rewardAt } from './route-ui.js';
import { FOLD_CUES, foldCues, shieldCue } from './fold-sounds.js';
import { foldArtState } from './fold-assets.js';

const NARRATION_ON_ENTER = { paint: 'n1', viewport: 'n2' };
const FACE_STEPS = [0, 2, 4, 5, 7, 9, 11, 12];

async function boot() {
  const version = new URL(import.meta.url).searchParams.get('v');
  const config = new URL('./balance.json', document.baseURI);
  if (version) config.searchParams.set('v', version);
  const res = await fetch(config);
  if (!res.ok) throw new Error('Balance load failed ' + res.status);
  const balance = await res.json();
  const params = new URLSearchParams(window.location.search);
  const canvas = document.getElementById('game-canvas');
  const storage = (() => { try { return window.localStorage; } catch { return null; } })();
  const comboParam = params.get('toolcombo');
  // Route mode keeps its own level, best scores and stamps (summary.js): `mode` picks the storage keys.
  let mode = params.get('mode') === 'route' ? ROUTE_MODE : undefined;
  const opts = {
    seed: Number(params.get('seed')) || (Date.now() & 0xffff),
    difficulty: params.has('difficulty') ? levelOf(params.get('difficulty')) : loadLevel(storage, mode),
    ...(mode ? { route: true } : {}),
    ...((comboParam === '0' || comboParam === '1') ? { toolCombo: comboParam === '1' } : {}),
    startWindow: Math.max(0, Math.min(2, Number(params.get('window')) || 0)),
    god: params.get('god') === '1',
    ...(params.get('allies') === '1' ? { allies: true } : {}), // QA: the proposed fold allies (off by default)
  };
  let speed = Math.max(1, Math.min(8, Number(params.get('speed')) || 1)); // QA: run the clock faster
  const game = new CoreGame(balance.v2, opts);
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const renderer = new Renderer(canvas, game, { reducedMotion: reduced });
  const spritesReady = renderer.sprites.load();
  const bgReady = renderer.bg.load();
  const modelsReady = renderer.models.load();
  const layerReady = modelsReady.then(() => renderer.layer3d.init(renderer.models)); // false: code-drawn art stays
  // Fold companions: nothing is fetched until the 3D layer is known to work AND the run has reached PAINT
  // (the first window that can fold). The VIEWPORT change never waits for them: the WebP stands in until then.
  let foldLoad = null;
  const loadFoldModels = () => foldLoad ??= layerReady.then((ok) => {
    if (!ok) return false;
    const wanted = game.opts.allies ?? balance.v2.FOLD.ALLIES.ENABLED ? null : ['crane', 'stairs'];
    return renderer.foldModels.load(renderer.foldModels.dir, wanted).then(() => renderer.layer3d.addProps(renderer.foldModels));
  }).catch(() => false);
  if (opts.startWindow >= 1) loadFoldModels();
  const audio = new AudioSystem();
  audio.preloadFoldCues(FOLD_CUES);
  const botPath = (params.get('path') ?? '').split(',').filter(Boolean).map(Number);
  const newBot = () => new LassoBot({ path: botPath });
  let bot = params.get('bot') === '1' ? newBot() : null;
  let paused = false;
  // Best score and stamps (GDD v2.0 §9), kept per difficulty. A run that had QA help at any point is shown
  // but never recorded.
  let best = loadBest(storage, game.difficulty, mode);
  let stamps = { kept: loadStamps(storage, game.difficulty, mode), fresh: [] };
  let newBest = false;
  const qaRun = () => game.opts.god || !!bot || opts.startWindow > 0 || !!game.opts.allies || game.opts.toolCombo !== undefined;
  let assisted = qaRun();
  // The level is chosen on the title only: a run keeps the one it started with.
  const setLevel = (level) => {
    if (game.mode !== 'ready' || !LEVELS.includes(level)) return game.difficulty;
    game.setDifficulty(level);
    saveLevel(storage, level, mode);
    best = loadBest(storage, level, mode);
    stamps = { kept: loadStamps(storage, level, mode), fresh: [] };
    newBest = false;
    return game.difficulty;
  };
  // Route mode is chosen on the title too. It is not remembered: every visit opens on the default run.
  const setRoute = (on) => {
    if (game.mode !== 'ready' || !!on === !!game.opts.route) return !!game.opts.route;
    mode = on ? ROUTE_MODE : undefined;
    if (on) game.opts.route = true; else delete game.opts.route;
    if (!params.has('difficulty')) game.opts.difficulty = loadLevel(storage, mode);
    game.reset(game.seed);
    best = loadBest(storage, game.difficulty, mode);
    stamps = { kept: loadStamps(storage, game.difficulty, mode), fresh: [] };
    newBest = false;
    audio.unlock();
    audio.playPickup(on ? 3 : 2);
    return !!game.opts.route;
  };
  const held = new Set();
  let dashPressed = false;
  let selection = 1;
  // A dash press or click aimed at the board must not confirm a card that has only just opened.
  let offerAt = 0;
  const CONFIRM_LOCK_MS = balance.v2.AUGMENT.CONFIRM_LOCK_S * 1000;
  const choose = i => {
    if (paused || performance.now() - offerAt < CONFIRM_LOCK_MS || !game.pick(i)) return;
    dashPressed = false;
    audio.unlock();
  };
  const pointerAt = ev => {
    const rect = canvas.getBoundingClientRect();
    return [(ev.clientX - rect.left) * canvas.width / rect.width, (ev.clientY - rect.top) * canvas.height / rect.height];
  };
  const pointerCard = ev => cardAt(...pointerAt(ev));
  // ---- route mode: the map and the relic offer. Both wait a moment before they take a confirm, so the
  // dash press or click that closed the door cannot open a file.
  let mapFocus = 0;
  let routeAt = 0;
  let uiClock = 0;
  const ROUTE_LOCK_MS = balance.v2.ROUTE.CONFIRM_LOCK_S * 1000;
  const routeLocked = () => paused || performance.now() - routeAt < ROUTE_LOCK_MS;
  const openEntry = (i) => {
    const entry = mapEntries(game)[i];
    if (!entry || routeLocked()) return;
    if (entry.type === 'node' && game.chooseNode(entry.index)) { dashPressed = false; audio.unlock(); }
    if (entry.type === 'item' && game.useItem(entry.index)) mapFocus = Math.min(mapFocus, mapEntries(game).length - 1);
  };
  const takeReward = (i) => {
    if (routeLocked() || !game.pickReward(i)) return;
    dashPressed = false;
    audio.unlock();
  };

  const restart = () => {
    held.clear();
    dashPressed = false;
    game.reset(opts.seed = (opts.seed * 1103515245 + 12345) >>> 0);
    newBest = false;
    stamps = { kept: stamps.kept, fresh: [] };
    assisted = qaRun();
    renderer.flashes = [];
    renderer.banners = [];
    renderer.rip = null;
    renderer.particles.clear();
    renderer.paperEffects.clear();
    renderer.foldFx.clear(); // no farewell: a restart is not a fold running its course
  };

  const begin = () => {
    audio.unlock();
    if (game.mode === 'ready') game.start();
  };

  const LEVEL_KEYS = { Digit1: 'easy', Digit2: 'normal', Digit3: 'hard' };
  const MOVE = { KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down', KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right' };
  window.addEventListener('keydown', (ev) => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return; // never steal browser shortcuts (Ctrl+F stays the browser's)
    const code = ev.code;
    if (MOVE[code] || code === 'Space') ev.preventDefault();
    if (game.mode === 'result' && ['KeyR', 'Enter', 'Escape'].includes(code)) {
      ev.preventDefault();
      if (!ev.repeat && game.restartLock <= 0) {
        restart();
        if (code !== 'Escape') begin();
      }
      return;
    }
    if (code === 'KeyM') { audio.toggleMute(); return; }
    if (code === 'KeyR') {
      if (game.mode === 'ready' && !ev.repeat) setRoute(!game.opts.route);
      return;
    }
    if (LEVEL_KEYS[code]) {
      if (game.mode === 'ready' && !ev.repeat) setLevel(LEVEL_KEYS[code]);
      return;
    }
    if (game.mode === 'augment') {
      // Keep tracking held directions so movement resumes the moment a card is taken.
      if (MOVE[code]) held.add(MOVE[code]);
      if (!ev.repeat && !paused) {
        if (MOVE[code] === 'left') selection = (selection + 2) % 3;
        if (MOVE[code] === 'right') selection = (selection + 1) % 3;
        if (code === 'Space') choose(selection);
      }
      return;
    }
    if (game.mode === 'map' || game.mode === 'reward') {
      if (MOVE[code]) held.add(MOVE[code]);
      if (code === 'Enter') ev.preventDefault();
      if (ev.repeat || paused) return;
      const step = { up: -1, left: -1, down: 1, right: 1 }[MOVE[code]] ?? 0;
      const confirm = code === 'Space' || code === 'Enter';
      if (game.mode === 'map') {
        const count = mapEntries(game).length;
        if (step && count) mapFocus = (mapFocus + step + count) % count;
        if (confirm) openEntry(mapFocus);
      } else {
        const count = game.route.offer.ids.length;
        if (step) selection = (selection + step + count) % count;
        if (confirm) takeReward(selection);
      }
      return;
    }
    if ((code === 'KeyP' || code === 'Escape') && (game.mode === 'play' || game.mode === 'rip')) {
      paused = !paused;
      audio.setPaused(paused);
      return;
    }
    if (MOVE[code]) { held.add(MOVE[code]); begin(); }
    if (code === 'Space' && !ev.repeat) { dashPressed = true; begin(); }
  });
  window.addEventListener('keyup', (ev) => { if (MOVE[ev.code]) held.delete(MOVE[ev.code]); });
  window.addEventListener('blur', () => { held.clear(); if (game.mode === 'play') { paused = true; audio.setPaused(true); } });
  canvas.addEventListener('pointermove', ev => {
    if (game.mode === 'map') { const i = mapAt(game, ...pointerAt(ev)); if (i >= 0) mapFocus = i; return; }
    if (game.mode === 'reward') { const i = rewardAt(game, ...pointerAt(ev)); if (i >= 0) selection = i; return; }
    if (game.mode !== 'augment') return;
    const i = pointerCard(ev);
    if (i >= 0) selection = i;
  });
  canvas.addEventListener('pointerdown', ev => {
    if (ev.button !== 0) return;
    canvas.focus?.();
    if (game.mode === 'augment') choose(pointerCard(ev));
    else if (game.mode === 'map') { const i = mapAt(game, ...pointerAt(ev)); if (i >= 0) { mapFocus = i; openEntry(i); } }
    else if (game.mode === 'reward') { const i = rewardAt(game, ...pointerAt(ev)); if (i >= 0) { selection = i; takeReward(i); } }
    else if (game.mode === 'ready' && routeChipAt(...pointerAt(ev))) setRoute(!game.opts.route);
    else if (game.mode === 'ready' && levelAt(...pointerAt(ev)) >= 0) setLevel(LEVELS[levelAt(...pointerAt(ev))]);
    else begin();
  });

  const input = () => ({
    x: (held.has('right') ? 1 : 0) - (held.has('left') ? 1 : 0),
    y: (held.has('down') ? 1 : 0) - (held.has('up') ? 1 : 0),
    dash: dashPressed,
  });

  // What the old sounds fall back to when a fold cue cannot play.
  const CUE_FALLBACK = { airWing: () => audio.playFold(2), bulwark: () => audio.playRollBeat(), prism: () => audio.playRollBeat() };
  const playSounds = (events) => {
    for (const cue of foldCues(events)) audio.playFoldCue(cue, CUE_FALLBACK[cue]);
    for (const e of events) {
      switch (e.type) {
        case 'offer':
          dashPressed = false;
          selection = 1;
          offerAt = performance.now();
          audio.playToast();
          break;
        case 'picked': audio.playFaceClose(true, 7); break;
        case 'recover': if (!shieldCue(e)) audio.playPickup(3); break;
        case 'start': audio.playStart(); break;
        case 'cut':
          audio.playCut();
          audio.playFaceClose(e.n >= 3, FACE_STEPS[Math.min(FACE_STEPS.length - 1, e.combo - 1)]);
          break;
        case 'emptyLoop': audio.playRollBeat(); break;
        case 'graze': audio.playPickup(2); break;
        case 'hit': audio.playHit(); audio.playPaperCue('hit', 0.26); break;
        case 'dash': audio.playDash(); break;
        case 'dashKill': audio.playLunge(); break;
        case 'weapon': audio.playMagnet(); break;
        case 'blast': audio.playBlast(); break;
        case 'exitSpawn': audio.playToast(); break;
        case 'ripStart': audio.playTear(); break;
        case 'window': if (NARRATION_ON_ENTER[e.name]) audio.playNarration(NARRATION_ON_ENTER[e.name]); break;
        case 'bossIn': audio.playLand(); break;
        case 'fold':
          if (e.shape === 'poly') audio.playVoiceWave();
          else audio.playFold(e.shape === 'square' ? 1 : 2);
          break;
        // Planes, wall and the hologram echo have their own cues (fold-sounds.js). The tear stays the window's.
        case 'pulse': if (e.shape === 'poly' && !e.echo) audio.playRollBeat(); break;
        case 'telegraph': audio.playShot('vermilion'); break;
        case 'pillar': audio.playFold(3); break;
        case 'bossHit': audio.playHit(); audio.playPaperCue('eraser', 0.3); break;
        case 'bossDown': audio.playEvolve('A5'); break;
        case 'fail': audio.playHit(); break;
        // ---- route mode
        case 'map':
          dashPressed = false;
          mapFocus = 0;
          routeAt = performance.now();
          audio.playToast();
          break;
        case 'rewardOffer':
          dashPressed = false;
          selection = 0;
          routeAt = performance.now();
          audio.playToast();
          break;
        case 'node': audio.playFold(1); break;
        case 'repair': audio.playPickup(3); break;
        case 'relic': audio.playFaceClose(true, 7); break;
        case 'item': if (e.id === 'cartridge') audio.playPickup(3); break;
        case 'itemRefused': audio.playRollBeat(); break;
        case 'traceSave': audio.playPickup(2); break;
        case 'rulerBlock': audio.playPaperCue('hit', 0.2); break;
        case 'flap': audio.playPickup(3); break;
        default: break;
      }
    }
  };

  const keepBest = (events) => {
    for (const e of events) {
      if (e.type !== 'clear' && e.type !== 'fail') continue;
      ({ best, isNew: newBest } = recordBest(storage, game.score, { assisted, level: game.difficulty, mode }));
      stamps = recordStamps(storage, game, { assisted, mode });
    }
  };

  // QA contract (Instinct): same shape idea as v1's getDebugState, scoped to v2.
  window.__dotgevoV2 = {
    version,
    game,
    getDebugState: () => game.debugState(),
    bot(on = true, path) { if (path) botPath.splice(0, botPath.length, ...path); bot = on ? newBot() : null; if (bot) assisted = true; begin(); return !!bot; },
    god(on = true) { game.opts.god = on; if (on) assisted = true; return on; },
    setWindow(i) { assisted = true; game._enterWindow(i); game.mode = 'play'; return game.windowName; },
    restart,
    speed(n = 1) { speed = Math.max(1, Math.min(8, n)); return speed; },
    sprites: () => renderer.sprites.keys(), // pixel sprites in use; every other kind is code-drawn
    spritesReady,
    best: () => ({ best, newBest, assisted }),
    difficulty(level) { return level === undefined ? game.difficulty : setLevel(levelOf(level)); }, // title only
    records: () => ({ level: game.difficulty, stamps, all: loadRecords(storage, mode), ...(mode ? { mode } : {}) }),
    route(on) { return on === undefined ? !!game.opts.route : setRoute(on); }, // title only, like the level
    mapFocus: () => mapFocus,
    bg: () => renderer.bg.keys(), // window background photos in use; the rest is the solid page colour
    bgReady,
    models: () => renderer.models.keys(), // GLB models in use; every other kind is code-drawn
    modelsReady,
    layer3d: () => renderer.layer3d.state(), // the three.js layer: on or off, and frames drawn per kind
    layerReady,
    get foldReady() { return foldLoad; }, // null until PAINT; then true once companion GLBs joined the 3D layer (false: WebP stands in)
    foldModels: () => renderer.foldModels.keys(),
    renderer, // QA only: tests reach the 3D layer through it to inject a failure
    allies(on = true) { game.opts.allies = on; if (on) assisted = true; foldLoad = null; if (game.windowIndex >= 1) loadFoldModels(); return on; },
    foldArt: () => foldArtState(), // which fold WebPs loaded
    foldFx: () => renderer.foldFx.state(),
    audio,
    log: [],
  };

  const DT = 1 / 60;
  let last = performance.now();
  let acc = 0;
  const frame = (now) => {
    const elapsed = Math.min(0.1, (now - last) / 1000);
    const simElapsed = elapsed * speed;
    last = now;
    if (!paused) {
      acc += simElapsed;
      while (acc >= DT) {
        const inp = bot && game.mode !== 'ready' ? bot.input(game, DT) : input();
        game.step(DT, inp);
        dashPressed = false;
        acc -= DT;
      }
      if (game.events.length) {
        if (game.events.some((e) => e.type === 'window' && e.index >= 1)) loadFoldModels();
        renderer.consume(game.events);
        playSounds(game.events);
        keepBest(game.events);
        const log = window.__dotgevoV2.log;
        for (const e of game.events) if (e.type !== 'score' && e.type !== 'scrap') log.push({ type: e.type, t: +e.t.toFixed(2), n: e.n, name: e.name, attack: e.attack, ally: e.ally, echo: e.echo, reflect: e.reflect, by: e.by, id: e.id, ids: e.ids });
        if (log.length > 400) log.splice(0, log.length - 400);
        game.events.length = 0;
      }
      audio.update?.(elapsed);
    }
    const still = paused || game.mode === 'augment' || game.mode === 'map' || game.mode === 'reward';
    uiClock += elapsed;
    renderer.draw(still ? 0 : elapsed, { paused, selection, restartLock: game.restartLock, best, newBest, stamps, mapFocus, uiClock });
    canvas.dataset.mode = game.mode;
    if (game.route) { canvas.dataset.route = 'on'; canvas.dataset.node = game.route.at; } else { delete canvas.dataset.route; delete canvas.dataset.node; }
    canvas.dataset.difficulty = game.difficulty;
    canvas.dataset.window = game.windowName;
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}

boot().catch((err) => {
  console.error('[DOTGEVO v2] boot failed', err);
  document.body.dataset.bootError = String(err);
});
