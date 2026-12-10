/**
 * Player-facing words shared by more than one screen: the stage names, the unlock banner,
 * the title a finished run earns, and everything ERASER.EXE says. English only.
 */

export const STAGES = [
  { number: 1, id: 'eraser', name: 'THE ERASER' },
  { number: 2, id: 'scissors', name: 'THE SCISSORS' },
];

export const STAGE_COPY = {
  // Result screen, on a Stage 1 clear.
  unlockBanner: 'STAGE 2 : THE SCISSORS UNLOCKED',
  unlockLine: 'Something sharper is waiting.',
  unlockedBefore: 'Still waiting for you.',
  // Title screen stage slots.
  slot: (stage) => `STAGE ${stage.number} · ${stage.name}`,
  slotLocked: 'Clear Stage 1 to unlock',
  slotSoon: 'Unlocked · Opening soon',
};

export const TIMELAPSE_STEPS = ['0D · Dot', '1D · Line', '2D · Plane', '3D · Solid'];

// How the dot fought (0D) and how the line fought (1D) give the first word; the shape the
// plane favoured (2D) gives the body it folded into.
const EPITHET_GRIP = {
  'blade:spike': 'Razor',
  'blade:ward': 'Tempered',
  'whip:spike': 'Barbed',
  'whip:ward': 'Woven',
};
const EPITHET_FORM = { triangle: 'Glider', square: 'Bastion', poly: 'Crane' };

/**
 * The title a cleared run earns, e.g. "Razor Glider". A run that was never hit is "Unerased".
 * Returns '' when the run has no lineage to name.
 */
export function lineageEpithet(legacy, { unerased = false } = {}) {
  const grip = EPITHET_GRIP[`${legacy?.style0D}:${legacy?.style1D}`];
  const form = EPITHET_FORM[legacy?.dominantShape];
  if (!grip || !form) return '';
  return `${unerased ? 'Unerased ' : ''}${grip} ${form}`;
}

/** Every title a clear can earn, in codex order: the twelve plain ones, then their Unerased forms. */
export function allEpithets() {
  const plain = [];
  for (const grip of Object.values(EPITHET_GRIP)) {
    for (const form of Object.values(EPITHET_FORM)) plain.push(`${grip} ${form}`);
  }
  return [...plain, ...plain.map(title => `Unerased ${title}`)];
}

/** Challenge stamps a cleared run can carry on its artwork (v1.6). `rule` is the one-line condition. */
export const CHALLENGE_STAMPS = [
  { id: 'one_stroke', name: 'ONE STROKE', rule: 'Close 3 faces in one chain.' },
  { id: 'clean_sheet', name: 'CLEAN SHEET', rule: 'The eraser never takes a line.' },
  { id: 'monochrome', name: 'MONOCHROME', rule: 'Paint 3 or more faces in one colour.' },
  { id: 'speed_fold', name: 'SPEED FOLD', rule: 'Call the eraser before 2:30.' },
];

export const CODEX_COPY = {
  summary: (have, of) => `Titles ${have} / ${of}`,
  locked: '???? ????',
  fresh: 'NEW',
};

/** The three names of a lineage title, each with the dimension that decided it. */
export function lineageSteps(lineageTitle) {
  const names = String(lineageTitle || '').split(' → ');
  if (names.length !== 3) return [];
  return names.map((name, i) => ({ dimension: ['0D', '1D', '2D'][i], name }));
}

/** ERASER.EXE: the stage's small window. One short line at a time, in the voice of a utility. */
export const ERASER_EXE = {
  title: 'ERASER.EXE',
  lines: {
    // Any dimension: the eye was hit.
    hit: (marks) => (marks === 1 ? '1 mark erased.' : `${marks} marks erased.`),
    lastInk: 'One ink left. Almost clean.',
    spared: 'Erased your line instead.',
    // 2D: the eraser itself.
    open: 'Opening your drawing…',
    sweep: 'Rubbing out a strip.',
    charge: 'Clearing a lane.',
    crumbs: 'Shaking off crumbs.',
    // Says what the bottom hint says, in its own voice: the two must never give opposite orders.
    heart: 'Warning: heart exposed.',
    struck: (lost, of) => `Error: heart ${lost} of ${of} lost.`,
    crash: 'ERASER.EXE has stopped working.',
    // 3D: the eraser comes back for the folded world.
    reopen: 'Restarted. Scanning 3D…',
    rub: 'Rubbing out a step.',
    crumbs3d: 'Dropping crumbs.',
    closed: 'Closed. Nothing was lost.',
    // v1.6: it reacts to what the player does. None of these gives an order.
    clean: 'No mistakes found. Yet.',
    eager: 'Too eager. Heart relocated.',
    buffered: 'Loop buffered. Heart pending…',
    stuck: 'Low battery. Heart stuck open.',
    dodged: 'Target not found.',
    restored: 'Undo detected. Line restored.',
    chain: 'Too many edits per second.',
  },
};

/** Resolve a line by key. Unknown keys say nothing. */
export function eraserLine(key, ...values) {
  const line = ERASER_EXE.lines[key];
  return typeof line === 'function' ? line(...values) : line || '';
}
