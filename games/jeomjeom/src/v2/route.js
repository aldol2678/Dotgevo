// Route mode (the "node dungeon"): an opt-in course laid over the same three windows. DOM-free.
// The default run never builds a RouteRun, so nothing in this file can change its numbers.
//
// Random streams. Enemy spawns keep drawing from CoreGame.rand and nothing here ever draws from it.
// The path and the rewards each have a seed of their own, made from the run seed alone, and every
// reward is drawn from a stream named after the node that gives it. So the same seed and the same
// choices hand out the same things, however the fights in between went.

import { mulberry32 } from '../rng.js';
import { distToSegment, pointInPolygon } from './lasso.js';
import { KINDS } from './windows.js';

function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}
/** A seed for the stream `name`, from `seed` alone. */
export const streamSeed = (seed, name) => (Math.imul((seed ^ 0x9e3779b9) >>> 0, 0x85ebca6b) ^ hash(name)) >>> 0;
const stream = (seed, name) => mulberry32(streamSeed(seed, name));

/** What the first build hands out. docs/design/node-dungeon/REWARDS.md lists the wider candidate pool. */
export const RELICS = ['tracing', 'ruler', 'flap'];
export const ITEMS = ['cartridge', 'clip'];

// The six kinds of file on the map (the symbol ids of the route-board wireframe).
export const NODE_KINDS = ['damaged', 'corrupt', 'cache', 'popup', 'save', 'locked'];

/**
 * The course. A node has a fixed id and map position, the nodes it leads to, its kind, and what it is made
 * of: `window` (a program entered by tearing), `room` (a preset played inside the current program) or
 * `rest` (no fight). Every path ends at the boss; no node is a dead end (tests/v2-route.test.mjs).
 */
export const COURSE = {
  nodes: {
    txt: { kind: 'damaged', window: 'txt', x: 0, y: 0.5, next: ['paint'] },
    paint: { kind: 'damaged', window: 'paint', x: 1, y: 0.5, next: ['storm', 'desk'], grant: 'item' },
    storm: { kind: 'corrupt', room: 'STORM', x: 2, y: 0, next: ['boss'], reward: 'relic' },
    desk: { kind: 'save', rest: 'REPAIR_INK', x: 2, y: 1, next: ['boss'] },
    boss: { kind: 'locked', window: 'viewport', x: 3, y: 0.5, next: [] },
  },
  /** The node a program belongs to when the run tears into it. */
  entry: { txt: 'txt', paint: 'paint', viewport: 'boss' },
  end: 'boss',
};

/** Up to `count` relics the run does not hold yet, in an order fixed by the seed and the node. */
export function relicOffer(rewardSeed, nodeId, owned = [], count = 3) {
  const ids = RELICS.filter(id => !owned.includes(id));
  const random = stream(rewardSeed, `relic:${nodeId}`);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids.slice(0, count);
}

/** The one supply a node hands over, fixed by the seed and the node. */
export function itemGrant(rewardSeed, nodeId) {
  return ITEMS[Math.floor(stream(rewardSeed, `item:${nodeId}`)() * ITEMS.length)];
}

function touchesPolygon(e, poly) {
  if (pointInPolygon(e.x, e.y, poly)) return true;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    if (distToSegment(e.x, e.y, poly[j].x, poly[j].y, poly[i].x, poly[i].y) <= e.r) return true;
  }
  return false;
}

/** Would `Trail.cutBy` cut here? The same segments, without changing the line. */
function wouldCut(trail, e) {
  const pts = trail.points;
  for (let i = pts.length - 3; i >= 0; i--) {
    if (distToSegment(e.x, e.y, pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y) <= e.r) return true;
  }
  return false;
}

export class RouteRun {
  constructor(game) {
    this.routeSeed = streamSeed(game.seed, 'route');
    this.rewardSeed = streamSeed(game.seed, 'reward');
    this.at = null; // node being played
    this.path = []; // every node entered, in order
    this.relics = [];
    this.items = []; // supplies, at most ROUTE.ITEM_SLOTS
    this.granted = []; // nodes that have already handed over their supply
    this.map = null; // { from, options } while the map is open
    this.offer = null; // { kind, ids, node } while a reward is on offer
    this.exit = null; // where the last door stood: the tear starts there
    this.room = null; // preset name while a room is played inside a program
    this.banked = 0; // seconds of this program played before the current room
    this.charge = { tracing: false, flap: false }; // once-a-fight relics still ready
    this.wall = null; // the Cutting Ruler's wall, until it stops a shot
    this.clip = null; // the Paper Clip's longer first line, until that line ends
    this.presets = {}; // tuning blocks as they were before a room preset replaced them
  }

  has(id) { return this.relics.includes(id); }

  // ------------------------------------------------------------ flow (called by core.js)
  /** A program was torn into (or the run began). */
  enterWindow(g) {
    this._restoreTuning(g);
    this.room = null;
    this.banked = 0;
    this.map = null;
    this.offer = null;
    this._arrive(COURSE.entry[g.windowName]);
    this._fight(g);
  }

