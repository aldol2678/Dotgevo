import { AUGMENT } from './augments.js';
import { PALETTE, getElementHex, formatTime, mulberry32 } from './rng.js';

import { readResultLegacy, drawPurifiedStamp, terrainFaces } from './legacy.js';
import { CHALLENGE_STAMPS, CODEX_COPY, STAGE_COPY, TIMELAPSE_STEPS, allEpithets, lineageEpithet, lineageSteps } from './copy.js';
import { readTitles, recordStageClear, recordTitle } from './progress.js';
import { stampName } from './stamps.js';

const STORAGE_BEST_KEY = 'jeomjeom_best_v110';
const STORAGE_RECENT_KEY = 'jeomjeom_recent_v110';

function archiveFaces(game, legacy) {
  const handoff = game.lastHandoffState;
  const inherited = game.collectedFaces.length ? game.collectedFaces : handoff?.collectedFaces || [];
  const first = handoff?.graphics?.firstFace || game.firstArtworkFace;
  const faces = new Map();
  if (first?.id && Array.isArray(first.outline) && first.outline.length >= 3 &&
      first.outline.every(p => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1]))) {
    faces.set(first.id, first);
  }
  for (const face of inherited) {
    const key = face.id ?? face;
    // Retain the first face's full-precision contour and the part's purification data.
    const original = faces.get(key);
    faces.set(key, original ? {
      ...face, ...original, purified: face.purified === true || original.purified === true,
    } : face);
  }
  const cleanLists = [game.purifiedArtworkFaces, handoff?.graphics?.purifiedFaces,
    legacy?.purifiedFaces ?? handoff?.legacy?.purifiedFaces];
  for (const list of cleanLists) {
    if (!Array.isArray(list)) continue;
    for (const face of list) {
      const key = face.id ?? face;
      faces.set(key, { ...face, ...faces.get(key), purified: true });
    }
  }
  return Array.from(faces.values());
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));
const FULL = Object.freeze({ dot: 1, line: 1, plane: 1, solid: 1, sign: 1 });
const LAPSE_ORDER = ['dot', 'line', 'plane', 'solid', 'sign'];
// Seconds each layer takes to redraw; a layer the run never made passes in a blink.
const LAPSE_SECONDS = { lead: 0.35, dot: 1.0, line: 0.9, plane: 1.1, solid: 0.8, sign: 0.6, empty: 0.25 };

/**
 * The clear timelapse redraws the artwork in the order it was made: the dot's path, the line's
 * strokes, the plane's faces, the folded solid, then the signature.
 * `layers` says which of them the run has, e.g. { dot: true, line: false, plane: true, solid: true }.
 */
export function planTimelapse(layers) {
  let at = LAPSE_SECONDS.lead;
  const phases = LAPSE_ORDER.map((key) => {
    const seconds = key === 'sign' || layers[key] ? LAPSE_SECONDS[key] : LAPSE_SECONDS.empty;
    const phase = { key, start: at, end: at + seconds };
    at = phase.end;
    return phase;
  });
  return { phases, total: at };
}

/** How much of each layer is drawn `seconds` into the plan, and which dimension is on screen. */
export function timelapseAt(plan, seconds) {
  const reveal = {};
  let step = 0;
  plan.phases.forEach(({ key, start, end }, i) => {
    reveal[key] = clamp01((seconds - start) / (end - start));
    if (seconds >= start) step = Math.min(i, TIMELAPSE_STEPS.length - 1);
  });
  return { reveal, step, done: seconds >= plan.total };
}

/**
 * Renders the completed run's unique Artwork Archive (§3.10, §8.9) onto any target canvas.
 * The paper, frame and signature remain visible even when the run has no marks.
 * `reveal` (0..1 per layer) draws a moment of the clear timelapse; left out, it is the finished work.
 */
