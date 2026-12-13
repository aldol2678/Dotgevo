// TXT on Normal, seed-matched, no cards, full vitals: what each of the four TXT numbers of 4f0f068 does on
// its own, starting from the v2.2.2 numbers. The last row is balance.json as shipped. Nothing here changes
// balance.json. `tools/txt-balance.mjs` reports medians and the scroll preference for the shipped numbers.
import { CoreGame, LassoBot, SEEDS, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const V222 = { TEXT_LOOP_BONUS: 0, CARET_MAX: 4, CARET_FIRE_S: 2.4, SOFT_CAP_S: 70 };
const SHIPPED = tuning().TXT;
const only = (key) => ({ ...V222, [key]: SHIPPED[key] });
const CANDIDATES = {
  'v2.2.2 numbers': V222,
  [`looped line TEAR 0.5→${0.5 + SHIPPED.TEXT_LOOP_BONUS}`]: only('TEXT_LOOP_BONUS'),
  [`cursors max 4→${SHIPPED.CARET_MAX}`]: only('CARET_MAX'),
  [`fire every 2.4→${SHIPPED.CARET_FIRE_S}s`]: only('CARET_FIRE_S'),
  [`FIND cap 70→${SHIPPED.SOFT_CAP_S}s`]: only('SOFT_CAP_S'),
  'all four (shipped Normal)': {},
};

function trial(name, change, interval) {
  const t = tuning();
  Object.assign(t.TXT, change);
  let torn = 0, died = 0, seconds = 0, hits = 0, cuts = 0, capped = 0, carets = 0;
  const open = [], leave = [];
  for (const seed of SEEDS) {
    let openAt = null, most = 0;
    const g = play(new CoreGame(t, { seed, noAugments: true }), new LassoBot(), {
      interval,
      watch(e, game) {
        if (e.type === 'exitSpawn') { openAt = game.windowTime; if (game.tearSources.assist > 0) capped++; }
        most = Math.max(most, game.count('caret'));
      },
    });
    if (g.mode === 'rip') { torn++; leave.push(g.windowTime); }
    else if (g.mode === 'result') died++;
    if (openAt !== null) open.push(openAt);
    seconds += g.windowTime; hits += g.stats.hits; cuts += g.stats.trailCuts; carets += most;
  }
  return {
    candidate: name, 'steer every': `${interval}f`, torn: `${torn}/${SEEDS.length}`, died,
    'FIND opens (s)': round(mean(open), 1), 'leaves TXT (s)': round(mean(leave), 1),
    'opened by cap': capped, 'hits/min': perMin(hits, seconds), 'line cuts/min': perMin(cuts, seconds),
    'most cursors': round(carets / SEEDS.length, 1),
  };
}

report('TXT on Normal: the four numbers of 4f0f068, one at a time (bot, 40 seeds)',
  [1, 10, 15].flatMap(interval => Object.entries(CANDIDATES).map(([name, change]) => trial(name, change, interval))));
