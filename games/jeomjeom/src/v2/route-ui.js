// Route mode screens: the map between rooms, the relic offer, and the few marks route mode adds to the
// playfield. Canvas2D in the game's 1280 × 720 design space. Every word comes from copy.js.
// Node icons are the six symbols of the route-board wireframe (docs/design/node-dungeon), drawn as paths.
import { COPY } from './copy.js';
import { COURSE } from './route.js';

const R = COPY.route;
const ivory = '#f9f2dc', dim = '#9eb1d3', line = '#99add2', panel = '#17253a', deep = '#101827', blue = '#3159fc';

// fill, edge, label: a kind is told by its icon and words as well, never by these alone
const KIND_STYLE = {
  damaged: ['#27324a', '#9eb1d3', '#c9d6f2'],
  corrupt: ['#3d2c35', '#ffac89', '#ffbeaa'],
  cache: ['#3a3524', '#ffca48', '#ffe19a'],
  popup: ['#2f2a45', '#b9a2f5', '#d6c8ff'],
  save: ['#203a42', '#81c9bc', '#a2f1d9'],
  locked: ['#2a2f3d', '#ebdbb8', '#f5e4b5'],
};

// 32 × 32 line icons
const ICONS = {
  damaged: 'M7 4h12l6 6v18H7zM19 4v7h6m-10 2-4 6h6l-2 5',
  corrupt: 'M16 4 29 27H3zM16 12v7m0 4v1',
  cache: 'M4 11h24v15H4zm7 0V6h10v5M4 17h24m-15 0v4h6v-4',
  popup: 'M4 6h24v20H4zm0 5h24m-14 5a2.5 2.5 0 1 1 3.1 2.4c-1 .4-1.1 1.1-1.1 1.8m0 2.7v.5',
  save: 'M6 4h17l4 4v20H6zm5 0v9h10V4m-10 24v-9h11v9m-4-24v5',
  locked: 'M4 4h13l5 5v4M4 4v24h7M17 4v6h5m-9 8h15v10H13zm3 0v-3a4.5 4.5 0 0 1 9 0v3m-4.5 4v3',
  tracing: 'M7 4h13l6 6v18H7zM20 4v6h6M11 21q1-7 5-7t5 7',
  ruler: 'M4 21 21 4l7 7L11 28zM9 17l3 3m1-7 2 2m2-6 3 3m1-7 2 2',
  flap: 'M4 8h14l10 8-10 8H4zM18 8v16M9 13v6',
  cartridge: 'M10 4h12v6l4 5v13H6V15l4-5zM10 10h12M12 18h8v6h-8z',
  clip: 'M12 10v11a4 4 0 0 0 8 0V9a7 7 0 0 0-14 0v13a10 10 0 0 0 20 0V12',
};
const paths = new Map();
function icon(c, id, x, y, size, color, width = 2.2) {
  if (!paths.has(id)) paths.set(id, new Path2D(ICONS[id]));
  c.save();
  c.translate(x, y);
  c.scale(size / 32, size / 32);
  c.lineWidth = width;
  c.lineJoin = c.lineCap = 'round';
  c.strokeStyle = color;
  c.stroke(paths.get(id));
  c.restore();
}

function box(c, x, y, w, h, fill, r = 0, edge = null, width = 2) {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  if (fill) { c.fillStyle = fill; c.fill(); }
  if (edge) { c.strokeStyle = edge; c.lineWidth = width; c.stroke(); }
}
function text(c, msg, x, y, size, color = ivory, weight = 600, align = 'left', limit = 1100) {
  c.font = `${weight} ${size}px system-ui, sans-serif`;
  c.fillStyle = color;
  c.textAlign = align;
  c.textBaseline = 'middle';
  c.fillText(msg, x, y, limit);
}
function spaced(c, msg, x, y, size, color, gap = 2) {
  c.save();
  if ('letterSpacing' in c) c.letterSpacing = `${gap}px`;
  text(c, msg, x, y, size, color, 700);
  c.restore();
}
function handles(c, x, y, w, h) {
  for (const hx of [x, x + w]) for (const hy of [y, y + h]) {
    box(c, hx - 6, hy - 6, 12, 12, blue);
    box(c, hx - 4, hy - 4, 8, 8, ivory);
  }
}