export function renderArtworkCanvas(game, targetCanvas, reveal = FULL) {
  const w = targetCanvas.width;
  const h = targetCanvas.height;
  const sx = w / game.W;
  const sy = h / game.H;
  const ctx = targetCanvas.getContext('2d');

  // Warm paper base + subtle fibers
  ctx.fillStyle = PALETTE.paper;
  ctx.fillRect(0, 0, w, h);
  const rand = mulberry32(game.seed);
  ctx.strokeStyle = 'rgba(140, 134, 120, 0.08)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 260; i++) {
    const x = rand() * w;
    const y = rand() * h;
    const len = 8 + rand() * 20;
    const a = rand() * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    ctx.stroke();
  }

  // Subtle graph paper whisper
  ctx.strokeStyle = 'rgba(140, 134, 120, 0.12)';
  ctx.lineWidth = 1;
  for (let gx = 40; gx < game.W; gx += 80) {
    ctx.beginPath();
    ctx.moveTo(gx * sx, 0);
    ctx.lineTo(gx * sx, h);
    ctx.stroke();
  }
  for (let gy = 40; gy < game.H; gy += 80) {
    ctx.beginPath();
    ctx.moveTo(0, gy * sy);
    ctx.lineTo(w, gy * sy);
    ctx.stroke();
  }

  // Layer 1: 0D dot path (pencil gray, alpha 0.28)
  const dotPath = reveal.dot >= 1 ? game.dotPath
    : game.dotPath.slice(0, reveal.dot > 0 ? Math.max(1, Math.ceil(game.dotPath.length * reveal.dot)) : 0);
  if (dotPath.length > 1) {
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 2.5 * sx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    dotPath.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x * sx, p.y * sy);
      else ctx.lineTo(p.x * sx, p.y * sy);
    });
    ctx.stroke();
    ctx.restore();
  } else if (dotPath.length === 1) {
    const [point] = dotPath;
    ctx.save();
    ctx.fillStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.32;
    ctx.beginPath();
    ctx.arc(point.x * sx, point.y * sy, 1.25 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  if (reveal.dot > 0 && reveal.dot < 1 && dotPath.length) {
    // While the path is being redrawn, the dot itself leads it.
    const head = dotPath[dotPath.length - 1];
    ctx.save();
    ctx.fillStyle = PALETTE.ink;
    ctx.beginPath();
    ctx.arc(head.x * sx, head.y * sy, 8 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.vermilion;
    ctx.beginPath();
    ctx.arc(head.x * sx + 1.5 * sx, head.y * sy - sx, 2.4 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layer 2: 1D ink line strokes + colored tip bead
  const strokesShown = game.lineStrokes.length * reveal.line;
  game.lineStrokes.forEach((st, index) => {
    const drawn = clamp01(strokesShown - index); // the newest stroke is still being pulled
    if (drawn <= 0) return;
    const x2 = st.x1 + (st.x2 - st.x1) * drawn;
    const y2 = st.y1 + (st.y2 - st.y1) * drawn;
    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 6 * sx;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(st.x1 * sx, st.y1 * sy);
    ctx.lineTo(x2 * sx, y2 * sy);
    ctx.stroke();

    ctx.fillStyle = getElementHex(st.color || 'ink');
    ctx.beginPath();
    ctx.arc(x2 * sx, y2 * sy, 5 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  });

  // Layer 3: 2D collected colored paper faces with papercut drop shadow
  const legacy = readResultLegacy(game);
  const archivedFaces = archiveFaces(game, legacy);
  const facesShown = archivedFaces.length * reveal.plane;
  const laid = new Set(); // faces fully on the page: only these carry their seal
  archivedFaces.forEach((f, index) => {
    const pts = f.points?.length >= 3 ? f.points : f.outline?.map(([x, y]) => ({ x, y })) || [];
    if (pts.length < 3) return;
    const settle = clamp01(facesShown - index); // the newest face is still landing
    if (settle <= 0) return;
    if (settle >= 1) laid.add(f);
    const uncolored = f.elementColor === 'none';
    ctx.save();
    if (!uncolored) {
      // Papercut shadow
      ctx.globalAlpha = settle;
      ctx.fillStyle = 'rgba(20, 20, 20, 0.16)';
      ctx.beginPath();
      pts.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo((p.x + 6) * sx, (p.y + 6) * sy);
        else ctx.lineTo((p.x + 6) * sx, (p.y + 6) * sy);
      });
      ctx.closePath();
      ctx.fill();

      // Colored patch
      ctx.fillStyle = getElementHex(f.elementColor || 'ink');
      ctx.globalAlpha = 0.42 * settle;
    }
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x * sx, p.y * sy);
      else ctx.lineTo(p.x * sx, p.y * sy);
    });
    ctx.closePath();
    if (!uncolored) ctx.fill();

    // `none` faces are a pencil outline only: no fill, no shadow, no ink border (§3.7.2, §3.10).
    ctx.globalAlpha = 0.85 * settle;
    ctx.strokeStyle = uncolored ? PALETTE.pencil : PALETTE.ink;
    ctx.lineWidth = (uncolored ? 1.6 : 2.2) * sx;
    ctx.stroke();
    ctx.restore();
  });

  const [firstPlatform] = terrainFaces({ legacy, collectedFaces: archivedFaces });
  const cleanseCard = game.selectedAugments?.includes('purification') ?? game.hasAugment?.('purification');
  ctx.save();
  ctx.scale(sx, sy);
  for (const face of archivedFaces) {
    if (face.purified === true && (reveal.plane >= 1 || laid.has(face))) {
      const highlight = cleanseCard && firstPlatform && face.id === firstPlatform.id;
      drawPurifiedStamp(ctx, face, highlight, PALETTE.vermilion);
    }
  }
  ctx.restore();

  // Layer 4: 3D origami silhouette
  if (reveal.solid > 0 && game.origamiSilhouette && game.origamiSilhouette.length >= 4) {
    ctx.save();
    ctx.globalAlpha = reveal.solid;
    ctx.strokeStyle = PALETTE.ink;
    ctx.fillStyle = 'rgba(20, 20, 20, 0.1)';
    ctx.lineWidth = 2 * sx;
    ctx.beginPath();
    game.origamiSilhouette.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x * sx, p.y * sy);
      else ctx.lineTo(p.x * sx, p.y * sy);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Inner gallery frame border (clear of the signature and the seals drawn after it).
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.25)';
  ctx.lineWidth = Math.max(1, 2 * sx);
  ctx.strokeRect(14 * sx, 14 * sy, w - 28 * sx, h - 28 * sy);

  // Nothing below is on the page until the timelapse reaches the signature.
  if (reveal.sign <= 0) return;

  // Vermilion stamp dot + signature (§3.10). In the timelapse the stamp lands last, a little large.
  ctx.save();
  ctx.globalAlpha = reveal.sign;
  ctx.fillStyle = PALETTE.vermilion;
  ctx.beginPath();
  ctx.arc(w - 52 * sx, h - 54 * sy, (10 + 8 * (1 - reveal.sign)) * sx, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = 'rgba(20, 20, 20, 0.72)';
  ctx.font = `600 ${Math.max(11, Math.round(16 * sx))}px ui-monospace, monospace`;
  ctx.textAlign = 'right';
  ctx.fillText(
    `DOTGEVO · #${game.seed} · ${formatTime(game.timeMs)} · ${Math.round(game.score).toLocaleString('en-US')} #opengamejam`,
    w - 72 * sx,
    h - 48 * sy,
  );
  ctx.restore();

  if (legacy) {
    ctx.save();
    ctx.globalAlpha = reveal.sign;
    ctx.fillStyle = PALETTE.pencil;
    ctx.font = `600 ${Math.max(11, Math.round(19 * sx))}px ui-monospace, monospace`;
    ctx.textAlign = 'right';
    ctx.fillText(legacy.lineageTitle, w - 72 * sx, h - 83 * sy, w - 120 * sx);
    ctx.restore();
  }

  // Challenge stamps: small red seals stacked in the top-right corner, pressed with the signature.
  (game.stamps || []).forEach((id, index) => {
    const name = stampName(id);
    if (!name) return;
    ctx.save();
    ctx.globalAlpha = reveal.sign * 0.9;
    ctx.translate(w - 30 * sx, (36 + 30 * index) * sy);
    ctx.rotate(-0.06);
    ctx.font = `800 ${Math.max(9, Math.round(12 * sx))}px ui-monospace, monospace`;
    const tw = ctx.measureText(name).width + 14 * sx;
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.fillStyle = PALETTE.vermilion;
    ctx.lineWidth = Math.max(1, 2 * sx);
    ctx.strokeRect(-tw, -10 * sy, tw, 20 * sy);
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, -7 * sx, 0.5 * sy);
    ctx.restore();
  });

  // Collected seals live on the margin, clear of the drawing and signature.
  const selected = game.selectedAugments || [];
  selected.forEach((id, index) => {
    const x = (42 + 34 * index) * sx;
    const y = h - 55 * sy;
    ctx.save();
    ctx.globalAlpha = reveal.sign;
    ctx.strokeStyle = PALETTE.vermilion;
    ctx.fillStyle = PALETTE.vermilion;
    ctx.lineWidth = Math.max(1, 1.5 * sx);
    ctx.strokeRect(x - 11 * sx, y - 11 * sy, 23 * sx, 23 * sy);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `bold ${Math.max(10, Math.round(19 * sx))}px system-ui, sans-serif`;
    ctx.fillText(AUGMENT[id].mark, x, y);
    ctx.restore();
  });
}