  /** A door was looped. True when the route takes over; false leaves the tear to the core. */
  leave(g, exit) {
    const node = COURSE.nodes[this.at];
    this.exit = { x: exit.x, y: exit.y };
    if (node.next.length > 1) return this._openMap(g, node);
    if (node.reward && this._offer(g, node)) return true;
    if (!this.room) return false;
    this._tear(g);
    return true;
  }

  /** Map: open the file at `index`. */
  choose(g, index) {
    if (g.mode !== 'map' || !this.map || !Number.isInteger(index) || !this.map.options[index]) return false;
    const id = this.map.options[index], node = COURSE.nodes[id];
    this.map = null;
    this._arrive(id);
    g.emit('node', { id, kind: node.kind });
    if (node.rest) {
      const heal = this._heal(g, g.T.ROUTE[node.rest]);
      g.emit('repair', { id, heal, x: g.player.x, y: g.player.y });
      this._tear(g);
    } else this._enterRoom(g, node);
    return true;
  }

  /** Reward: take the one at `index`. */
  pick(g, index) {
    if (g.mode !== 'reward' || !this.offer || !Number.isInteger(index) || !this.offer.ids[index]) return false;
    const id = this.offer.ids[index];
    this.offer = null;
    this.relics.push(id);
    g.emit('relic', { id });
    this._tear(g);
    return true;
  }

  /** Map: use the supply in `slot`. Only the cartridge is used by hand; the clip waits for a fight. */
  useItem(g, slot) {
    if (g.mode !== 'map' || !Number.isInteger(slot)) return false;
    const id = this.items[slot];
    if (id !== 'cartridge') return false;
    if (g.player.ink >= g.T.INK_MAX) { g.emit('itemRefused', { id, slot }); return false; }
    this.items.splice(slot, 1);
    g.emit('item', { id, slot, heal: this._heal(g, g.T.ROUTE.ITEM.CARTRIDGE_INK) });
    return true;
  }

  /**
   * Put a supply in the bag. A full bag takes it only in place of the one at `replace`; otherwise it is
   * skipped. Returns the slot it went to, or -1.
   */
  addItem(g, id, replace) {
    if (!ITEMS.includes(id)) return -1;
    let slot = -1;
    if (this.items.length < g.T.ROUTE.ITEM_SLOTS) slot = this.items.push(id) - 1;
    else if (Number.isInteger(replace) && this.items[replace]) this.items[slot = replace] = id;
    g.emit(slot < 0 ? 'itemSkipped' : 'itemFound', { id, slot });
    return slot;
  }

  // ------------------------------------------------------------ relic and supply effects (called by core.js)
  /** Every play tick, before contacts: a shot stopped here cannot cut the line or hurt. */
  tick(g) {
    if (this.clip) {
      // The longer life belongs to one line: it ends when that line closes, is dropped by a hit, or fades.
      if (!this.clip.points) this.clip.points = g.trail.points;
      else if (g.trail.points !== this.clip.points || g.trail.faded) this._endClip(g);
    }
    if (!this.wall) return;
    for (const e of g.entities) {
      if (e.dead || !KINDS[e.kind].bullet || !touchesPolygon(e, this.wall.poly)) continue;
      e.dead = true;
      g._scrap(e, 'ruler');
      g.emit('rulerBlock', { x: e.x, y: e.y });
      this.wall = null;
      break;
    }
  }

  /**
   * Tracing Paper: once a fight, a shot that would cut the line is swallowed instead. The line's own first
   * absorb (the nick) goes first, so the two never answer the same shot. Carets, the Eraser and its rub
   * are not shots, and a line that fades was not cut.
   */
  absorbCut(g, e, K) {
    if (!this.charge.tracing || !K.bullet || !g.trail.nick || !wouldCut(g.trail, e)) return false;
    this.charge.tracing = false;
    if (e.kind === 'paint') g.trail.guardUntil = g.time + g.T.PAINT.LINE_GUARD_S.nick;
    g.emit('traceSave', { x: e.x, y: e.y, by: e.kind });
    return true;
  }

  /** Fold Flap: the first loop of a fight that cuts something adds shield. Dash cuts never come here. */
  onCut(g) {
    if (!this.charge.flap) return;
    this.charge.flap = false;
    const p = g.player;
    const shield = Math.min(g.T.ROUTE.RELIC.FLAP_SHIELD, p.shieldCap - p.shield);
    p.shield += shield;
    g.emit('flap', { x: p.x, y: p.y, shield });
  }

  // ------------------------------------------------------------ internals
  _arrive(id) {
    this.at = id;
    this.path.push(id);
  }

  _heal(g, amount) {
    const p = g.player;
    const heal = Math.max(0, Math.min(amount, g.T.INK_MAX - p.ink));
    p.ink += heal;
    g.stats.healed += heal;
    return heal;
  }

  _openMap(g, node) {
    let found = null; // the supply this node hands over, once, when its map first opens
    if (node.grant === 'item' && !this.granted.includes(this.at)) {
      this.granted.push(this.at);
      const id = itemGrant(this.rewardSeed, this.at);
      if (this.addItem(g, id) >= 0) found = id;
    }
    this.map = { from: this.at, options: node.next.slice(), found };
    g.mode = 'map';
    g.dashBuffered = false;
    g.emit('map', { from: this.at, options: this.map.options.slice() });
    return true;
  }