/** A node's name and what it holds, with this run's numbers filled in. */
export function nodeWords(g, id) {
  const [name, detail] = R.nodes[id], node = COURSE.nodes[id];
  return [name, typeof detail === 'function' ? detail(g.T.ROUTE[node.rest]) : detail];
}
const itemLine = (g, id) => {
  const fn = R.items[id][2];
  return fn(id === 'cartridge' ? g.T.ROUTE.ITEM.CARTRIDGE_INK : g.T.ROUTE.ITEM.CLIP_LIFE_S);
};

// ------------------------------------------------------------ map
const CARD = { x: 449, w: 413, h: 126, gap: 44 };
const MID = 308; // the height both paths leave from and come back to
const KIT = { y: 492, h: 62, relicX: [77, 305, 533], relicW: 216, itemX: [785, 1000], itemW: 203 };

const cardY = (i, n) => MID - (n * CARD.h + (n - 1) * CARD.gap) / 2 + i * (CARD.h + CARD.gap);

/**
 * Everything on the open map that can hold the selection, in keyboard order: the files first, then the
 * relics and supplies the run holds. `{ type, index, x, y, w, h }`.
 */
export function mapEntries(g) {
  const route = g.route, options = route?.map?.options ?? [];
  const list = options.map((id, i) => ({ type: 'node', index: i, id, x: CARD.x, y: cardY(i, options.length), w: CARD.w, h: CARD.h }));
  route?.relics.forEach((id, i) => list.push({ type: 'relic', index: i, id, x: KIT.relicX[i], y: KIT.y, w: KIT.relicW, h: KIT.h }));
  route?.items.forEach((id, i) => list.push({ type: 'item', index: i, id, x: KIT.itemX[i], y: KIT.y, w: KIT.itemW, h: KIT.h }));
  return list;
}

/** Which map entry a point is over, or -1. */
export function mapAt(g, x, y) {
  return mapEntries(g).findIndex(e => x >= e.x && x <= e.x + e.w && y >= e.y && y <= e.y + e.h);
}

function kitSlot(c, x, w, label, id, words, active, state) {
  box(c, x, KIT.y, w, KIT.h, id ? '#22314b' : '#1a2940', 8, active ? ivory : id ? '#5d6f92' : '#34435f', active ? 3 : 1.5);
  spaced(c, label, x + 14, KIT.y + 15, 10.5, id ? '#9eb1d3' : '#62718f', 1.5);
  if (!id) { text(c, R.map.empty, x + 14, KIT.y + 40, 15, '#62718f', 600); return; }
  icon(c, id, x + 12, KIT.y + 26, 26, active ? ivory : '#e7d5b4', 2.4);
  text(c, words[0], x + 48, KIT.y + 39, 16, ivory, 750, 'left', w - 58);
  if (state) text(c, state, x + w - 12, KIT.y + 15, 11, '#a2f1d9', 700, 'right');
  if (active) handles(c, x, KIT.y, w, KIT.h);
}