const DIMENSION_HEADINGS = {
  '0D': 'You became a dot',
  '1D': 'You became a line',
  '2D': 'You became a plane',
  '3D': 'You became a solid',
};

export function resultHeading(dimension, won) {
  const heading = DIMENSION_HEADINGS[dimension] || (won ? 'Run complete' : 'Run ended');
  return won ? heading : `${heading} · Out of ink`;
}

export function restartLabel(seconds) {
  return seconds > 0 ? `Restart available in ${Math.ceil(seconds)}s` : 'R · Restart';
}

let lapse = null; // the timelapse now playing, if any

/** Stop the timelapse and show the finished artwork underneath it. */
export function endTimelapse() {
  const wrap = document.getElementById('result-archive-wrap');
  if (wrap) delete wrap.dataset.lapse;
  document.getElementById('timelapse-canvas')?.setAttribute('hidden', '');
  document.getElementById('timelapse-steps')?.setAttribute('hidden', '');
  document.getElementById('result-title')?.classList.add('stamped');
  document.getElementById('result-stamps')?.classList.add('stamped');
  lapse = null;
}

/**
 * Redraw the run on a canvas laid over the finished artwork, one dimension after another.
 * The artwork canvas itself is complete from the first frame, so saving it never waits.
 */
function playTimelapse(game) {
  const wrap = document.getElementById('result-archive-wrap');
  const canvas = document.getElementById('timelapse-canvas');
  const steps = document.getElementById('timelapse-steps');
  if (!wrap || !canvas || !steps) return;
  const plan = planTimelapse({
    dot: game.dotPath.length > 0,
    line: game.lineStrokes.length > 0,
    plane: game.collectedFaces.length > 0 || !!game.lastHandoffState?.collectedFaces?.length,
    solid: game.origamiSilhouette?.length >= 4,
  });
  const mine = { plan, startedAt: performance.now(), step: -1 };
  lapse = mine;
  wrap.dataset.lapse = 'playing';
  canvas.removeAttribute('hidden');
  steps.removeAttribute('hidden');
  steps.replaceChildren(...TIMELAPSE_STEPS.map((label) => {
    const item = document.createElement('li');
    item.textContent = label;
    return item;
  }));
  document.getElementById('result-title')?.classList.remove('stamped');
  document.getElementById('result-stamps')?.classList.remove('stamped');
  wrap.onclick = () => { if (lapse === mine) endTimelapse(); };

  const frame = () => {
    if (lapse !== mine) return;
    if (game.mode !== 'result') {
      endTimelapse();
      return;
    }
    const { reveal, step, done } = timelapseAt(plan, (performance.now() - mine.startedAt) / 1000);
    renderArtworkCanvas(game, canvas, reveal);
    if (step !== mine.step) {
      mine.step = step;
      [...steps.children].forEach((item, i) => {
        item.classList.toggle('on', i <= step);
        item.classList.toggle('now', i === step);
      });
    }
    if (done) endTimelapse();
    else requestAnimationFrame(frame);
  };
  frame();
}

