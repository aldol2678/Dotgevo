import { PALETTE, getElementHex, formatTime, mulberry32 } from './rng.js';

const STORAGE_BEST_KEY = 'jeomjeom_best_v110';
const STORAGE_RECENT_KEY = 'jeomjeom_recent_v110';

// The source and its archive copy may both refer to the same cleaned patch.
function archiveFaces(game) {
  const handoff = game.lastHandoffState;
  const recorded = game.collectedFaces.length ? game.collectedFaces : handoff?.collectedFaces || [];
  const faces = new Map(recorded.map(face => [face.id ?? face, face]));
  const cleaned = game.purifiedArtworkFaces?.length ? game.purifiedArtworkFaces :
    handoff?.graphics?.purifiedFaces || handoff?.legacy?.purifiedFaces || [];
  for (const face of cleaned) {
    const key = face.id ?? face;
    faces.set(key, { ...face, ...faces.get(key), purified: true });
  }
  return Array.from(faces.values());
}

function drawPurifiedStamp(ctx, face, sx, sy) {
  if (!Number.isFinite(face.pos?.x) || !Number.isFinite(face.pos?.y)) return;
  ctx.save();
  ctx.scale(sx, sy);
  ctx.translate(face.pos.x, face.pos.y);
  ctx.strokeStyle = PALETTE.vermilion;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(0, -10);
  ctx.lineTo(10, 0);
  ctx.lineTo(0, 10);
  ctx.lineTo(-10, 0);
  ctx.closePath();
  ctx.moveTo(-5, 0);
  ctx.lineTo(0, 10 / 3);
  ctx.lineTo(5, -10 / 3);
  ctx.stroke();
  ctx.restore();
}

/**
 * Renders the completed run's unique Artwork Archive (§3.10, §8.9) onto any target canvas.
 * The paper, frame and signature remain visible even when the run has no marks.
 */
export function renderArtworkCanvas(game, targetCanvas) {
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
  if (game.dotPath.length > 1) {
    ctx.save();
    ctx.strokeStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.32;
    ctx.lineWidth = 2.5 * sx;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    game.dotPath.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x * sx, p.y * sy);
      else ctx.lineTo(p.x * sx, p.y * sy);
    });
    ctx.stroke();
    ctx.restore();
  } else if (game.dotPath.length === 1) {
    const [point] = game.dotPath;
    ctx.save();
    ctx.fillStyle = PALETTE.pencil;
    ctx.globalAlpha = 0.32;
    ctx.beginPath();
    ctx.arc(point.x * sx, point.y * sy, 1.25 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layer 2: 1D ink line strokes + colored tip bead
  for (const st of game.lineStrokes) {
    ctx.save();
    ctx.strokeStyle = PALETTE.ink;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 6 * sx;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(st.x1 * sx, st.y1 * sy);
    ctx.lineTo(st.x2 * sx, st.y2 * sy);
    ctx.stroke();

    ctx.fillStyle = getElementHex(st.color || 'ink');
    ctx.beginPath();
    ctx.arc(st.x2 * sx, st.y2 * sy, 5 * sx, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layer 3: 2D collected colored paper faces with papercut drop shadow
  const faces = archiveFaces(game);
  for (const f of faces) {
    const pts = f.points?.length >= 3 ? f.points : f.outline?.map(([x, y]) => ({ x, y })) || [];
    if (pts.length < 3) continue;
    const uncolored = f.elementColor === 'none';
    ctx.save();
    if (!uncolored) {
      // Papercut shadow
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
      ctx.globalAlpha = 0.42;
    }
    ctx.beginPath();
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x * sx, p.y * sy);
      else ctx.lineTo(p.x * sx, p.y * sy);
    });
    ctx.closePath();
    if (!uncolored) ctx.fill();

    // `none` faces are a pencil outline only: no fill, no shadow, no ink border (§3.7.2, §3.10).
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = uncolored ? PALETTE.pencil : PALETTE.ink;
    ctx.lineWidth = (uncolored ? 1.6 : 2.2) * sx;
    ctx.stroke();
    ctx.restore();
  }
  for (const f of faces) {
    if (f.purified === true) drawPurifiedStamp(ctx, f, sx, sy);
  }

  // Layer 4: 3D origami silhouette
  if (game.origamiSilhouette && game.origamiSilhouette.length >= 4) {
    ctx.save();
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

  // Vermilion stamp dot + signature (§3.10)
  ctx.save();
  ctx.fillStyle = PALETTE.vermilion;
  ctx.beginPath();
  ctx.arc(w - 52 * sx, h - 54 * sy, 10 * sx, 0, Math.PI * 2);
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

  // Inner gallery frame border
  ctx.strokeStyle = 'rgba(20, 20, 20, 0.25)';
  ctx.lineWidth = Math.max(1, 2 * sx);
  ctx.strokeRect(14 * sx, 14 * sy, w - 28 * sx, h - 28 * sy);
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

export function showResultScreen(game, won) {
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

  const previewCanvas = document.getElementById('archive-canvas');
  renderArtworkCanvas(game, previewCanvas);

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
