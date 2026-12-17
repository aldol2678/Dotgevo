// OpenGame platform hooks: leaderboard + achievements. Fire-and-forget; the game
// never waits on the platform and everything no-ops outside OpenGame.
import { og } from './og-sdk.js';

const sent = new Set();
let started = false;

export function platformInit() {
  if (started) return;
  started = true;
  try {
    og.init();
    og.ready();
  } catch { /* outside OpenGame: stay silent */ }
}

function unlock(id) {
  if (sent.has(id)) return;
  sent.add(id);
  try { og.achievements.unlock(id).catch(() => {}); } catch { /* ignore */ }
}

export function platformEvents(events, game, assisted) {
  if (assisted) return; // QA-assisted runs never report
  for (const e of events) {
    switch (e.type) {
      case 'cut':
        unlock('first_cut');
        if ((e.n ?? 0) >= 4) unlock('big_cut');
        if ((e.combo ?? 0) >= 4) unlock('combo_chain');
        break;
      case 'window':
        if (e.name === 'paint') unlock('enter_paint');
        if (e.name === 'viewport') unlock('enter_viewport');
        break;
      case 'bossDown':
        unlock('erase_the_eraser');
        break;
      case 'clear':
      case 'fail': {
        if (e.type === 'clear') {
          unlock('export_complete');
          if ((game.stats?.hits ?? 1) === 0) unlock('unerased');
        }
        if (game.score >= 3000) unlock('score_3000');
        try {
          og.leaderboard('score').submitRun({
            value: Math.round(game.score),
            stats: {
              cuts: game.stats?.loops ?? 0,
              max_combo: game.stats?.maxCombo ?? 0,
              time: Math.round(game.time ?? 0),
            },
            tags: { difficulty: game.difficulty },
            meta: { mode: game.difficulty, duration_ms: Math.round((game.time ?? 0) * 1000), combo: game.stats?.maxCombo ?? 0 },
          }).catch(() => {});
        } catch { /* ignore */ }
        break;
      }
      default: break;
    }
  }
}