  _offer(g, node) {
    const ids = relicOffer(this.rewardSeed, this.at, this.relics, g.T.ROUTE.OFFER);
    if (!ids.length) return false; // every relic is held already: nothing to choose
    this.offer = { kind: node.reward, ids, node: this.at };
    g.mode = 'reward';
    g.dashBuffered = false;
    g.emit('rewardOffer', { ids: ids.slice(), node: this.at });
    return true;
  }

  /** Tear on to the next program. The time spent in this program's rooms is one window time. */
  _tear(g) {
    g.windowTime += this.banked;
    this.banked = 0;
    g._beginRip(this.exit ?? g.player);
  }

  /**
   * A room inside the current program: enemies, shots, tools and the tear gauge are replaced; ink, shield,
   * score, cards, the PAINT imprint, relics and supplies stay. The program, its index and its tool card
   * are not touched, and one call commits the whole change.
   */
  _enterRoom(g, node) {
    const preset = g.T.ROUTE.ROOMS[node.room], key = g.window.key;
    this.presets[key] ??= g.T[key];
    const block = { ...this.presets[key] };
    for (const [k, v] of Object.entries(preset)) if (!k.startsWith('_')) block[k] = v;
    g.T[key] = block;
    this.room = node.room;
    this.banked += g.windowTime;
    g.windowTime = 0;
    g.entities = [];
    g.hazards = [];
    g.pillars = [];
    g.stencil = null;
    g.rip = 0;
    g.floorCredit = 0;
    for (const k in g.tearSources) g.tearSources[k] = 0;
    g.dashTear = 0;
    g.exitSpawned = false;
    g.enemyLoops = 0;
    g.blasts = 0;
    g.hitstop = 0;
    g.dashBuffered = false;
    g.mode = 'play';
    g.window.enter(g);
    if (block.FIRST_FAN_S) for (const e of g.entities) if (e.kind === 'brush') e.fireIn = block.FIRST_FAN_S;
    g.player.invuln = Math.max(g.player.invuln, g.T.RIP_INVULN_S);
    g.trail.reset(g.player.x, g.player.y);
    g.emit('room', { id: this.at, room: node.room, kind: node.kind });
    this._fight(g);
  }

  _restoreTuning(g) {
    for (const [key, block] of Object.entries(this.presets)) g.T[key] = block;
    this.presets = {};
  }

  /** A fight begins: once-a-fight relics are ready again and a held clip is spent on its first line. */
  _fight(g) {
    this._endClip(g);
    this.charge = { tracing: this.has('tracing'), flap: this.has('flap') };
    this.wall = this.has('ruler') && g.paperImprint ? this._wall(g) : null;
    const slot = this.items.indexOf('clip');
    if (slot < 0) return;
    this.items.splice(slot, 1);
    this.clip = { points: null, life: g.T.ROUTE.ITEM.CLIP_LIFE_S };
    g.trail.o.life += this.clip.life;
    g.emit('item', { id: 'clip', slot });
  }

  _endClip(g) {
    if (!this.clip) return;
    g.trail.o.life -= this.clip.life;
    this.clip = null;
  }

  /**
   * The Cutting Ruler's wall: the PAINT loop itself, stood between the player and where the first shots of
   * this fight come from. It stops one shot and is gone. It touches nothing else: no foe, no player.
   */
  _wall(g) {
    const R = g.T.ROUTE.RELIC, p = g.player, a = g.arena, half = R.RULER_SIZE / 2;
    const brush = g.entities.find(e => !e.dead && e.kind === 'brush');
    const from = brush ?? (g.windowName === 'viewport' ? { x: a.x + a.w / 2, y: a.y + 120 } : { x: a.x + a.w / 2, y: a.y + a.h / 2 });
    let dx = from.x - p.x, dy = from.y - p.y;
    const d = Math.hypot(dx, dy);
    if (d < 1) { dx = 0; dy = -1; } else { dx /= d; dy /= d; }
    const x = Math.max(a.x + half, Math.min(a.x + a.w - half, p.x + dx * R.RULER_DIST));
    const y = Math.max(a.y + half, Math.min(a.y + a.h - half, p.y + dy * R.RULER_DIST));
    return { x, y, poly: g.paperImprint.outline.map(q => ({ x: x + q.x * R.RULER_SIZE, y: y + q.y * R.RULER_SIZE })) };
  }

  /** Snapshot for the HUD, QA and tests. */
  debugState() {
    return {
      at: this.at, path: this.path.slice(), room: this.room,
      relics: this.relics.slice(), items: this.items.slice(),
      map: this.map ? { from: this.map.from, options: this.map.options.slice(), found: this.map.found } : null,
      offer: this.offer ? this.offer.ids.slice() : null,
      charge: { ...this.charge }, wall: !!this.wall, clip: !!this.clip,
      routeSeed: this.routeSeed, rewardSeed: this.rewardSeed,
    };
  }
}
