// PAINT tool reward (PAINT.TOOL_COMBO, experiment): does walking to a tool pay, and does bundling it with
// pixels pay more? Seed-matched PAINT starts on Normal, no cards, full vitals, 40 seeds per row.
//   ignore  never targets a tool (it may still loop one by accident)
//   chase   the stock bot: a tight loop round the tool first, whatever is near it
//   bundle  walks a wide loop round the tool so the pixels following it end up inside
import { CoreGame, LassoBot, KINDS, SEEDS, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const TOOLS = ['tool_eraser', 'layer_eye', 'layer_lock'];
class Policy extends LassoBot {
  constructor(mode) { super(); this.mode = mode; }
  _pick(g) {
    if (this.mode !== 'ignore') return super._pick(g);
    return super._pick({ entities: g.entities.filter(e => !TOOLS.includes(e.kind)), player: g.player });
  }
  radius(e) { return this.mode === 'bundle' && TOOLS.includes(e.kind) ? 125 : super.radius(e); }
}

// `strong` is a PROPOSAL row only: twice the TEAR and a longer boost than the numbers in balance.json.
const STRONG = { BOOST_PER_ENEMY: 0.3, BOOST_MAX: 2.5, TEAR_PER_ENEMY: 1, TEAR_MAX: 6 };

function trial(mode, variant, interval) {
  const t = tuning(), combo = variant !== 'off';
  if (variant === 'strong') Object.assign(t.PAINT.TOOL_COMBO, STRONG);
  let clears = 0, seconds = 0, tearSeconds = 0, tear = 0, hits = 0, tools = 0, combos = 0, comboTear = 0, held = 0;
  const done = [];
  for (const seed of SEEDS) {
    let openAt = null;
    const g = play(new CoreGame(t, { seed, startWindow: 1, toolCombo: combo }), new Policy(mode), {
      interval,
      watch(e, game) {
        if (e.type === 'exitSpawn') openAt = game.windowTime;
        if (e.type === 'weapon') tools++;
        if (e.type === 'toolCombo') { combos++; comboTear += e.tear; held += e.enemies; }
      },
    });
    if (g.mode === 'rip') { clears++; done.push(g.windowTime); }
    seconds += g.windowTime;
    hits += g.stats.hits;
    tear += Math.min(g.rip, t.PAINT.RIP_GOAL);
    tearSeconds += openAt ?? g.windowTime;
  }
  return {
    policy: mode, combo: variant, 'steer every': `${interval}f`, clears: `${clears}/${SEEDS.length}`,
    'clear (s)': round(mean(done), 1), 'TEAR/min': perMin(tear, tearSeconds), 'hits/min': perMin(hits, seconds),
    'tools/run': round(tools / SEEDS.length, 1), 'combos/run': round(combos / SEEDS.length, 1),
    'pixels/combo': combos ? round(held / combos, 1) : null, 'combo TEAR/run': round(comboTear / SEEDS.length, 1),
  };
}

const rows = [];
for (const interval of [1, 10]) for (const mode of ['ignore', 'chase', 'bundle']) for (const variant of ['off', 'on', 'strong']) {
  if (mode === 'ignore' && variant !== 'off') continue; // the same unless a tool is looped by accident: shown once
  rows.push(trial(mode, variant, interval));
}
report('PAINT: chasing tools against ignoring them (bot, Normal, 40 seeds)', rows);
