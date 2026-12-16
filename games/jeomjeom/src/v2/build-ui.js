import { alliesOn, finishes, finishOf } from './folds.js';
import { paint, swatch, texture } from './fold-art.js';
import { foldImage } from './fold-assets.js';
import { COPY } from './copy.js';
import { stencilView } from './stencil.js';
import { kitNames } from './route-ui.js';
const B = COPY.build;
const ivory = '#fbf7ec',
  dark = '#191d29',
  mint = '#73ebc0',
  blue = '#87baff';
const cardX = (i) => 116 + 354 * i,
  cardY = 211,
  w = 338,
  h = 304;
export function cardAt(x, y) {
  if (y < cardY || y > cardY + h) return -1;
  return [0, 1, 2].findIndex((i) => x >= cardX(i) && x <= cardX(i) + w);
}

function box(c, x, y, w, h, color, r = 0) {
  c.fillStyle = color;
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  c.fill();
}
function text(c, msg, x, y, size, color = ivory, weight = 700, align = 'center', limit = 1100) {
  c.font = weight + ' ' + size + 'px system-ui,sans-serif';
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(msg, x, y, limit);
}

export function vitals(c, g) {
  c.save();
  const p = g.player,
    v = g.T.VITALS;
  const hp = p.ink <= 30 ? '#ff8464' : mint;
  const rows = [
    [B.health, p.ink, g.T.INK_MAX, hp],
    [B.shield, p.shield, p.shieldCap, blue],
  ];
  rows.forEach(([name, value, max, color], i) => {
    const y = 691 + i * 18;
    text(c, name, 16, y, 12, color, 800, 'left');
    box(c, 76, y - 4, 100, 8, '#414753', 3);
    if (value) box(c, 76, y - 4, (100 * value) / max, 8, color, 3);
    text(c, value + '/' + max, 184, y, 13, ivory, 700, 'left');
  });
  text(c, '+', 272, 691, 15, mint);
  for (let i = 0; i < v.HEAL_EVERY; i++) box(c, 255 + i * 12, 705, 9, 7, i < g.refill ? mint : '#494e59', 2);
  c.restore();
}

const slotColor = [blue, '#ff9b80', mint];
const pathCache = new Map();
const toolPath = id => {
  if (!pathCache.has(id)) pathCache.set(id, new Path2D(icons[id]));
  return pathCache.get(id);
};

// Read-only view of the run's tools. The phase index is stable, even in QA starts.
export function toolSlots(g) {
  return B.slots.map((label, stage) => {
    const id = g.picks.find(p => p.stage === stage)?.id ?? null;
    const meter = id === 'purification' ? { kind: 'pips', value: g.refill, max: g.T.VITALS.HEAL_EVERY } :
      id === 'reverberation' ? { kind: 'bar', value: 1 - Math.min(1, g.reverbCd / g.T.AUGMENT.FREEZE_CD), max: 1 } :
      id === 'stencil' && g.windowName === 'paint' ? { kind: 'pips', value: stencilView(g)?.state === 'ready' ? 1 : 0, max: 1 } : null;
    return { id, label, stage, meter, spent: id === 'restore' && !g.reserve };
  });
}

function slotStrip(c, g, x, y, { selection = null, equipped = null } = {}) {
  text(c, selection ? B.preview : B.installed, x, y + 12, 11, '#c2ceda', 800, 'left', 85);
  for (const s of toolSlots(g)) {
    const sx = x + 92 + s.stage * 94, accent = slotColor[s.stage];
    const candidate = !s.id && s.stage === g.windowIndex ? selection : null;
    const id = s.id ?? candidate;
    const hot = !!s.id && equipped === s.id;
    box(c, sx, y, 90, 24, hot ? '#356055' : candidate ? '#263548' : '#181b24', 3);
    box(c, sx, y + 2, 2, 20, s.id || candidate ? accent : '#495260', 1);
    if (id) {
      c.save();
      c.translate(sx + 12, y + 12);
      c.scale(0.105, 0.105);
      c.lineWidth = 12;
      c.lineJoin = 'round';
      c.lineCap = 'round';
      c.strokeStyle = s.spent ? '#a4aaba' : accent;
      c.stroke(toolPath(id));
      c.restore();
      text(c, B.cards[id][0], sx + 22, y + (s.meter ? 9 : 12), 11,
        s.spent ? '#a4aaba' : ivory, 750, 'left', 65);
    } else {
      text(c, s.label, sx + 8, y + 8, 9, '#9caec0', 800, 'left');
      text(c, B.unfilled, sx + 8, y + 17, 9, '#838e9f', 600, 'left');
    }
    if (s.meter?.kind === 'pips') {
      for (let i = 0; i < s.meter.max; i++)
        box(c, sx + 22 + i * 10, y + 16, 7, 3, i < s.meter.value ? accent : '#536274', 1);
    } else if (s.meter?.kind === 'bar') {
      box(c, sx + 22, y + 16, 46, 3, '#536274', 1);
      if (s.meter.value > 0) box(c, sx + 22, y + 16, 46 * s.meter.value, 3, accent, 1);
    }
    if (hot) {
      // The editor's cursor is a cosmetic gesture after the player's confirmation.
      c.beginPath();
      c.moveTo(sx + 72, y + 14); c.lineTo(sx + 72, y + 30); c.lineTo(sx + 77, y + 25);
      c.lineTo(sx + 83, y + 25); c.closePath();
      c.fillStyle = ivory; c.strokeStyle = dark; c.lineWidth = 1.5; c.fill(); c.stroke();
    }
  }
}