/** The clear's title, the lineage it comes from, and the stage the clear opened. */
function showClearHonours(game, won, legacy) {
  const cleared = won && game.reachedDimension === '3D';
  const epithet = cleared && legacy ? lineageEpithet(legacy, { unerased: game.hitCount === 0 }) : '';
  const title = document.getElementById('result-title');
  if (title) {
    document.getElementById('result-epithet').textContent = epithet;
    title.hidden = !epithet;
  }

  const lineage = document.getElementById('result-lineage');
  const steps = lineageSteps(legacy?.lineageTitle);
  if (steps.length) {
    // Three names joined by arrows: the text reads exactly as the lineage title.
    lineage.replaceChildren(...steps.flatMap(({ dimension, name }, i) => {
      const step = document.createElement('span');
      step.className = 'lineage-step';
      step.dataset.dimension = dimension;
      step.textContent = name;
      return i ? [' → ', step] : [step];
    }));
  } else {
    lineage.textContent = legacy?.lineageTitle || '';
  }
  lineage.hidden = !legacy;

  const stamps = document.getElementById('result-stamps');
  if (stamps) {
    const earned = cleared ? game.stamps || [] : [];
    stamps.replaceChildren(...earned.map((id) => {
      const stamp = CHALLENGE_STAMPS.find(s => s.id === id);
      const chip = document.createElement('span');
      chip.className = 'stamp-chip';
      chip.textContent = stamp.name;
      chip.title = stamp.rule;
      return chip;
    }));
    stamps.hidden = !earned.length;
  }

  showTitleCodex(cleared ? epithet : '');

  const unlock = document.getElementById('result-unlock');
  if (unlock) {
    unlock.hidden = !cleared;
    if (cleared) {
      const { unlockedNow } = recordStageClear(1);
      unlock.classList.toggle('fresh', unlockedNow === 2);
      document.getElementById('result-unlock-title').textContent = STAGE_COPY.unlockBanner;
      document.getElementById('result-unlock-line').textContent =
        unlockedNow === 2 ? STAGE_COPY.unlockLine : STAGE_COPY.unlockedBefore;
    }
  }
  return cleared;
}