export function drawMap(c, g, { focus = 0, clock = 0, reduced = false } = {}) {
  const route = g.route, map = route?.map;
  if (!map) return;
  const entries = mapEntries(g), on = entries[focus] ?? entries[0];
  const from = COURSE.nodes[map.from], p = g.player;
  c.save();
  box(c, 0, 0, g.W, g.H, deep);
  box(c, 40, 35, 1200, 650, panel, 20, '#4b5872', 1.5);
  c.strokeStyle = '#405372';
  c.lineWidth = 1;
  c.beginPath();
  c.moveTo(40, 133); c.lineTo(1240, 133);
  c.moveTo(40, 600); c.lineTo(1240, 600);
  c.stroke();
  const forks = Object.keys(COURSE.nodes).filter(id => COURSE.nodes[id].next.length > 1);
  spaced(c, R.map.crumb(forks.indexOf(map.from) + 1, forks.length), 77, 72, 15, dim, 3);
  text(c, R.map.head(g.window.title.split('— ')[1]), 77, 106, 29, ivory, 750);
  text(c, R.map.ink(p.ink, g.T.INK_MAX), 1207, 92, 18, p.ink <= 30 ? '#ffac89' : '#e7d5b4', 750, 'right');
  text(c, R.map.shield(p.shield), 1207, 116, 14, dim, 600, 'right');

  // where the run stands, and where every path ends
  const sx = 193, ex = 1073;
  const ends = map.options.map(id => COURSE.nodes[id].next[0] ?? COURSE.end);
  c.lineWidth = 4;
  c.lineCap = 'round';
  entries.forEach((e, i) => {
    if (e.type !== 'node') return;
    const cy = e.y + e.h / 2, hot = e === on;
    c.strokeStyle = hot ? KIND_STYLE[COURSE.nodes[e.id].kind][1] : line;
    c.globalAlpha = hot ? 1 : 0.55;
    c.beginPath();
    c.moveTo(sx, MID);
    c.bezierCurveTo(sx + 140, MID, e.x - 150, cy, e.x, cy);
    c.moveTo(e.x + e.w, cy);
    c.bezierCurveTo(e.x + e.w + 110, cy, ex - 120, MID, ex, MID);
    c.stroke();
  });
  c.globalAlpha = 1;
  c.fillStyle = '#f5e4b5';
  c.beginPath(); c.arc(sx, MID, 12, 0, Math.PI * 2); c.fill();
  icon(c, from.kind, sx - 13, MID - 56, 26, '#f5e4b5');
  text(c, R.nodes[map.from][0], sx, MID + 34, 16, ivory, 700, 'center');
  const shape = g.imprintShape;
  text(c, shape ? R.map.fold(COPY.folds.names[shape]) : R.map.noFold, sx, MID + 57, 15, '#b2bfd9', 500, 'center');
  const end = COURSE.nodes[ends[0]];
  box(c, ex - 13, MID - 13, 26, 26, panel, 13, '#ebdbb8', 4);
  icon(c, end.kind, ex - 13, MID - 58, 26, '#ebdbb8');
  const [endName, endDetail] = nodeWords(g, ends[0]);
  text(c, endName, ex, MID + 34, 16, ivory, 700, 'center');
  text(c, endDetail, ex, MID + 57, 15, '#b2bfd9', 500, 'center');

  // the files
  for (const e of entries) {
    if (e.type !== 'node') continue;
    const node = COURSE.nodes[e.id], [fill, edge, tint] = KIND_STYLE[node.kind], hot = e === on;
    const [name, detail] = nodeWords(g, e.id);
    const lift = hot && !reduced ? Math.sin(clock * 5) * 1.5 : 0;
    box(c, e.x, e.y + 6, e.w, e.h, '#0c1220', 16);
    box(c, e.x, e.y + lift, e.w, e.h, fill, 16, edge, hot ? 4 : 2);
    icon(c, node.kind, e.x + 22, e.y + 20 + lift, 40, tint, 2.2);
    spaced(c, R.kinds[node.kind], e.x + 80, e.y + 30 + lift, 14, tint, 2.5);
    text(c, name, e.x + 80, e.y + 63 + lift, 28, ivory, 800, 'left', e.w - 96);
    text(c, detail, e.x + 80, e.y + 97 + lift, 18, ivory, 500, 'left', e.w - 96);
    if (hot) handles(c, e.x, e.y + lift, e.w, e.h);
  }

  // what the run carries: three relics, two supplies
  spaced(c, R.map.kit, 77, 470, 13, dim, 3);
  KIT.relicX.forEach((x, i) => {
    const id = route.relics[i];
    kitSlot(c, x, KIT.relicW, R.map.relic, id, id && R.relics[id], on?.type === 'relic' && on.index === i);
  });
  KIT.itemX.forEach((x, i) => {
    const id = route.items[i];
    kitSlot(c, x, KIT.itemW, R.map.item, id, id && R.items[id], on?.type === 'item' && on.index === i, id && R.items[id][1]);
  });
  let about = '';
  if (on?.type === 'relic') about = `${R.relics[on.id][2]} ${R.relics[on.id][3]}   ·   ${R.map.held}`;
  else if (on?.type === 'item') {
    const how = on.id !== 'cartridge' ? R.map.auto : p.ink >= g.T.INK_MAX ? R.map.full : R.map.use;
    about = `${itemLine(g, on.id)}   ·   ${how}`;
  }
  if (about) text(c, about, 77, 578, 15, '#e7d5b4', 600, 'left', 1130);
  text(c, R.map.controls, 640, 642, 17, '#d1def5', 500, 'center');
  c.restore();
}