export function loadout(c, g, equipped = null) {
  c.save();
  slotStrip(c, g, 548, 37, { equipped });
  c.restore();
}

const icons = {
  margin: 'M0 -44L38 -28V0Q33 28 0 44Q-33 28 -38 0V-28Z M-16 -3L-4 11L18 -14',
  fortress: 'M-39 36V-34H-21V-15H-8V-34H8V-15H21V-34H39V36Z M-10 35V10A10 10 0 0 1 10 10V35',
  precision: 'M-40 0A40 40 0 1 0 40 0A40 40 0 1 0 -40 0 M0 -48V-17M0 48V17M-48 0H-17M48 0H17M-3 0H3',
  velocity: 'M-40 -32L-8 0L-40 32M-14 -32L18 0L-14 32M12 -32L44 0L12 32',
  long_memory: 'M-1 0C-63 -85 -63 85 -1 0C61 -85 61 85 -1 0Z',
  double_stroke: 'M-38 34L-9 -34H12L-17 34ZM2 34L31 -34H52L23 34Z',
  magnetism: 'M-37 -34V4A37 37 0 0 0 37 4V-34H14V4A14 14 0 0 1 -14 4V-34Z M-37 -13H-14M14 -13H37',
  purification: 'M0 -46Q3 -4 38 0Q3 5 0 46Q-5 6 -38 0Q-5 -5 0 -46ZM34 -38V-22M26 -30H42',
  stencil: 'M-42 -20V-40H-23 M23 -40H42V-20 M42 20V40H23 M-23 40H-42V20 M-13 -14H13V14H-13Z',
  reverberation: 'M-29 -35Q-59 0 -29 35M-14 -21Q-32 0 -14 21M29 -35Q59 0 29 35M14 -21Q32 0 14 21M0 -6V6',
  paper_wings: 'M-50 -12L47 -40L16 41L-3 13L47 -40L-21 2L-17 29L-3 13',
  architect: 'M0 -42L38 -21V22L0 43L-38 22V-21ZM-38 -21L0 0L38 -21M0 0V43',
  restore: 'M-12 -40H12V-12H40V12H12V40H-12V12H-40V-12H-12Z',
};
function card(c, id, i, active) {
  const x = cardX(i),
    y = cardY,
    mid = x + w / 2;
  const [name, tag, line1, line2] = B.cards[id];
  const finish = finishes[id];
  const color = ['#98bcff', '#ff876a', '#7ee9bf'][i];
  box(c, x, y + 6, w, h, '#0c0e16', 7);
  box(c, x, y, w, h, active ? ivory : '#343947', 7);
  box(c, x + 6, y + 6, w - 12, 143, finish ? paint[finish][active ? 1 : 2] : active ? color : '#262b37', 4);
  if (finish) {
    // The card wears the sheet its folds will be made of. An unselected card is the same sheet in shade.
    c.beginPath();
    c.roundRect(x + 6, y + 6, w - 12, 143, 4);
    texture(c, x + 6, y + 6, w - 12, w - 12, finish, 4);
    if (!active) box(c, x + 6, y + 6, w - 12, 143, '#14182678', 4);
  }
  c.save();
  c.translate(mid, y + 79);
  if (!finish) for (let a = -140; a <= 140; a += 20) for (let b = -50; b <= 50; b += 20) box(c, a, b, 2, 2, '#10142f30');
  c.lineJoin = c.lineCap = 'round';
  if (finish) {
    // Keep the icon legible on any sheet: a pale edge under the dark stroke (or the reverse in shade).
    c.lineWidth = 10;
    c.strokeStyle = active ? '#fffdf4cc' : '#0c0e16cc';
    c.stroke(toolPath(id));
  }
  c.lineWidth = 5;
  c.strokeStyle = finish ? (active ? dark : ivory) : active ? dark : color;
  c.stroke(toolPath(id));
  c.restore();
  if (finish) box(c, x + 12, y + 14, 32, 24, active ? '#fffdf4d9' : '#0c0e16d9', 3);
  text(c, '0' + (i + 1), x + 28, y + 26, 14, finish ? (active ? dark : ivory) : active ? dark : color, 800);
  const tape = foldImage('tape');
  if (tape) {
    // Decoration only: a strip of tape holding the card to the desk.
    c.save();
    c.translate(mid, y - 1);
    c.rotate([-0.05, 0.03, -0.02][i]);
    c.globalAlpha = active ? 1 : 0.8;
    c.drawImage(tape, -56, -13, 112, 26);
    c.restore();
  }
  if (active) {
    for (const ax of [x, x + w])
      for (const ay of [y, y + h]) {
        box(c, ax - 6, ay - 6, 12, 12, '#3159fc');
        box(c, ax - 4, ay - 4, 8, 8, ivory);
      }
  }
  if (finish) {
    const [material, effect] = COPY.folds.finish[finish];
    const fg = active ? dark : ivory;
    text(c, name, mid, y + 173, 24, fg, 850);
    text(c, line1 + ' ' + line2, mid, y + 203, 15, fg, 550, 'center', 312);
    box(c, x+12, y+223, w-24, 69, active ? '#e8e5dc' : '#272c37', 4);
    swatch(c, x+25, y+237, 28, 15, finish);
    text(c, material, x+62, y+244, 16, fg, 800, 'left');
    text(c, effect, x+25, y+272, 15, fg, 550, 'left', 288);
    return;
  }
  text(c, tag.toUpperCase(), mid, y + 171, 13, active ? '#224cd1' : color, 850);
  text(c, name, mid, y + 203, 28, active ? dark : ivory, 850);
  text(c, line1, mid, y + 247, 17, active ? dark : ivory, 550);
  text(c, line2, mid, y + 270, 17, active ? dark : ivory, 550);
}

