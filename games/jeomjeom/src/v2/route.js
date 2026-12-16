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
/** The ways the player removes a foe. A counted room does not count what leaves by itself. */
const COUNTED = ['lasso', 'dash', 'fold', 'pillar', 'blast', 'eraser', 'ally'];

/** What the first build hands out. docs/design/node-dungeon/REWARDS.md lists the wider candidate pool. */
export const RELICS = ['tracing', 'ruler', 'flap'];
export const ITEMS = ['cartridge', 'clip'];

// The six kinds of file on the map (the symbol ids of the route-board wireframe).
export const NODE_KINDS = ['damaged', 'corrupt', 'cache', 'popup', 'save', 'locked'];

/**
 * The course. A node has a fixed id and map position (`x` column, `y` 0 top .. 1 bottom), the program it is
 * played in, the nodes it leads to, its kind, and what it is made of:
 *   no `room`, no `rest`  the program as the default run plays it (the first node of TXT and PAINT, the boss)
 *   `room`                a tuning preset (ROUTE.ROOMS) played inside the program
 *   `rest`                no fight: ink back, then straight on
 * A node with two `next` opens the map. A node in another program is reached by tearing, and is that
 * program's `entry`. Every path ends at the boss; no node is a dead end (tests/v2-route.test.mjs).
 */
