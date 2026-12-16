// Editor surround. All measurements are in the game's 1280 × 720 design space.
// The rails sit outside the collision rectangle, including at maximum camera tilt.
import { foldSlot } from './fold-art.js';
import { COPY } from './copy.js';
import { WINDOW_ORDER } from './windows.js';
import { drawFoldedPaper } from './paper-imprint.js';
import { LEVELS } from './difficulty.js';
import { roomHint } from './route-ui.js';

const S = COPY.studio;
const ink = '#191c24',
  panel = '#2c2f39',
  white = '#faf8ef',
  grey = '#c0c6d3';
const blue = '#305bfa',
  orange = '#ff552f',
  gold = '#ffca48';
const accents = ['#91b7ff', '#ff9271', '#74e4c6'];
const colors = [ink, '#707787', white, '#ffbec2', orange, gold, '#bded70', '#46dcb0', '#75cbfa', blue, '#9861ef'];
export const imprintSlot = { x: 432, y: 49 };

function box(c, x, y, w, h, color) {
  c.fillStyle = color;
  c.fillRect(x, y, w, h);
}
function dot(c, x, y, r, color) {
  c.fillStyle = color;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
}
function label(c, text, x, y, color = white, size = 13, weight = 600, align = 'left') {
  c.fillStyle = color;
  c.font = weight + ' ' + size + 'px system-ui, sans-serif';
  c.textBaseline = 'middle';
  c.textAlign = align;
  c.fillText(text, x, y);
}
function path(c, d, fill, stroke, width = 1.6) {
  const p = new Path2D(d);
  if (fill) {
    c.fillStyle = fill;
    c.fill(p);
  }
  if (stroke) {
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke(p);
  }
}
const icons = [
  'M3 2L17 12L11 13L15 20L11 22L7 14L3 18Z',
  'M10 16C-1 15 0 4 11 4C24 4 23 17 11 16Q4 15 7 19Q10 22 12 18L16 22',
  'M4 8V4H20V8M12 4V20M8 20H16',
  'M9 13Q12 6 21 2Q18 11 12 15ZM9 13Q4 12 3 21Q13 20 12 15',
  'M2 7L12 2L22 7V17L12 22L2 17ZM2 7L12 12L22 7M12 12V22',
  'M3 21L6 9L16 5L20 9L15 19ZM3 21L10 14M10 13A2 2 0 1 0 14 13A2 2 0 1 0 10 13',
  'M3 15L14 3L21 10L11 21H9ZM8 10L16 16M10 21H22',
  'M3 4H21V20H3Z',
  'M12 3A9 9 0 1 0 12 21A9 9 0 1 0 12 3',
  'M2 8L12 3L22 8L12 13ZM2 12L12 17L22 12M2 16L12 21L22 16',
  'M10 3A7 7 0 1 0 10 17A7 7 0 1 0 10 3M15 15L22 22',
];
function icon(c, i, x, y, color) {
  c.save();
  c.translate(x - 9, y - 9);
  c.scale(0.75, 0.75);
  c.lineJoin = c.lineCap = 'round';
  path(c, icons[i], null, color, 2);
  c.restore();
}

// The last 310 px of the tool row are outside the play field.
const silhouette = {
  triangle: 'M-14 -3L14 -10L5 10L-2 4L-7 8L-7 1L9 -7L-9 -1Z',
  square: 'M-13 -6L-5 -10L4 -6L13 -10V6L4 10L-5 6L-13 10Z',
  poly: 'M-15 -7L-3 0L-8 -10L3 -2L10 -9L15 -5L10 -6L5 4L-1 10L-2 6Z',
};
function foldHint(c, g, preview) {
  const words = COPY.folds;
  const first = !g.stats.folds && !g.foldTimer && !g.fold;
  const learned = g.stats.folds === 1 && g.fold && g.fold.age < 3;
  if (!preview && !first && !learned) return false;
  const shape = preview || (learned ? g.fold.shape : 'square');
  const text = preview ? words.forecast[shape] : learned ? words.folded[shape] : words.lesson;
  const color = preview ? '#ffce65' : learned ? '#74e4c6' : white;
  c.save();
  c.font = '700 14px system-ui, sans-serif';
  const w = Math.min(308, Math.ceil(c.measureText(text).width) + 56);
  box(c, 1240 - w, 35, w, 27, ink);
  c.translate(1262 - w, 48);
  path(c, silhouette[shape], color);
  if (shape === 'square') path(c, 'M-5 -9V6M4 -6V9', null, ink, 1.5);
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(text, 21, 1, w - 52);
  c.restore();
  return true;
}

