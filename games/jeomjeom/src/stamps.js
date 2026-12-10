import { CHALLENGE_STAMPS } from './copy.js';

/**
 * Which challenge stamps a finished run earned (GDD v1.6 §3.11.6). Only a cleared run carries
 * stamps. Every condition reads run counters the stages already keep:
 *
 *   faceChainMax   the longest chain of faces drawn in quick succession (2D)
 *   linesErased    how many times the eraser rubbed out the line being drawn
 *   bossEnteredBy  'completeness' when the eraser was called before 2:30, 'time' after
 *   facesByColor   faces closed per paint colour ('none' is an unpainted outline)
 */
export function earnedStamps(run, { cleared = true } = {}) {
  if (!cleared || !run) return [];
  const painted = Object.entries(run.facesByColor || {}).filter(([color, n]) => color !== 'none' && n > 0);
  const earned = {
    one_stroke: (run.faceChainMax || 0) >= 3,
    clean_sheet: !!run.bossEnteredBy && (run.linesErased || 0) === 0,
    monochrome: painted.length === 1 && painted[0][1] >= 3,
    speed_fold: run.bossEnteredBy === 'completeness',
  };
  return CHALLENGE_STAMPS.filter(stamp => earned[stamp.id]).map(stamp => stamp.id);
}

export function stampName(id) {
  return CHALLENGE_STAMPS.find(stamp => stamp.id === id)?.name || '';
}