export const COURSE = {
  nodes: {
    txt: { kind: 'damaged', window: 'txt', x: 0, y: 0.5, next: ['blink', 'margin'] },
    blink: { kind: 'damaged', window: 'txt', room: 'BLINK', x: 1, y: 0, next: ['paint'], reward: 'item' },
    margin: { kind: 'save', window: 'txt', rest: 'REPAIR_INK', x: 1, y: 1, next: ['paint'] },
    paint: { kind: 'damaged', window: 'paint', x: 2, y: 0.5, next: ['storm', 'desk'] },
    storm: { kind: 'corrupt', window: 'paint', room: 'STORM', x: 3, y: 0, next: ['landing'], reward: 'relic' },
    desk: { kind: 'save', window: 'paint', rest: 'REPAIR_INK', x: 3, y: 1, next: ['landing'] },
    landing: { kind: 'damaged', window: 'viewport', room: 'LANDING', x: 4, y: 0.5, next: ['cubes', 'plane'] },
    cubes: { kind: 'corrupt', window: 'viewport', room: 'CUBES', x: 5, y: 0, next: ['boss'], reward: 'relic' },
    plane: { kind: 'save', window: 'viewport', rest: 'REPAIR_INK', x: 5, y: 1, next: ['boss'] },
    boss: { kind: 'locked', window: 'viewport', x: 6, y: 0.5, next: [] },
  },
  /** The node a program opens on when the run tears into it. */
  entry: { txt: 'txt', paint: 'paint', viewport: 'landing' },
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
    this.count = null; // a room with no door: { kind, goal, done, cap } of foes to remove
  }

  has(id) { return this.relics.includes(id); }

  // ------------------------------------------------------------ flow (called by core.js)
  /** A program is about to be entered (the run begins, or a tear ends): before its opening spawns. */
  arriveWindow(g) {
    this._restoreTuning(g);
    this.room = null;
    this.banked = 0;
    this.map = null;
    this.offer = null;
    this.exit = null;
    this._arrive(COURSE.entry[g.windowName]);
    this._preset(g, COURSE.nodes[this.at]);
  }

  /** The program has been entered: its first node is being played. */
  enterWindow(g) {
    this._begin(g, COURSE.nodes[this.at]);
  }

  /** A door was looped: the node is done. The route decides what follows, so the core never tears by itself. */
  leave(g, exit) {
    this.exit = { x: exit.x, y: exit.y };
    this._complete(g);
    return true;
  }

  /** Map: open the file at `index`. */
  choose(g, index) {
    if (g.mode !== 'map' || !this.map || !Number.isInteger(index) || !this.map.options[index]) return false;
    const id = this.map.options[index];
    this.map = null;
    g.mode = 'play';
    g.emit('node', { id, kind: COURSE.nodes[id].kind });
    this._go(g, id);
    return true;
  }

  /** Reward: take the one at `index`. */
  pick(g, index) {
    if (g.mode !== 'reward' || !this.offer || !Number.isInteger(index) || !this.offer.ids[index]) return false;
    const id = this.offer.ids[index];
    this.offer = null;
    this.relics.push(id);
    g.mode = 'play';
    g.emit('relic', { id });
    this._advance(g);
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
    if (this.wall) for (const e of g.entities) {
      if (e.dead || !KINDS[e.kind].bullet || !touchesPolygon(e, this.wall.poly)) continue;
      e.dead = true;
      g._scrap(e, 'ruler');
      g.emit('rulerBlock', { x: e.x, y: e.y });
      this.wall = null;
      break;
    }
    // A room with no door (VIEWPORT has none) is done when enough of its foes are gone. Past the time cap
    // one more is enough: the room never walls the run, and it still takes an act of the player to end it.
    const c = this.count;
    if (!c) return;
    if (!c.capped && g.windowTime >= c.cap) { c.capped = true; c.goal = Math.min(c.goal, c.done + 1); }
    if (c.done < c.goal) return;
    this.count = null;
    this.exit = { x: g.player.x, y: g.player.y };
    g.emit('roomClear', { id: this.at, x: g.player.x, y: g.player.y });
    this._complete(g);
  }

  /** Something was removed from the board by the player (loop, dash, fold, pillar): counted rooms count it. */
  onScrap(g, e, by) {
    const c = this.count;
    if (c && e.kind === c.kind && COUNTED.includes(by)) c.done++;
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

  /** The node being played is done: hand over what it gives, then move on. */
  _complete(g) {
    const node = COURSE.nodes[this.at];
    this.count = null;
    if (node.reward === 'item' && !this.granted.includes(this.at)) {
      this.granted.push(this.at);
      this.addItem(g, itemGrant(this.rewardSeed, this.at));
    }
    if (node.reward === 'relic' && this._offer(g, node)) return;
    this._advance(g);
  }

  /** On from the current node: the map at a fork, otherwise the one node ahead. */
  _advance(g) {
    const node = COURSE.nodes[this.at];
    if (node.next.length > 1) this._openMap(g, node);
    else if (node.next.length) this._go(g, node.next[0]);
  }

  /** Go to `id`: by tearing when it is in another program, otherwise here and now. */
  _go(g, id) {
    const node = COURSE.nodes[id];
    if (node.window !== g.windowName) return this._tear(g); // arriveWindow() arrives at that program's entry
    this._arrive(id);
    if (!node.rest) return this._enterRoom(g, node);
    const heal = this._heal(g, g.T.ROUTE[node.rest]);
    const tears = COURSE.nodes[node.next[0]].window !== g.windowName;
    g.emit('repair', { id, heal, tears, x: g.player.x, y: g.player.y });
    this._advance(g);
  }

  _openMap(g, node) {
    this.map = { from: this.at, options: node.next.slice() };
    g.mode = 'map';
    g.dashBuffered = false;
    g.emit('map', { from: this.at, options: this.map.options.slice() });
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
   * score, cards, the open fold, the PAINT imprint, relics and supplies stay. The program, its index and its
   * tool card are not touched, and one call commits the whole change. A node with no preset (the boss) is
   * the program as the default run opens it.
   */
  _enterRoom(g, node) {
    this._restoreTuning(g);
    this._preset(g, node);
    this.banked += g.windowTime;
    g.windowTime = 0;
    g.entities = [];
    g.hazards = [];
    g.pillars = [];
    g.boss = null;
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
    g.buffs = { eraser: 0, eye: 0, freeze: 0 };
    g.mode = 'play';
    g.window.enter(g);
    g.player.invuln = Math.max(g.player.invuln, g.T.RIP_INVULN_S);
    g.trail.reset(g.player.x, g.player.y);
    g.emit('room', { id: this.at, room: node.room ?? null, kind: node.kind });
    this._begin(g, node);
  }

  /** Lay the node's preset over its program's tuning block (this run's copy only). */
  _preset(g, node) {
    this.room = node.room ?? null;
    if (!node.room) return;
    const key = g.window.key;
    this.presets[key] ??= g.T[key];
    const block = { ...this.presets[key] };
    for (const [k, v] of Object.entries(g.T.ROUTE.ROOMS[node.room])) if (!k.startsWith('_')) block[k] = v;
    g.T[key] = block;
  }

  /** The node's fight begins: what ends it when it has no door, a late first fan, and the relics. */
  _begin(g, node) {
    const W = g.WT;
    this.count = node.room && W.CLEAR_CUTS ? { kind: W.CLEAR_KIND, goal: W.CLEAR_CUTS, done: 0, cap: W.SOFT_CAP_S, capped: false } : null;
    if (node.room && W.FIRST_FAN_S) for (const e of g.entities) if (e.kind === 'brush') e.fireIn = W.FIRST_FAN_S;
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
      map: this.map ? { from: this.map.from, options: this.map.options.slice() } : null,
      offer: this.offer ? this.offer.ids.slice() : null,
      charge: { ...this.charge }, wall: !!this.wall, clip: !!this.clip,
      count: this.count ? { kind: this.count.kind, goal: this.count.goal, done: this.count.done } : null,
      routeSeed: this.routeSeed, rewardSeed: this.rewardSeed,
    };
  }
}