export function surround(c, g, ready, cam, preview = null) {
  c.save();
  const i = WINDOW_ORDER.indexOf(g.windowName),
    accent = ready ? gold : accents[i];
  const a = g.arena,
    p = cam.project(g.player.x, g.player.y);
  box(c, 0, 0, g.W, g.H, panel);
  box(c, 0, 0, g.W, 32, ink);
  dot(c, 20, 16, 9, orange);
  dot(c, 22, 14, 3, ink);
  label(c, COPY.title.name, 38, 16, white, 14, 900);
  let x = 144;
  for (const m of COPY.menus[g.windowName]) {
    label(c, m, x, 16, grey, 13, 500);
    x += c.measureText(m).width + 22;
  }
  S.tabs.forEach((name, j) => {
    const left = 471 + j * 160,
      active = !ready && i === j;
    box(c, left, 1, 158, 31, active ? panel : '#232630');
    if (active) box(c, left, 0, 158, 2, accent);
    icon(c, j + 2, left + 19, 16, accents[j]);
    label(c, name, left + 36, 16, active ? white : grey);
    if (active) dot(c, left + 144, 16, 3, accent);
  });
  label(c, ready ? S.title : g.window.dimension, 1060, 16, accent, 14, 800);
  if (!ready) label(c, COPY.title.keys, 1256, 16, grey, 13, 500, 'right');
  icon(c, 1, 21, 48, accent);
  label(c, S.mode, 41, 49, white);
  label(c, ready ? S.sheet : S.tools[i], 117, 49, accent);
  if (i && !ready) foldSlot(c, g);
  else label(c, ready ? S.size : S.settings[i], 210, 49, grey);
  if (!ready && i === 2 && g.paperImprint) {
    drawFoldedPaper(c, g.paperImprint, imprintSlot.x, imprintSlot.y, 20, 0.8);
    label(c, COPY.paper.layer, 450, 49, white);
  }
  if (!ready && g.boss && g.boss.hp <= g.WT.PHASE_TWO_HP) {
    const b = g.boss, words = COPY.hud;
    const hint = b.evade ? words.evading : b.locked ? words.lock : b.exposed ? words.exposed :
      b.recovery > 0 ? words.recovery : words.dodgeReady;
    label(c, hint, 1238, 49, b.evade ? '#ffab82' : '#74e4c6', 14, 700, 'right');
  } else if (ready || i !== 1 || !foldHint(c, g, preview)) {
    label(c, ready ? S.rgb : roomHint(g) ?? g.window.hint, 1238, 49, white, 14, 650, 'right');
  }
  box(c, a.x, 64, a.w, 12, '#1d2028');
  for (let n = 0; n < a.w; n += 10) box(c, a.x + n, 76 - (n % 100 ? 4 : 10), 1, n % 100 ? 4 : 10, '#777d89');
  if (!ready) {
    box(c, Math.round(p.x) - 1, 64, 3, 12, accent);
    box(c, 35, Math.round(p.y) - 1, 5, 3, accent);
  }
  icons.forEach((_, j) => {
    const y = 99 + j * 36 + (j > 4 ? 14 : 0);
    const active = j === 1;
    if (active) box(c, 5, y - 15, 30, 30, accent);
    icon(c, j, 20, y, active ? ink : j === i + 2 ? accent : grey);
  });
  box(c, 8, 279, 24, 1, '#505563');
  box(c, 14, 635, 19, 19, white);
  box(c, 7, 628, 19, 19, ink);
  dot(c, 1260, 102, 13, white);
  dot(c, 1260, 102, 11, i === 2 && !ready ? panel : ink);
  for (const [j, color] of colors.entries()) box(c, 1250, 135 + j * 24, 20, 22, color);
  icon(c, 9, 1260, 434, grey);
  box(c, 0, 680, g.W, 40, ink);
  if (ready) {
    label(c, S.zoom, 40, 700, white);
    label(c, COPY.title.keys, 120, 700, grey);
    label(c, S.size, 1240, 700, grey, 13, 600, 'right');
  }
  c.restore();
}

