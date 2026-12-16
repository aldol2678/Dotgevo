// v2.0: every word the player reads, in one place (GDD v2.0 §8). DOM-free.
// Rules, checked by tests/v2-copy.test.mjs:
//   1. English only.
//   2. One verb for the action: "loop". What it does is "cut"; leaving a window is "tear".
//   3. Guides drawn on the canvas while the player moves are GUIDE_MAX characters or fewer.
//   4. Only the keys in KEYS are ever named.

export const GUIDE_MAX = 34;

/** The keys the game listens to (main.js) and how they are written on screen. */
export const KEYS = {
  move: 'WASD',
  moveAlt: 'arrow keys',
  dash: 'Space',
  restart: 'R', retry: 'Enter',
  mute: 'M',
  pause: 'P',
  pauseAlt: 'Esc',
  level: '1 / 2 / 3',
};

const n = (v) => v.toLocaleString('en-US');

export const COPY = {
  folds: {
    names: { triangle: 'Air Wing', square: 'Bulwark', poly: 'Crane' },
    allies: { fox: 'Fox', butterfly: 'Butterfly', dragon: 'Dragon' },
    joined: (name) => `+ Paper ${name}`,
    extra: 'Extra ally   ·   Fox returns ink   /   Butterfly mends   /   Dragon in VIEWPORT',
    ready: 'Fold ready', charging: 'Refolding', help: 'P  Help',
    line: 'Loop enemies to fold paper allies.',
    lesson: 'Try 4 corners around a foe → Wall',
    forecast: { triangle: '3 corners → Planes', square: '4 corners → Wall', poly: '5+ corners → Crane' },
    folded: { triangle: 'Planes hunt foes and clear shots', square: 'Wall blocks shots and pushes foes', poly: 'Crane stuns and hunts foes' },
    imprint: 'Your best PAINT loop returns in 3D.',
    details: ['3 corners   ·   Planes clear shots and hunt up to 3 foes.',
      '4 corners   ·   A wall pushes foes away and blocks 3 shots.',
      '5+ corners   ·   A crane stuns nearby foes and hunts up to 2.'],
    finish: {
      gold: ['Gold foil', 'Reflect a shot at a nearby foe.'],
      wash: ['Watercolor', 'Slow nearby foes by 45%.'],
      hanji: ['Hanji', 'Gain 5 shield with each fold.'],
      prism: ['Hologram', 'Repeat the pulse after 1.2s.'],
      paper: ['Paper', 'Loop enemies to fold allies.'],
    },
  },
  build: {
    title: 'Equip a Tool', note: 'One tool per window. Installed tools stay for this run.',
    controls: 'A / D or arrow keys to select   ·   Space to equip   ·   Or tap a tool',
    layer: (n) => `TOOL SLOT 0${n} / 03`, shield: 'SHIELD', health: 'INK HP',
    installed: 'Installed Tools', preview: 'Tool Preview', slots: ['TXT', 'PAINT', '3D'], unfilled: 'Empty',
    spent: 'Used this run', empty: 'No tools installed',
    recovery: (count, hp) => `Every ${count} successful loops restore ${hp} ink.`,
    crossing: (hp, shield) => `New window   up to +${hp} ink   +${shield} shield`,
    heal: n => `+${n} INK`, guard: n => `+${n} SHIELD`, block: n => `SHIELD -${n}`,
    cards: {
      margin: ['Edge Tape', 'Shield', 'Gain 15 shield now.', 'Absorbs damage first.'],
      precision: ['Auto Close', 'Control', 'Loops snap shut from', '52 px away instead of 40.'],
      velocity: ['Fast Stroke', 'Speed', 'Move 10% faster.', 'Dash speed stays the same.'],
      long_memory: ['Long Ink Pen', 'Trail', 'Your ink line lasts', '1.5s longer.'],
      double_stroke: ['Quick Fill', 'Blast', 'Trigger an ink blast with', '3 threats instead of 4.'],
      magnetism: ['Wide Nozzle', 'Reach', 'Add 45 px to the base', 'radius of every ink blast.'],
      purification: ['Ink Recycler', 'Recovery', 'Every 3 successful loops', 'restore 12 ink instead of 6.'],
      stencil: ['Stencil', 'Selection', 'Loop empty space to hold', 'the first foe that crosses.'],
      reverberation: ['Freeze Stamp', 'Time', 'Cuts freeze minor foes for', '0.65s. Recharges in 3s.'],
      paper_wings: ['Fast Dash', 'Dash', 'Dash recharges in 0.5s', 'instead of 0.8s.'],
      fortress: ['Backing Board', 'Armor', 'Gain 25 shield and raise', 'your shield limit by 25.'],
      architect: ['Quick Extrude', 'Extrude', 'EXTRUDE returns in 4s', 'instead of 6s.'],
      restore: ['Auto Restore', 'Reserve', 'Heal 30 ink once at 50 HP', 'or less. Cannot revive.'],
    },
  },
  studio: { tools: ["Type", "Brush", "Mesh"], mode: "Loop", zoom: "100%", dash: "DASH",
    sheet: "Artboard 01", welcome: "Welcome", size: "1200 × 604 px", rgb: "RGB / 8",
    tabs: ["untitled.txt", "canvas.png", "scene.blend"], title: "Studio",
    settings: ["Monospace   14 px", "Round   4 px", "Perspective"],
  },
  title: {
    name: 'DOTGEVO',
    tagline: 'Loop it. Cut it. Tear through every window.',
    route: 'TXT.EXE  →  PAINT.EXE  →  VIEWPORT',
    controls: [
      `Move with ${KEYS.move} or the ${KEYS.moveAlt}.`,
      `Return near your line to loop and cut. ${KEYS.dash} dashes.`,
    ],
    life: (s) => `Your line fades after ${s}s.`,
    demoWord: 'loop around me',
    demoCut: 'CUT',
    start: `Press ${KEYS.move} or click to start`,
    keys: `${KEYS.mute} mute  ·  ${KEYS.pause} pause`,
    best: (score) => `BEST ${n(score)}`,
  },

  // Chosen on the title. The note says what the level changes, in the order it is felt.
  difficulty: {
    names: { easy: 'EASY', normal: 'NORMAL', hard: 'HARD' },
    notes: {
      easy: 'Longer line. Tools stay pointed out.',
      normal: 'The standard run.',
      hard: 'Pixels flank. Big loops pay less.',
    },
    pick: `${KEYS.level} or click to choose`,
    stamps: (count, of) => `${count}/${of} stamps`,
  },

  // The three programs. `hint` sits in the menu bar; it is the one thing to try in that window.
  windows: {
    txt: { title: 'untitled.txt — TXT.EXE', dimension: '0D–1D', exitLabel: 'FIND', hint: 'Loop anything to cut it' },
    paint: { title: 'canvas.png — PAINT.EXE', dimension: '2D', exitLabel: 'NEW 3D LAYER', hint: 'Loop many at once for an ink blast' },
    viewport: { title: 'scene.blend — VIEWPORT', dimension: '3D', exitLabel: null, hint: 'Loop EXTRUDE to hit the Eraser' },
  },
  menus: {
    txt: ['File', 'Edit', 'Format', 'View', 'Help'],
    paint: ['File', 'Edit', 'Image', 'Layer', 'Filter'],
    viewport: ['File', 'Edit', 'Add', 'Object', 'Render'],
  },

  // What is typed in TXT.EXE. The starter line is the first thing the player loops.
  starterLine: 'loop around me',
  lines: [
    'lorem ipsum dolor', 'TODO: fix later', 'the quick brown fox', 'draft_final_v2', 'untitled', 'hello, world',
    '// do not delete', 'meeting notes 12/10', 'dot dot dot', 'select all', 'copy of copy', 'undo undo undo',
  ],

  hud: {
    ink: 'INK',
    score: (score) => `SCORE ${n(score)}`,
    multiplier: (m) => `×${m.toFixed(1)}`,
    tear: (pct, label) => `CUT → TEAR ${pct}% → ${label}`,
    rescue: 'LOOP A FOE TO OPEN THE EXIT',
    boost: (pct, boost) => `TEAR ${pct}% · ENEMY LOOPS ×${boost}`,
    dashTear: n => `DASH +${n} TEAR`,
    multiTear: n => `MULTI CUT · +${n} BONUS TEAR`,
    toolCombo: (boost, tear) => `TOOL COMBO · ×${Number(boost).toFixed(1)} TIME · +${tear} TEAR`,
    exitOpen: (label) => `LOOP ${label}`,
    boss: 'THE ERASER',
    phaseTwo: 'ERASER II',
    phaseStart: 'PHASE 2 · Loop XYZ to stop dodges',
    evade: 'DODGED · Next pillar will track',
    evading: 'DODGING · Loop XYZ to interrupt',
    exposed: 'OPEN · Next pillar will track',
    lock: 'XYZ LOCK · Next pillar will track',
    recovery: 'WEAK SPOT · Loop EXTRUDE now',
    dodgeReady: 'Loop XYZ or wait for an attack',
    buffs: { eraser: 'ERASING', eye: 'LAYER HIDDEN', freeze: 'LOCKED' },
    progress: (index, of, time) => `${index}/${of}  ${time}`,
  },

  // Said on the canvas, next to the thing itself (rule 3).
  guide: {
    firstLoop: 'WALK A LOOP AROUND IT',
    seconds: s => `${s.toFixed(1)}s`,
    life: s => `Line fades after ${s}s`,
    snap: 'Return to the blue ring to close',
    source: {
      caret: 'CURSOR', glyph: 'LETTER', pixel: 'PIXEL', brush: 'BRUSH', paint: 'PAINT',
      cube: 'CUBE', crumb: 'SHARD', boss: 'ERASER', rub: 'ERASER',
    },
    lockTool: 'XYZ · Loop to stop a dodge',
    toolNew: 'NEW TOOL · Loop it with pixels',
    letters: 'Flying letters can cut your line',
    faded: 'INK FADED · Try a smaller loop',
    nick: 'LINE DAMAGED · Next shot cuts',
    paintNick: 'LINE DAMAGED · Brief guard',
    cut: 'LINE CUT!',
    hit: n => `HIT -${n}`,
    empty: 'nothing inside', stencil: 'stencil armed',
    graze: 'graze',
    ui: {
      scrollthumb: 'loop it: clears the page',
      findbox: 'loop it: tears this window open',
      tool_eraser: 'loop it: your line erases shots',
      layer_eye: 'loop it: hides every shot',
      layer_lock: 'loop it: freezes everything',
      new3d: 'loop it: tears this window open',
      extrude: 'loop it: raise a pillar',
      gizmo: 'loop it: holds the Eraser still',
    },
  },

  banner: {
    cut: (count) => (count > 1 ? `CUT ×${count}` : 'CUT'),
    closeCall: 'CLOSE CALL',
    combo: (count) => `COMBO ${count}`,
    blast: 'INK BLAST',
    exitOpen: (label) => `${label} IS OPEN`,
    bossHit: (hp) => `HIT! ${hp} LEFT`,
    bossDown: 'ERASER ERASED',
  },

  // The name that pops when a UI object is looped (the `weapon` event carries it).
  weapon: {
    scrollthumb: 'SCROLL',
    tool_eraser: 'ERASER',
    layer_eye: 'HIDE LAYER',
    layer_lock: 'LOCK',
    extrude: 'EXTRUDE',
    gizmo: 'XYZ LOCK',
  },

  // Lettering on the code-drawn icons (used where no pixel sprite is listed).
  sprite: {
    findTitle: 'Find',
    findField: 'exit',
    findGo: 'GO',
    new3d: 'NEW 3D LAYER',
    extrude: '⇑ Extrude',
    bossBand: 'ERASE',
    bossStunned: 'LOCKED',
  },

  rip: (w) => `${w.dimension} · ${w.hint}`,
  paper: { loop: 'Your PAINT loop', layer: 'PAINT loop', imprint: 'PAINT imprint' },

  result: {
    winBar: 'Export complete — result.png',
    failBar: 'Error — the program stopped responding',
    winHead: 'ALL WINDOWS TORN',
    failHead: 'ERASED',
    best: (score) => `BEST ${n(score)}`,
    newBest: 'NEW BEST',
    level: (name) => `Difficulty  ${name}`,
    stampKept: 'earned before',
    rows: {
      time: 'Time',
      cut: 'Cut',
      biggest: (count, biggest) => `${count}  (biggest ×${biggest})`,
      combo: 'Max combo',
      close: 'Close calls / grazes',
      hits: 'Hits taken',
    },
    windowEnded: 'ended here',
    windowUnseen: '—',
    restart: `${KEYS.restart} / ${KEYS.retry}  Retry    ·    ${KEYS.pauseAlt}  Title`,
    restartIn: (s) => `Restart in ${s}s`,
    // One thing to try next time, by the window the run ended in.
    tips: {
      find: 'Tip: Loop FIND once TEAR fills to leave TXT.',
      layer: 'Tip: Loop NEW 3D LAYER to leave PAINT.',
      fade: 'Tip: Make a smaller loop before the timer runs out.',
      cut: 'Tip: Orange ink has lost its guard. Close before the next shot.',
      dodge: 'Tip: Dash through danger with Space to avoid a hit.',
      empty: 'Tip: Keep the centre of a target inside your loop.',
      fold: 'Tip: Loop a pixel with four corners to fold a protective wall.',
      txt: 'Tip: letters snap your line. Keep loops small while a cursor is firing.',
      paint: 'Tip: pixels never snap your line. Let them bunch up, then loop them all.',
      viewport: 'Tip: In phase 2, loop XYZ before EXTRUDE or strike just after an attack.',
    },
    stamps: {
      unerased: { name: 'UNERASED', how: 'take no hits' },
      bigLoop: { name: 'BIG LOOP', how: (count) => `cut ${count} in one loop` },
      closeShave: { name: 'CLOSE SHAVE', how: (count) => `${count} close calls` },
    },
  },

  pause: {
    head: 'PAUSED',
    resume: `${KEYS.pause} or ${KEYS.pauseAlt} to resume`,
  },

  // Route mode (route.js): the opt-in course with a map between rooms. The default run shows none of this.
  route: {
    title: {
      chip: 'ROUTE MODE', on: 'ON', off: 'OFF', key: KEYS.restart,
      route: 'TXT.EXE  /  PAINT.EXE  /  VIEWPORT   ·   CHOOSE A FILE IN EACH',
      note: 'In each program you choose your next file. Scores are kept apart.',
      best: (score) => `ROUTE BEST ${n(score)}`,
    },
    // The six kinds of file. A kind is always shown as an icon and these words together, never by colour alone.
    kinds: {
      damaged: 'DAMAGED FILE', corrupt: 'CORRUPT FILE', cache: 'TOOL CACHE',
      popup: 'SYSTEM POPUP', save: 'SAVE POINT', locked: 'LOCKED FILE',
    },
    // [name, what it holds]. Risk, the kind of reward and the ink restored are told; spawn numbers are not.
    nodes: {
      txt: ['TXT.EXE', 'Text and cursors'],
      blink: ['Blink Twice', 'Two cursors   ·   1 supply'],
      margin: ['Quiet Margin', (ink) => `No combat   ·   +${ink} ink`],
      paint: ['PAINT.EXE', 'Same destination'],
      storm: ['Brush Storm', 'Bullet pressure   ·   1 relic'],
      desk: ['Repair Desk', (ink) => `No combat   ·   +${ink} ink`],
      landing: ['Landing', 'VIEWPORT   ·   Same destination'],
      cubes: ['Crossed Cubes', 'Cube pressure   ·   1 relic'],
      plane: ['Safe Plane', (ink) => `No combat   ·   +${ink} ink`],
      boss: ['Locked Eraser', 'Same destination'],
    },
    // What a room asks for, in place of its program's own line in the header.
    hints: {
      BLINK: 'The scrollbar wipes letters, never a cursor',
      STORM: 'Loop the eye to wipe the shots',
      LANDING: 'Loop the cubes before the Eraser lands',
      CUBES: 'Loop cubes, or raise a pillar on them',
    },
    count: (done, goal) => `${done} / ${goal}`,
    map: {
      crumb: (fork, forks) => `DOTGEVO  /  WORKSPACE ROUTE  /  FORK ${fork} OF ${forks}`,
      head: (program) => `${program}  /  Choose your next file`,
      ink: (ink, max) => `INK ${ink} / ${max}`,
      shield: (shield) => `SHIELD ${shield}`,
      fold: (name) => `Fold: ${name}`,
      noFold: 'No fold yet',
      kit: 'ROUTE KIT', relic: 'RELIC', item: 'SUPPLY', empty: 'Empty',
      controls: `W / S or ${KEYS.moveAlt} to select   ·   ${KEYS.dash} or ${KEYS.retry} to open   ·   Or click a file`,
      use: `${KEYS.dash} or ${KEYS.retry} to use it now`,
      auto: 'Used by itself when the next fight begins',
      full: 'Ink is already full',
      held: 'Works by itself in every fight',
    },
    reward: {
      layer: 'CORRUPT FILE CLEARED',
      title: 'Take a Relic',
      note: 'One relic. It stays until this run ends.',
      controls: `A / D or ${KEYS.moveAlt} to select   ·   ${KEYS.dash} or ${KEYS.retry} to take   ·   Or click a relic`,
    },
    // [name, tag, line, line]
    relics: {
      tracing: ['Tracing Paper', 'Line', 'Once per fight, your line shrugs', 'off a shot that would cut it.'],
      ruler: ['Cutting Ruler', 'Wall', 'Your PAINT loop stands as a wall', 'and stops the first shot of a fight.'],
      flap: ['Fold Flap', 'Shield', 'The first loop that cuts in a', 'fight adds 6 shield.'],
    },
    // [name, tag, what it does]
    items: {
      cartridge: ['Ink Cartridge', 'Use on the map', (ink) => `Restores ${ink} ink. Ink over the limit is lost.`],
      clip: ['Paper Clip', 'Next fight', (s) => `Your first line of the next fight lasts ${s}s longer.`],
    },
    notice: {
      room: (kind, name) => `${kind}  ·  ${name}`,
      tracing: 'TRACING PAPER · Line saved',
      ruler: 'CUTTING RULER · Shot stopped',
      flap: (shield) => `FOLD FLAP · +${shield} SHIELD`,
      clip: 'PAPER CLIP · First line lasts longer',
      repair: (ink) => (ink > 0 ? `SAVE POINT · +${ink} INK` : 'SAVE POINT · Ink already full'),
      found: (name) => `FOUND · ${name}`,
      took: (name) => `RELIC · ${name}`,
      cartridge: (ink) => `INK CARTRIDGE · +${ink} INK`,
    },
    result: {
      level: (name) => `Route  ·  ${name}`,
      path: (names) => `Route   ${names}`,
      kit: (names) => `Kit   ${names}`,
      best: (score) => `ROUTE BEST ${n(score)}`,
    },
    pause: (names) => `Route kit   ·   ${names}`,
  },
};

/** Every string in COPY, with sample arguments filled in: `[path, text]` pairs for tests and reviews. */
export function allCopy(node = COPY, path = 'COPY') {
  if (typeof node === 'string') return [[path, node]];
  if (typeof node === 'function') {
    const sample = path === 'COPY.rip' ? [COPY.windows.paint] : [8, 8, '0:00.0'];
    return allCopy(node(...sample), path);
  }
  if (Array.isArray(node)) return node.flatMap((v, i) => allCopy(v, `${path}[${i}]`));
  if (node && typeof node === 'object') return Object.entries(node).flatMap(([k, v]) => allCopy(v, `${path}.${k}`));
  return [];
}
