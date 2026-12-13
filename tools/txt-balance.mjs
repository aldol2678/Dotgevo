// TXT on Normal, seed-matched, no cards, full vitals: what each candidate number does on its own.
// Nothing here changes balance.json. `memo` is the set of numbers in Ark's hand-off note for the
// unpublished commit 4f0f068; its "the exit opens only when looped" rule is not modelled.
import { CoreGame, LassoBot, KINDS, SEEDS, tuning, play, perMin, round, mean, report } from './lib/sim.mjs';

const CANDIDATES = {
  'main (Normal)': {},
  'line TEAR 0.5→0.75': { lineTear: 0.75 },
  'cursors max 4→2': { TXT: { CARET_MAX: 2 } },
  'fire every 2.4→3s': { TXT: { CARET_FIRE_S: 3 } },
  'FIND cap 70→45s': { TXT: { SOFT_CAP_S: 45 } },
  'memo: all four': { lineTear: 0.75, TXT: { CARET_MAX: 2, CARET_FIRE_S: 3, SOFT_CAP_S: 45 } },
};

function trial(name, change, interval) {
  const t = tuning();
  Object.assign(t.TXT, change.TXT);
  const line = KINDS.textline.rip;
  KINDS.textline.rip = change.lineTear ?? line;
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
  KINDS.textline.rip = line;
  return {
    candidate: name, 'steer every': `${interval}f`, torn: `${torn}/${SEEDS.length}`, died,
    'FIND opens (s)': round(mean(open), 1), 'leaves TXT (s)': round(mean(leave), 1),
    'opened by cap': capped, 'hits/min': perMin(hits, seconds), 'line cuts/min': perMin(cuts, seconds),
    'most cursors': round(carets / SEEDS.length, 1),
  };
}

report('TXT candidates on Normal (bot, 40 seeds)',
  [1, 10].flatMap(interval => Object.entries(CANDIDATES).map(([name, change]) => trial(name, change, interval))));
