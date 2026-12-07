import { mulberry32 } from './rng.js';

export const AUGMENT_ENABLED = true;
export const AUGMENT_SCHEMA = 'jeomjeom.augment/v1';
export const POOL_VERSION = 'jam-mvp-1';

export const AUGMENT = Object.freeze({
  double_stroke: { stage: 1, name: 'Echo Line', mark: '∥', effect: 'After a cut, an echo can hit 1 more gear. Recharges in 2s.', carry: 'Lunge 10% faster in 2D.', echoSeconds: 0.12, cooldown: 2, thrustSpeed: 1.1, maxThrustSpeed: 924 },
  magnetism: { stage: 1, name: 'Magnetism', mark: '⊂', effect: 'Collect drops from 24 px farther away.', carry: 'Close a face to collect up to 2 drops within 48 px of its edge.', pickup: 24, outside: 48, maxDrops: 2 },
  margin: { stage: 1, name: 'Margin', mark: '▣', effect: 'Block the next hit that would cost you ink.', carry: 'Carries into 2D and 3D until used.' },
  velocity: { stage: 1, name: 'Velocity', mark: '»', effect: 'Move 12% faster in 1D.', carry: 'Move 8% faster in 2D.', move1d: 1.12, move2d: 1.08 },
  purification: { stage: 2, name: 'Cleanse', mark: '✧', effect: 'Gain 1 drop from your first cleanse, or your first loop if the sheet is clean.', carry: 'Stamp your first cleansed 3D platform.' },
  long_memory: { stage: 2, name: 'Long Memory', mark: '∞', effect: 'Your trail lasts 8s instead of 7s.', trailSeconds: 8 },
  precision: { stage: 2, name: 'Precision', mark: '⊙', effect: 'Loops snap shut from 52 px away instead of 40 px.', snap: 52 },
  reverberation: { stage: 2, name: 'Reverberate', mark: '≋', effect: 'Close a loop to stun up to 2 nearby enemies for 0.65s.', carry: 'On entering 3D, stun up to 2 nearby enemies for 0.65s.', range: 64, maxEnemies: 2, stun: 0.65, cooldown: 3 },
  paper_wings: { stage: 3, name: 'Paper Wings', mark: '⋀', effect: 'Rise 10% faster when you jump and move 10% faster in midair.', jumpSpeed: 1.1, airSpeed: 1.1 },
  fortress: { stage: 3, name: 'Fortress', mark: '⬡', effect: 'Block one hit after shields and Margin run out.' },
  architect: { stage: 3, name: 'Architect', mark: '▱', effect: 'Widen the first cleansed platform by up to 15%, or the first step if none was cleansed.', width: 1.15 },
  restore: { stage: 3, name: 'Restore', mark: '✚', effect: 'Recover 1 ink on entering 3D. If full, recover it after the first hit you survive.' },
});

const CHARGED = ['margin', 'fortress', 'restore'];

function xmur3(s) {
  let h = 1779033703 ^ s.length;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

export function createAugmentState() {
  return { schema: AUGMENT_SCHEMA, poolVersion: POOL_VERSION, offered: [], picks: [], charges: { margin: 0, fortress: 0, restore: 0 }, choiceMs: 0 };
}

export function offerAugments(state, seed, stage) {
  let offer = state.offered.find(entry => entry.stage === stage);
  if (offer) return offer;
  const ids = Object.keys(AUGMENT).filter(id => AUGMENT[id].stage === stage).sort();
  if (ids.length < 3) return null;
  const random = mulberry32(xmur3(`${seed}|aug/v1|${stage}|${state.poolVersion}`));
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  offer = { stage, ids: ids.slice(0, 3), defaultId: ids[1] };
  state.offered.push(offer);
  return offer;
}

export function pickAugment(state, stage, id, method, atPlayMs, choiceMs) {
  const offer = state.offered.find(entry => entry.stage === stage);
  if (!offer?.ids.includes(id) || state.picks.some(p => p.stage === stage)) return false;
  state.picks.push({ stage, id, method, atPlayMs: Math.round(atPlayMs), choiceMs });
  state.choiceMs += choiceMs;
  if (CHARGED.includes(id)) state.charges[id] = 1;
  return true;
}

export function handoffAugments(state) {
  return {
    schema: AUGMENT_SCHEMA, poolVersion: state.poolVersion,
    picks: [1, 2, 3].map(stage => state.picks.find(p => p.stage === stage)?.id ?? null),
    charges: { ...state.charges }, choiceMs: state.choiceMs,
  };
}

// External and older handoffs can omit the extension. Never trust stats or charges from other cards.
export function readHandoffAugments(raw) {
  const valid = raw?.schema === AUGMENT_SCHEMA && Array.isArray(raw.picks);
  const picks = [0, 1, 2].map(i => {
    const id = valid ? raw.picks[i] : null;
    return typeof id === 'string' && Object.hasOwn(AUGMENT, id) && AUGMENT[id].stage === i + 1 ? id : null;
  });
  const charges = Object.fromEntries(CHARGED.map(id => [id, Number(picks.includes(id) && raw.charges?.[id] === 1)]));
  return { picks, charges };
}

const ARCHIVE_KEY = 'jeomjeom.augment.archive.v1';
function emptyArchive() {
  return { schema: 1, seenIds: [], seenLineageKeys: [], recentRuns: [], completedRuns: 0, failedRuns: 0 };
}

export class AugmentArchive {
  constructor() {
    this.data = emptyArchive();
    try {
      const saved = JSON.parse(window.localStorage.getItem(ARCHIVE_KEY));
      if (saved?.schema !== 1) return;
      this.data.seenIds = [...new Set(Array.isArray(saved.seenIds) ? saved.seenIds.filter(id => typeof id === 'string' && Object.hasOwn(AUGMENT, id)) : [])].slice(0, 24);
      this.data.seenLineageKeys = [...new Set(Array.isArray(saved.seenLineageKeys) ? saved.seenLineageKeys.filter(k => typeof k === 'string') : [])].slice(0, 24);
      this.data.recentRuns = Array.isArray(saved.recentRuns) ? saved.recentRuns.filter(r => r && typeof r.runId === 'string').slice(0, 3) : [];
      for (const key of ['completedRuns', 'failedRuns']) {
        if (Number.isSafeInteger(saved[key]) && saved[key] >= 0) this.data[key] = saved[key];
      }
    } catch { /* Private browsing or corrupt storage: the session archive still works. */ }
  }

  record(run) {
    if (this.data.recentRuns.some(r => r.runId === run.runId)) return [];
    const fresh = run.picks.filter(id => !this.data.seenIds.includes(id));
    this.data.seenIds.push(...fresh);
    if (run.success && run.lineageKey && !this.data.seenLineageKeys.includes(run.lineageKey)) {
      if (this.data.seenLineageKeys.length < 24) this.data.seenLineageKeys.push(run.lineageKey);
    }
    this.data.recentRuns.unshift(run);
    this.data.recentRuns.length = Math.min(3, this.data.recentRuns.length);
    this.data[run.success ? 'completedRuns' : 'failedRuns']++;
    try { window.localStorage.setItem(ARCHIVE_KEY, JSON.stringify(this.data)); } catch { /* Memory keeps the result. */ }
    return fresh;
  }
}