function handle(c, x, y) {
  box(c, x - 5, y - 5, 10, 10, blue);
  box(c, x - 3.5, y - 3.5, 7, 7, white);
}

// A continuous ink path passes behind the paint disk and in front of the mesh.
function poster(c, t) {
  c.save();
  c.translate(949, 342);
  c.lineJoin = 'round';
  const bob = Math.sin(t * 1.6) * 7;
  path(c, 'M-240 70C-330 -134 60 -298 230 -135C310 -55 160 80 48 110', null, ink, 5);
  dot(c, -45, -48, 146, orange);
  c.save();
  c.translate(-112, -55 + bob);
  c.rotate(-0.19);
  c.font = 'bold 238px Georgia,serif';
  c.fillStyle = ink;
  c.textAlign = 'center';
  c.fillText('T', 0, 78);
  c.restore();
  c.save();
  c.translate(65, bob);
  path(c, 'M-128 -33L0 -101L128 -33L0 33Z', '#90bcff', ink, 3);
  path(c, 'M-128 -33L0 33V179L-128 111Z', blue, ink, 3);
  path(c, 'M128 -33L0 33V179L128 111Z', '#172b97', ink, 3);
  for (let j = 1; j < 4; j++) {
    const x = j * 32,
      y = j * 16.5;
    path(
      c,
      'M' + (-128 + x) + ' ' + (-33 + y) + 'l128 -67 M' + (128 - x) + ' ' + (-33 + y) + 'l-128 -67',
      null,
      '#1f378f',
      1,
    );
    path(
      c,
      'M-128 ' +
        (-33 + j * 36.5) +
        'l128 66 128 -66 M' +
        x +
        ' ' +
        (33 - y) +
        'v146 M' +
        -x +
        ' ' +
        (33 - y) +
        'v146',
      null,
      '#ffffff66',
      1,
    );
  }
  c.restore();
  const loop = 'M-240 70C-190 227 241 94 224 -14C212 -91 41 -10 -28 74C-113 178 -33 235 86 212';
  path(c, loop, null, white, 12);
  path(c, loop, null, ink, 5);
  dot(c, 86, 212, 14, ink);
  dot(c, 90, 210, 5, orange);
  path(c, 'M-293 -112L-187 8L-255 -6L-235 58L-267 68L-284 4L-329 46Z', gold, ink, 5);
  c.translate(190, -148 + bob);
  c.rotate(t * 0.22);
  for (let j = 0; j < 6; j++) {
    box(c, -8, -52, 16, 104, gold);
    c.rotate(Math.PI / 6);
  }
  c.restore();
}

// The three difficulty chips on the title, in the 1280 × 720 design space.
export const CHIP = { x: 107, y: 633, w: 112, h: 30, gap: 8 };
const chipX = (i) => CHIP.x + i * (CHIP.w + CHIP.gap);

/** Which difficulty chip a point on the title is over, or -1. */
export function levelAt(x, y) {
  if (y < CHIP.y || y > CHIP.y + CHIP.h) return -1;
  return LEVELS.findIndex((_, i) => x >= chipX(i) && x <= chipX(i) + CHIP.w);
}

