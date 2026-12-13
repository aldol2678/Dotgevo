// VIEWPORT: the order the two tools are used in. Seed-matched starts, full vitals, no cards, allies, god
// mode or state edits in part 2. A policy chooses its target; steering, threat avoidance and dash are shared.
//   1. The rule itself: each order played once from a still phase-2 Eraser (tools looped by script).
//   2. Bot runs, 40 seeds: how many dodges a player following that order ever sees.
import { CoreGame, LassoBot, KINDS, SEEDS, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const T = tuning(), W = T.VIEWPORT, dt = 1 / 60;

// ---------------------------------------------------------------- 1. the rule
function still() {
  const g = new CoreGame(T, { startWindow: 2, seed: 3 });
  g.start();
  g.entities = [];
  g.timers = { bossAt: Infinity, cube: Infinity, gizmoAt: Infinity, extrudeAt: Infinity };
  g.boss = g.spawn('boss', 640, 230, { hp: W.PHASE_TWO_HP, maxHp: W.BOSS_HP, stun: 0, attackIn: 99 });
  return g;
}
const use = (g, kind) => KINDS[kind].onCapture({ x: 350, y: 350 }, g);
function sequence(name, steps) {
  const g = still();
  let dodges = 0, hitAt = null, extrudes = 0, locks = 0, clock = 0;
  const run = (seconds) => {
    for (let i = 0; i < Math.round(seconds / dt); i++) {
      g.step(dt); clock += dt; // wall clock: the hit-stop after a strike counts too
      for (const e of g.events) {
        if (e.type === 'evade') dodges++;
        if (e.type === 'bossHit' && hitAt === null) hitAt = clock;
      }
      g.events.length = 0;
    }
  };
  for (const [what, arg] of steps) {
    if (what === 'wait') run(arg);
    else if (what === 'recover') g.boss.recovery = W.RECOVERY_S;
    else { use(g, what); what === 'extrude' ? extrudes++ : locks++; }
  }
  run(2);
  return { order: name, dodges, 'EXTRUDE used': extrudes, 'XYZ used': locks,
    'first tool → hit (s)': round(hitAt, 2), 'Eraser HP': `${W.PHASE_TWO_HP} → ${g.boss?.hp ?? 0}` };
}
const retry = W.EVADE_WARN_S + W.EVADE_MOVE_S + W.EVADE_RETRY_S;
report('1. Phase 2, one strike: what each order costs (tools looped by script, no walking time)', [
  sequence('EXTRUDE, then EXTRUDE again', [['extrude'], ['wait', retry], ['extrude']]),
  sequence('XYZ, then EXTRUDE', [['gizmo'], ['extrude']]),
  sequence('XYZ, wait out the 2.5 s hold, then EXTRUDE', [['gizmo'], ['wait', W.GIZMO_STUN_S + 0.5], ['extrude']]),
  sequence('EXTRUDE, then XYZ during the warning', [['extrude'], ['wait', 0.3], ['gizmo']]),
  sequence('EXTRUDE just after an attack (weak spot)', [['recover'], ['extrude']]),
]);

// ---------------------------------------------------------------- 2. bot runs
const ORDERS = {
  'EXTRUDE only': (g, s) => s.extrude,
  // The same test as the v2.2.2 report, so its rows can be compared: XYZ whenever phase 2 has no lock yet.
  'XYZ first in phase 2': (g, s) => (g.boss?.hp <= g.WT.PHASE_TWO_HP && !g.boss.exposed && !g.boss.locked && s.lock) || s.extrude,
  'XYZ first, always': (g, s) => (!g.boss?.stun && !g.boss?.locked && s.lock) || s.extrude,
  'EXTRUDE, XYZ once it dodges': (g, s) => (g.boss?.evade && s.lock) || s.extrude,
  'EXTRUDE after an attack': (g, s) => (s.canDodge ? null : s.extrude),
};
class Strategy extends LassoBot {
  _pick(g) {
    const find = kind => g.entities.find(e => !e.dead && e.kind === kind);
    const b = g.boss;
    const canDodge = !!b && b.hp <= g.WT.PHASE_TWO_HP && !b.exposed && !b.locked && !b.stun && !b.recovery;
    const target = this.order(g, { extrude: find('extrude'), lock: find('gizmo'), canDodge });
    // Hunt cubes while waiting. Any policy may loop a tool by accident on the way.
    const waiting = this.order === ORDERS['EXTRUDE after an attack'] ? ['gizmo', 'extrude'] : ['gizmo'];
    return target || super._pick({ entities: g.entities.filter(e => !waiting.includes(e.kind)), player: g.player });
  }
}

function trial(name, interval) {
  let wins = 0, total = 0, hits = 0, dodges = 0, locks = 0, extrudes = 0, timeouts = 0, unseen = 0;
  const clear = [], phase2 = [];
  for (const seed of SEEDS) {
    const bot = new Strategy();
    bot.order = ORDERS[name];
    let phaseAt = null, seen = 0;
    const g = play(new CoreGame(T, { seed, startWindow: 2 }), bot, {
      interval, seconds: 120,
      watch(e, game) {
        if (e.type === 'evade') { dodges++; seen++; }
        if (e.type === 'bossPhase') phaseAt = game.windowTime;
        if (e.type === 'weapon') e.name === 'XYZ LOCK' ? locks++ : extrudes++;
      },
    });
    if (g.won) { wins++; clear.push(g.windowTime); if (phaseAt !== null) phase2.push(g.windowTime - phaseAt); if (!seen) unseen++; }
    if (g.mode === 'play') timeouts++;
    total += g.windowTime; hits += g.stats.hits;
  }
  const n = SEEDS.length;
  return { order: name, 'steer every': `${interval}f`, wins: `${wins}/${n}`, timeouts, 'clear (s)': round(mean(clear), 1),
    'phase 2 (s)': round(mean(phase2), 1), 'dodges/run': round(dodges / n, 2), 'wins with no dodge': `${unseen}/${wins}`,
    'XYZ/run': round(locks / n, 1), 'EXTRUDE/run': round(extrudes / n, 1), 'hits/min': perMin(hits, total) };
}
report('2. Bot runs by order (Normal, 40 seeds)', [1, 10].flatMap(i => Object.keys(ORDERS).map(name => trial(name, i))));