// ------------------------------------------------------------ relic offer
const OFFER = { y: 211, w: 338, h: 304, gap: 16 };
const offerX = (i, n) => 640 - (n * OFFER.w + (n - 1) * OFFER.gap) / 2 + i * (OFFER.w + OFFER.gap);

/** Which offered relic a point is over, or -1. */
export function rewardAt(g, x, y) {
  const ids = g.route?.offer?.ids ?? [];
  if (y < OFFER.y || y > OFFER.y + OFFER.h) return -1;
  return ids.findIndex((_, i) => x >= offerX(i, ids.length) && x <= offerX(i, ids.length) + OFFER.w);
}

export function drawReward(c, g, index = 0) {
  const offer = g.route?.offer;
  if (!offer) return;
  const n = offer.ids.length;
  c.save();
  box(c, 0, 0, g.W, 680, '#0b0f19ec');
  text(c, R.reward.layer, 640, 76, 16, '#ffbeaa', 700, 'center');
  text(c, R.reward.title, 640, 121, 43, ivory, 900, 'center');
  text(c, R.reward.note, 640, 166, 17, '#c7cedd', 500, 'center');
  offer.ids.forEach((id, i) => {
    const x = offerX(i, n), y = OFFER.y, mid = x + OFFER.w / 2, active = i === index;
    const [name, tag, a, b] = R.relics[id];
    box(c, x, y + 6, OFFER.w, OFFER.h, '#0c0e16', 7);
    box(c, x, y, OFFER.w, OFFER.h, active ? '#fbf7ec' : '#343947', 7);
    box(c, x + 6, y + 6, OFFER.w - 12, 143, active ? '#f5e4b5' : '#262b37', 4);
    for (let px = -140; px <= 140; px += 20) for (let py = -50; py <= 50; py += 20) box(c, mid + px, y + 79 + py, 2, 2, '#10142f30');
    icon(c, id, mid - 45, y + 34, 90, active ? '#191d29' : '#f5e4b5', 1.9);
    text(c, `0${i + 1}`, x + 28, y + 26, 14, active ? '#191d29' : '#f5e4b5', 800, 'center');
    text(c, tag.toUpperCase(), mid, y + 171, 13, active ? '#224cd1' : '#f5e4b5', 850, 'center');
    text(c, name, mid, y + 203, 28, active ? '#191d29' : '#fbf7ec', 850, 'center');
    text(c, a, mid, y + 247, 17, active ? '#191d29' : '#fbf7ec', 550, 'center', OFFER.w - 24);
    text(c, b, mid, y + 270, 17, active ? '#191d29' : '#fbf7ec', 550, 'center', OFFER.w - 24);
    if (active) handles(c, x, y, OFFER.w, OFFER.h);
  });
  text(c, R.reward.controls, 640, 578, 19, ivory, 700, 'center');
  c.restore();
}