function levelChips(c, level) {
  const D = COPY.difficulty;
  LEVELS.forEach((name, i) => {
    const x = chipX(i), on = name === level;
    box(c, x, CHIP.y, CHIP.w, CHIP.h, on ? blue : '#f7f4eb');
    c.strokeStyle = on ? blue : ink;
    c.lineWidth = 1.5;
    c.strokeRect(x + 0.75, CHIP.y + 0.75, CHIP.w - 1.5, CHIP.h - 1.5);
    label(c, String(i + 1), x + 12, CHIP.y + CHIP.h / 2 + 1, on ? '#c9d6ff' : '#707787', 13, 700);
    label(c, D.names[name], x + CHIP.w / 2 + 8, CHIP.y + CHIP.h / 2 + 1, on ? white : ink, 14, 800, 'center');
  });
  const after = chipX(LEVELS.length) + 6;
  label(c, D.notes[level], after, CHIP.y + CHIP.h / 2 + 1, '#40444d', 14, 600);
  label(c, D.pick, 1169, CHIP.y + CHIP.h / 2 + 1, '#707787', 13, 500, 'right');
}

// Route mode is chosen beside the start button. Off, the title is the default run's, word for word.
export const ROUTE_CHIP = { x: 474, y: 569, w: 232, h: 44 };

/** Is a point on the title over the route chip? */
export function routeChipAt(x, y) {
  return x >= ROUTE_CHIP.x && x <= ROUTE_CHIP.x + ROUTE_CHIP.w && y >= ROUTE_CHIP.y && y <= ROUTE_CHIP.y + ROUTE_CHIP.h;
}

function routeChip(c, on) {
  const R = COPY.route.title, { x, y, w, h } = ROUTE_CHIP, mid = y + h / 2 + 1;
  box(c, x, y, w, h, on ? blue : '#f7f4eb');
  c.strokeStyle = on ? blue : ink;
  c.lineWidth = 1.5;
  c.strokeRect(x + 0.75, y + 0.75, w - 1.5, h - 1.5);
  label(c, R.key, x + 14, mid, on ? '#c9d6ff' : '#707787', 13, 700);
  c.save();
  c.translate(x, y);
  path(c, 'M38 22h10q5 0 7-5l3-7q2-4 7-4h3M48 22q5 0 7 5l3 7q2 4 7 4h3', null, on ? white : ink, 2);
  c.restore();
  label(c, R.chip, x + 84, mid, on ? white : ink, 14, 800);
  label(c, on ? R.on : R.off, x + w - 14, mid, on ? gold : '#707787', 14, 800, 'right');
}

export function cover(c, clock, view, demo) {
  const T = COPY.title, { best = 0, stamps = [], level, life, route = false } = view;
  c.save();
  box(c, 40, 76, 1200, 604, '#f7f4eb');
  for (let y = 94; y < 680; y += 24) for (let x = 57; x < 1240; x += 24) box(c, x, y, 1.5, 1.5, '#d6d2c8');
  poster(c, clock);
  label(c, route ? COPY.route.title.route : T.route, 109, 161, blue, 15, 750);
  c.strokeStyle = blue;
  c.lineWidth = 1.5;
  c.strokeRect(107, 198, 490, 104);
  for (const x of [107, 352, 597]) for (const y of [198, 302]) handle(c, x, y);
  c.fillStyle = ink;
  c.font = '1000 93px system-ui,sans-serif';
  c.textBaseline = 'alphabetic';
  c.fillText(T.name, 117, 283, 470);
  label(c, T.tagline, 108, 342, ink, 20, 800);
  T.controls.forEach((line, j) => label(c, j ? line : `${line} ${T.life(life)}`, 109, 384 + j * 25, '#40444d', 15, 500));
  if (route) label(c, COPY.route.title.note, 109, 434, blue, 15, 650);
  demo(283, 490);
  box(c, 112, 569, 347, 54, ink);
  box(c, 107, 564, 347, 54, blue);
  label(c, T.start, 129, 591, white, 18, 750);
  path(c, 'M403 591H428M419 582L428 591L419 600', null, white, 2.5);
  levelChips(c, level);
  routeChip(c, route);
  // Records belong to the chosen difficulty: its best score, and how many of the three stamps it holds.
  const record = [best > 0 && (route ? COPY.route.title.best : T.best)(best), stamps.length > 0 && COPY.difficulty.stamps(stamps.length, 3)].filter(Boolean);
  if (record.length) label(c, record.join('   ·   '), 1169, 603, ink, 15, 800, 'right');
  c.restore();
}