/** The codex of titles earned in this browser. `earned` is this run's title, recorded first. */
function showTitleCodex(earned) {
  const codex = document.getElementById('title-codex');
  if (!codex) return;
  const known = allEpithets();
  const { titles, fresh } = earned ? recordTitle(earned, known) : { titles: readTitles(known), fresh: false };
  document.getElementById('title-codex-count').textContent = CODEX_COPY.summary(titles.length, known.length);
  document.getElementById('title-codex-list').replaceChildren(...known.map((title) => {
    const item = document.createElement('li');
    const have = titles.includes(title);
    item.className = have ? 'have' : 'locked';
    item.textContent = have ? title : CODEX_COPY.locked;
    if (have && fresh && title === earned) {
      item.classList.add('fresh');
      item.dataset.fresh = CODEX_COPY.fresh;
    }
    return item;
  }));
  codex.hidden = titles.length === 0;
  codex.open = false;
}

export function showResultScreen(game, won) {
  document.getElementById('result-overlay').dataset.won = String(won);
  document.getElementById('result-heading').textContent = resultHeading(game.reachedDimension, won);

  // Local persistence (§9.1 #8, localStorage only)
  let best = Math.round(game.score);
  try {
    const prevBest = Number(localStorage.getItem(STORAGE_BEST_KEY) || 0);
    if (best > prevBest) localStorage.setItem(STORAGE_BEST_KEY, String(best));
    else best = prevBest;
  } catch {
    // ignore storage errors
  }

  document.getElementById('res-score').textContent = Math.round(game.score).toLocaleString('en-US');
  document.getElementById('res-time').textContent = formatTime(game.timeMs);
  document.getElementById('res-combo').textContent = `×${game.comboMax.toFixed(1)}`;
  document.getElementById('res-best').textContent = best.toLocaleString('en-US');
  document.getElementById('result-breakdown').textContent =
    `Drops ${game.dotsCollectedTotal} (+${game.scoreBreakdown.drops}) · ` +
    `Vertices ${game.vertices} (+${game.scoreBreakdown.vertices}) · ` +
    `Faces closed ${game.facesTotal} (+${game.scoreBreakdown.faces}) · ` +
    `Enemy points +${game.scoreBreakdown.enemies} · Bonus +${game.scoreBreakdown.bonuses}`;

  const legacy = readResultLegacy(game);
  const cleared = showClearHonours(game, won, legacy);
  const previewCanvas = document.getElementById('archive-canvas');
  renderArtworkCanvas(game, previewCanvas);
  endTimelapse();
  if (cleared && !game.reducedMotion?.matches) playTimelapse(game);

  // Store recent 3 local summaries with 480px thumbnail (§3.10)
  try {
    const thumb = document.createElement('canvas');
    thumb.width = 480;
    thumb.height = 270;
    thumb.getContext('2d').drawImage(previewCanvas, 0, 0, 480, 270);
    const list = JSON.parse(localStorage.getItem(STORAGE_RECENT_KEY) || '[]');
    list.unshift({
      seed: game.seed,
      score: Math.round(game.score),
      timeMs: Math.round(game.timeMs),
      reached: game.reachedDimension,
      ...(legacy && { lineageTitle: legacy.lineageTitle }),
      thumb: thumb.toDataURL('image/png'),
    });
    localStorage.setItem(STORAGE_RECENT_KEY, JSON.stringify(list.slice(0, 3)));
  } catch {
    // ignore storage quota errors
  }

  const btnRestart = document.getElementById('btn-restart');
  btnRestart.disabled = game.resultReadyTimer > 0;
  btnRestart.textContent = restartLabel(game.resultReadyTimer);
  document.getElementById('result-details').open = false;
  game.resultOverlay.classList.remove('hidden');
  document.getElementById('result-heading').focus({ preventScroll: true });
}

export function downloadArchivePng(game) {
  const full = document.createElement('canvas');
  full.width = game.balance.archive.ART_W;
  full.height = game.balance.archive.ART_H;
  renderArtworkCanvas(game, full);

  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const filename = `jeomjeom_${game.seed}_${ymd}.png`;
  const dataUrl = full.toDataURL('image/png');

  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  return { filename, byteLength: dataUrl.length };
}