// ------------------------------------------------------------ in a room
/** On the board, under the live targets: the Cutting Ruler's wall while it stands. */
export function drawRouteBoard(c, cam, g, clock = 0, reduced = false) {
  const wall = g.route?.wall;
  if (!wall) return;
  c.save();
  c.beginPath();
  wall.poly.forEach((q, i) => {
    const s = cam.project(q.x, q.y, 0);
    if (i) c.lineTo(s.x, s.y); else c.moveTo(s.x, s.y);
  });
  c.closePath();
  c.fillStyle = 'rgba(246, 232, 200, 0.42)';
  c.fill('evenodd');
  c.setLineDash([9, 6]);
  c.lineDashOffset = reduced ? 0 : -clock * 12;
  c.lineWidth = 2.5;
  c.strokeStyle = '#734F36';
  c.stroke();
  c.setLineDash([]);
  const m = cam.project(wall.x, wall.y, 0);
  icon(c, 'ruler', m.x - 11, m.y - 11, 22, '#734F36', 2.6);
  c.restore();
}

// The right rail under the swatches: three relic cells, two supply cells.
const RAIL = { x: 1247, w: 26, relicY: [468, 498, 528], itemY: [572, 602] };

/** Outside the board: which file this is, and what the run carries. */
export function drawRouteHud(c, g) {
  const route = g.route;
  if (!route?.at) return;
  const node = COURSE.nodes[route.at], a = g.arena;
  const [, edge, tint] = KIND_STYLE[node.kind];
  // A room with no door says how far along it is: the count is the only way out.
  const count = route.count ? `     ${R.count(Math.min(route.count.done, route.count.goal), route.count.goal)}` : '';
  const words = R.notice.room(R.kinds[node.kind], R.nodes[route.at][0].toUpperCase()) + count;
  c.save();
  c.font = '700 12px system-ui, sans-serif';
  const w = Math.ceil(c.measureText(words).width) + 44;
  box(c, a.x + 10, a.y + 10, w, 26, '#101827e0', 4, edge, 1.5);
  icon(c, node.kind, a.x + 16, a.y + 14, 18, tint, 2.6);
  text(c, words, a.x + 40, a.y + 24, 12, tint, 700);
  const cell = (y, id, ready) => {
    box(c, RAIL.x, y, RAIL.w, RAIL.w, id ? '#22314b' : '#262933', 4, id ? (ready ? '#ffca48' : '#5d6f92') : '#3a3e4b', 1.5);
    if (id) icon(c, id, RAIL.x + 3, y + 3, 20, ready ? '#ffe19a' : '#8f9bb3', 2.8);
  };
  // A once-a-fight relic dims after it has answered; the ruler is lit while its wall stands.
  const ready = { tracing: route.charge.tracing, flap: route.charge.flap, ruler: !!route.wall };
  RAIL.relicY.forEach((y, i) => cell(y, route.relics[i], ready[route.relics[i]]));
  box(c, RAIL.x + 3, 562, RAIL.w - 6, 1, '#505563');
  RAIL.itemY.forEach((y, i) => cell(y, route.items[i], true));
  c.restore();
}

/** A room's own line for the header, or null when the program's line stands. */
export function roomHint(g) {
  return (g.route?.room && R.hints[g.route.room]) || null;
}

/** The names of what the run carries, for the pause card and the result. */
export function kitNames(g) {
  const route = g.route;
  return route ? [...route.relics.map(id => R.relics[id][0]), ...route.items.map(id => R.items[id][0])] : [];
}

/** The files the run chose at its forks, in order, by name (the programs between them are the same in every run). */
export function pathNames(g) {
  const chosen = new Set(Object.values(COURSE.nodes).filter(node => node.next.length > 1).flatMap(node => node.next));
  return (g.route?.path ?? []).filter(id => chosen.has(id)).map(id => R.nodes[id][0]);
}