export function drawOffer(c, g, index) {
  c.save();
  box(c, 0, 0, g.W, 680, '#0b0f19ec');
  text(c, B.layer(g.windowIndex + 1) + '   /   ' + g.window.key, 640, 76, 16, mint);
  text(c, B.title, 640, 121, 43, ivory, 900);
  text(c, g.windowIndex === 1 ? COPY.folds.line : B.note, 640, 166, 17, '#c7cedd', 500);
  g.offer.forEach((id, i) => card(c, id, i, i === index));
  slotStrip(c, g, 454, 533, { selection: g.offer[index] });
  text(c, B.controls, 640, 578, 19, ivory);
  const v = g.T.VITALS;
  const hint = g.windowIndex ? B.crossing(v.WINDOW_HEAL, v.WINDOW_SHIELD) : B.recovery(v.HEAL_EVERY, v.HEAL);
  text(c, hint, 640, 618, 16, mint, 650);
  if (g.windowIndex === 2 && g.paperImprint) text(c, COPY.folds.imprint, 640, 650, 16, blue);
  c.restore();
}

export function drawPause(c, g) {
  c.save();
  box(c, 0, 0, g.W, g.H, '#0b0f19bf');
  box(c, 230, 130, 820, 460, '#212632', 10);
  text(c, COPY.pause.head, 640, 190, 37, ivory, 900);
  const v = g.T.VITALS;
  text(
    c,
    B.recovery(v.HEAL_EVERY, v.HEAL + (g.has('purification') ? g.T.AUGMENT.HEAL_BONUS : 0)),
    640,
    242,
    18,
    mint,
  );
  text(c, B.crossing(v.WINDOW_HEAL, v.WINDOW_SHIELD), 640, 274, 16, blue);
  if (g.route && kitNames(g).length) text(c, COPY.route.pause(kitNames(g).join('   ·   ')), 640, 304, 16, '#ffe19a', 650);
  if (!g.picks.length) text(c, B.empty, 640, 392, 18, '#adb5c7');
  g.picks.forEach(({ id }, i) => {
    const [name, , a, b] = B.cards[id];
    const y = 342 + i * 60;
    text(c, name, 277, y, 18, blue, 800, 'left');
    text(c, id === 'restore' && !g.reserve ? B.spent : a + ' ' + b, 463, y, 17, ivory, 500, 'left', 540);
  });
  if (g.windowIndex) {
    box(c, 230, 491, 820, 186, '#212632', 10);
    const finish = finishOf(g);
    swatch(c, 277, 508, 28, 16, finish);
    text(c, COPY.folds.finish[finish].join('   /   '), 317, 516, 17, mint, 750, 'left');
    [...COPY.folds.details, ...(alliesOn(g) ? [COPY.folds.extra] : [])].forEach((msg, i) => text(c, msg, 277, 545 + i * 22, i === 3 ? 15 : 16, i === 3 ? blue : ivory, 500, 'left', 730));
  }
  text(c, COPY.pause.resume, 640, g.windowIndex ? 652 : 544, 18);
  c.restore();
}
