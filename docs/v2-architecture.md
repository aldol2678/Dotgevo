# DOTGEVO v2.0 — core architecture (ARK's part, done by Claude for Aldol, 12-10)
> Studio branch update: see [ink, shields and augments](gdd/v2-ink-and-augments.md). The original v2.0 notes below predate these changes. The `augment` mode freezes the simulation while `build-ui.js` displays the three choices from `augments.js`. `transition.js` draws the two material changes.

The GDD v2.0 reboot plays one action from start to finish: wrap a loop of ink round enemies, bullets or UI on
the canvas and everything inside is cut out at once. This note is the engineering side; the rules belong in
`docs/gdd/gdd-v2.0.md` (Athena).

## Run it

- `games/jeomjeom/index.html` loads v2. The previous `v2.html` link forwards here with its query and fragment.
  The v1 game and its browser regression checks use `v1.html`.
- QA URL flags: `?seed=N`, `?window=0|1|2` (start in TXT/PAINT/VIEWPORT), `?god=1` (no ink loss), `?bot=1`
  (lasso bot plays), `?speed=1..8` (simulation N× real time), `?difficulty=easy|normal|hard` (for this visit;
  otherwise the level chosen last time), `?toolcombo=0` (a run without the experimental PAINT tool combo, never recorded).
- `window.__dotgevoV2`: `getDebugState()`, `bot(on)`, `god(on)`, `setWindow(i)`, `speed(n)`, `restart()`, `log`, `best()`,
  `difficulty(level)` (title only), `records()` (best and stamps of every level);
  what loaded: `sprites()` / `spritesReady`, `bg()` / `bgReady`, `models()` / `modelsReady`, `layer3d()` / `layerReady` (3D layer on or off, frames drawn per kind).

## Files (`games/jeomjeom/src/v2/`)

| File | Job | DOM |
|---|---|---|
| `lasso.js` | The trail and its two closes (`cross`, `snap`), lifted from v1 `stage2d.js`; inside tests; trail cuts; grazes | no |
| `core.js` | `CoreGame`: one fixed-step simulation for all three windows. Emits `events` for drawing and sound | no |
| `windows.js` | Every kind of thing (`KINDS`) and the three windows (`WINDOWS`): spawns, UI weapons, exit, boss | no |
| `bot.js` | Lasso bot for tests and QA | no |
| `copy.js` | Every word on screen (`COPY`) and the keys it may name (`KEYS`). `render.js` and `windows.js` write no text of their own | no |
| `difficulty.js` | Easy / Normal / Hard: `tuningFor` lays `balance.json` → `v2.DIFFICULTY.<level>` over the shared numbers (Normal is the file as written), and `toolPointer` picks the tool Easy points at | no |
| `summary.js` | What the result screen says about a run: best score and stamps per difficulty (storage passed in), time per window, which tip | no |
| `bg.js` | Window background photos (`assets/v2/bg/<window>.jpg`, listed in `index.json`); a missing one leaves the solid page colour | loader only |
| `models.js` | GLB models by kind (`assets/v2/models/<kind>.glb`, listed in `index.json`); three.js and its loaders are imported only when the list is not empty | loader only |
| `layer3d.js` | VIEWPORT's three.js layer: draws those GLBs through a camera matched to `camera.js` (`matchBoardCamera`), one model at a time, rendered into a small tile round it (`tileAround`) and stamped onto the 2D canvas in painter's order. Off (no WebGL2, lost context, no model) → the 2D sprite is drawn | pure maths + WebGL |
| `camera.js` | VIEWPORT camera: board point → screen. Tilt 0 = flat (identity) | no |
| `sprites.js` | Pixel sprites by kind (`assets/v2/sprites/<key>.png`, listed in `index.json`); `spriteKey` picks a colour variant first | loader only |
| `render.js` | Canvas2D: window chrome, entities (`SPRITES`, keyed by kind so pixel art can replace them), fx, HUD | yes |
| `main.js` | Browser entry: input, 60 Hz loop, ElevenLabs sound (v1 `audio.js`), QA contract | yes |

All numbers live in `balance.json` → `v2`. The design is `docs/gdd/gdd-v2.0.md`; its acceptance criteria 53–70 name the test that covers each.

## Decisions

- **Everything runs on a flat board.** The VIEWPORT window tilts the camera only; capture, cut and hit rules
  are the same 2D code in every window. A three.js layer (Meshy boss/gizmo GLBs) can be added on top later
  with the same camera; `GLTFLoader` + `DRACOLoader` are vendored under `vendor/three/0.187.0/examples/jsm/`
  and `src/v2/models.js` loads the GLBs listed in `assets/v2/models/index.json` (boss, gizmo); `src/v2/layer3d.js` draws them.
- **Rules filled in where the GDD v2.0 post was silent** (proposals; the GDD owner can change them):
  - Each body hit resets the stroke. Shield absorbs damage first, then ink. A hit at zero remaining
    ink ends the run. The first projectile to touch a stroke is spent and marks it orange. Further
    projectiles can cut that same stroke. Carets and eraser attacks bypass this protection.
  - Window exit: catching things fills the TEAR gauge; full, the exit appears (TXT: Find box, PAINT: New 3D
    Layer). Only TXT auto-fills at its soft cap. In either window, an exit left alone for 15 s grows and comes to
    the player.
  - VIEWPORT: `Extrude` is on the floor beside the player from the first frame and the eraser boss arrives a
    second later (HP 6). A pillar hit and a loop enclosing the entire boss each deal one damage.
    The second phase starts at three HP. See the [v2.2.2 balance report](viewport-v2.2.2.md).
  - Feel: a cut stops 0.1 s + 0.008 s per extra catch (max 0.16 s); shake grows with the catch; 4+ hostile in
    one loop bursts an ink blast that takes everything hostile nearby; a close call (danger within 60 px when
    the loop closes) ×1.5; a graze scores once per thing; Space dashes (cuts small things it passes through)
    and a Space pressed during a hitstop is kept.
  - Move with WASD/arrows, dash with Space, mute with M and pause with P/Esc.
    After the result lock, R or Enter starts a new run and Esc returns to the title. Ctrl/Cmd combinations are never taken (Ctrl+F stays the browser's).
- **Absorbed from v1:** `audio.js` + ElevenLabs files, `particles.js`, `rng.js`; the loop rules of
  `stage2d.js` (moved into `lasso.js`, not imported, because `stage2d.js` is bound to the v1 engine).
  Not used by v2: the v1 engine and its stages, fold/origami, diamonds/shelf, completeness gauge, circuit gate,
  augments, titles, stamps. They stay in the repo until the switch.

## The first ten seconds

Someone who has only read the title has to get a first cut without being told twice.

- **A line to loop beside the player.** TXT opens with a short line of text reading `loop around me` 170 px
  from the start point (`starter: true`). Until the first cut, `render.js` (`_guides`) puts a marching ring
  round it with `WALK A LOOP AROUND IT`. The ring stays on that line and moves to another only when the line
  is gone or another is much nearer. Catching a line's centre is enough, so the ring is short however long
  the line is.
- **Closing a loop.** The dial at the oldest point tracks its remaining lifetime. The blue
  ring uses the active snap radius. The first target asks the player to return only once it lies
  inside the prospective loop. Both indicators follow the selected pen upgrades.
- **First enemy.** The first cut or 12 seconds of play starts a 1.5 second spawn countdown.
  A missed loop or fading stroke adds three seconds to the 12 second limit once. The countdown
  pauses during the tool offer. The first cursor introduces the danger from flying letters.
- **Feedback.** An empty loop shows `nothing inside`. The first expiry on a long enough stroke emits
  `trailFade`. A single notice slot prioritizes player damage over cuts, nicks and fading.
  During a PAINT blast the player draws above the particles with a double outline for half a second.
- **Progress.** The status bar shows the TEAR percentage and the upcoming exit. At full charge
  it prompts the player to loop that exit.
- **UI objects say what they do.** One line under each UI kind (`UI_HINT`) until the player has looped that
  kind once in the run (`game.usedUi`, also in `getDebugState().usedUi`); exits always say
  `loop it to tear out`. When the exit opens it is announced on the spot, and a chevron beside the player
  points at it while it is more than 220 px away.

With real keys in headless Chromium, walking a box round the marked line gives the first cut at about 3.4 s
(seeds 1, 7, 12). That is a script doing what the screen says, not a person.

## PAINT stability (v2.2.1)

- Brushes fire three shots every 2.8 seconds. The stroke ignores paint for 0.35 seconds after
  absorbing a shot and 0.65 seconds after a cut. Passing shots can still hit the player.
- Direct loops around at least three enemies add half their count rounded down to TEAR.
  Capturing 3, 5 or 8 enemies grants 0.3, 0.5 or 0.7 seconds of protection after hitstop.
  Bullets, tools and secondary blast kills do not count toward these thresholds.
- Direct enemy TEAR scales to 1.5× at 60 seconds and 2× at 80 seconds. At 80 seconds
  pixel spawning returns to its initial interval. The timer never awards points.
- At 100 seconds the gauge gets a temporary 80% floor. Other earnings replace this credit
  until they exceed it. Looping a pixel or brush completes the gauge immediately at that point.
  Earning 50 TEAR independently also opens the exit. The player still loops the exit to leave.
- Opening the exit clears paint shots and pushes pixels out of a 180 px radius. One second
  of player protection, two seconds without brush fire and three without new pixels give
  the player room to close a loop. The population cap is 24 including the last group.
- Inspect `getDebugState().tearSources` for window-local credits. The HUD totals dash
  progress at the end of each dash. Run `node tools/paint-balance.mjs` to compare fan
  sizes with the same 40 seeds at two input cadences. Pass a game directory as its first
  argument to test another checkout. These are automated PAINT starts with no cards.

## Fold discovery (v2.2)

PAINT uses the right end of the tool row for the first wall example, a live silhouette and the
first fold's effect. The pause panel still lists all three patterns. On the way into VIEWPORT,
the offer mentions the PAINT imprint only when the player actually made one.

`fold-preview.js` samples a straight trip back to the ring at most 20 times per game second.
It replays the normal trail updates on a private copy, including expiry, snap radius and crossing,
then calls the same `pattern` classifier as a real capture. Current target positions stay fixed.
Turning, dashing, a moving foe or an incoming shot can change the outcome. A prediction needs two
matching samples. Bullets and tools alone cannot trigger a fold, and an enclosed exit takes priority.

A PAINT blast draws debris under active targets and outlines remaining threats for half a second.
The result screen selects one tip using changes since the current window opened. An open exit
takes priority over technique advice. Cleared runs keep their stamps.

## Pixel sprites

`render.js` draws every kind in code (`SPRITES[kind]`). A kind switches to a PNG when
`assets/v2/sprites/<key>.png` is in the repo **and** its key is in `assets/v2/sprites/index.json`
(`"sprites": ["findbox", "brush", "brush_cobalt", ...]`). Unlisted kinds stay code-drawn, so assets can land
one at a time. The PNG is drawn at its natural size, centred on the entity, with smoothing off; the dashed
pulse ring of UI kinds, the brush's sway, the growing exit and the boss's stun shake are kept.
`window.__dotgevoV2.sprites()` lists the sprites in use.

In the build now: Duri's pack `dotgevo-v2-sprites` 1.0.0 (2026-12-10), 11 PNGs — `scrollthumb`, `findbox`,
`brush` (vermilion) + `brush_cobalt` + `brush_ochre`, `tool_eraser`, `layer_eye`, `layer_lock`, `new3d`,
`extrude`, `gizmo`. They use the `PALETTE` of `src/rng.js`, 1 px = 1 game unit, binary alpha. The caret in
`findbox.png` is still, so `render.js` covers it every other half second to keep the blink.
Still code-drawn: text lines, carets, glyphs, pixels, paint, cubes, crumbs, the boss.

## Notes from QA (Instinct, 8405d03)

- **`cross` close never fires in play; that is expected.** With a trail point every 12 px and a 40 px snap,
  the tip snaps to an older point a step before it could cross it. `snap` is the close players get (it shuts
  the loop slightly early, which is the generous side); `cross` stays as a safety net for a tighter snap.
  No rule reads `closedBy`.
- **Boss telegraph event** was lost because its payload had a `type` field that replaced the event's own.
  `emit` now keeps `type` and `t`; the payload field is `attack` (`rub` | `crumbs` | `summon`), and the
  telegraph sound plays. `summon` also emits when the cubes arrive.

## Baseline (bot, not people)

Node, 30 seeds, `LassoBot` with simple dodging: in god mode all 30 clear, median 2:16
(TXT 29 s, PAINT 57 s, VIEWPORT 46 s; slowest PAINT 95 s). Without god mode the bot clears 11/30
(deaths: PAINT 10, VIEWPORT 9). Human time and feel are not measured yet.

Up to `33e5c62` it was 2:25 (29 / 61 / 50 s, slowest PAINT 130 s) and 9/30. Two things changed at once after
that. PAINT and VIEWPORT now open already populated (`PAINT.OPEN_*`, `VIEWPORT.OPEN_*`: swarms, a brush, two
tools; EXTRUDE beside the player, three cubes). And the bot changed: with the fuller opening, one seed showed
the old bot circling the PAINT exit for the whole 600 s, pushed off its circle by a swarm it never cut, so a
UI target that has not closed after 8 s is now walked shut without dodging bodies (bullets are still dodged).
The new bot on the old game gives 2:21 (29 / 55 / 49 s, slowest PAINT 105 s) and 9/30: most of the gap to
the old numbers is the bot, and the opening itself moves VIEWPORT by about 3 s (EXTRUDE is there from the start).

Up to `5fd0f60` the same run gave 2:27 (31 / 63 / 48 s, slowest PAINT 105 s) and 12/30. The gentler TXT
opening moved the start of every run, and the rest follows from that: no PAINT or VIEWPORT rule changed.
The spread between the two is the size of the noise in this bot, so neither number says the game got
harder or easier.

## Fold Studio (Ark's asset pack, 2026-12-12)

Assets live in `games/jeomjeom/assets/v2/fold/`: `art/` 14 WebP, `mesh/` 5 GLB + `index.json`, `sfx/` 8 MP3
(771,096 bytes). Only files the code names are shipped (`v2-fold-allies.test.mjs` checks the folders against the
code). Left out: `sentry.webp` / `sentry.glb` (no fixed turret yet), the pack's README, manifest, `Sheet.jpg`,
`Listen.mp3` and the originals ZIP.

| File | Part |
|---|---|
| `fold-assets.js` | Lazy WebP loader, tinted masks (`torn`, `splash`), the watercolor sheet turned into an alpha stain |
| `fold-art.js` | Finish sheets cut into each facet and card, the 15 px chip with its own edge, 2D silhouettes, `drawFolds` |
| `fold-fx.js` | Moments that outlive a frame: emerge from the cut, unfold crease, torn, splash, gold glint, hanji disc, prism band, the VIEWPORT rise |
| `fold-sounds.js` | Which cue a batch of core events plays (pure, unit-tested) |
| `layer3d.js` → `PROP_FIT`, `addProps`, `drawProp` | Companion GLBs in the same tile renderer, apart from the board entities |

- **Finishes.** Gold flashes only on `foldBlock.reflect` (a shot that really went back). Watercolor is multiplied on
  facets; its slow field is the stain masked to the real radius (alpha from darkness, so it also shows on the dark
  VIEWPORT page). Hanji shows a disc only when shield was gained. Hologram draws the second pulse as a prism band.
- **Masks.** `torn`: the player's shield breaking, the wall's last guard, a blocked shot (small), and the edge of an
  unfolded sheet. `splash`: a kill by a fold, 0.3 s. `tape`: card decoration only.
- **VIEWPORT rise.** The carried fold (`fold.carried`) stands up over 1.35 s: paper stairs fold out, the flat
  silhouette cross-fades into the GLB while it un-presses and turns. Butterfly and dragon are tinted mint and
  vermilion to match their 2D art; the butterfly stays front-on, leaned to the camera. Planes and the wall keep their
  code-drawn folds. GLBs are static: bob, turn, press and the butterfly's width "flap" are code.
- **Loading.** No companion GLB is fetched until the 3D layer is known to work and the run has reached PAINT
  (the first window that can fold), so the title, TXT and a browser without WebGL download none. The VIEWPORT
  change never waits for them. With the allies off only `crane` and `stairs` are fetched.
- **A failed stamp.** If drawing a companion throws, `drawProp` restores the 2D canvas state in `finally`, takes
  every companion out of the scene (`_dropProps`) and keeps them 2D for the session; the boss and gizmo go on in 3D.
- **Fallbacks.** No WebGL, a lost context or a GLB still loading: the same-named WebP. No WebP: a plain folded
  diamond. `prefers-reduced-motion`: no rise, no growth or flip, marks simply fade.
- **Sound.** `AudioSystem.playFoldCue` goes through `_playMp3`, so mute, pause and volume behave as for every other
  clip. Cues: `air-wing` first triangle pulse, `bulwark` first square pulse, `block` once per batch, `reflect`
  instead of `block`, `wash` when a watercolor fold appears, `hanji` only for shield really gained, `prism` the second
  pulse, `unfold` on natural expiry (`unfolded` is not emitted by a restart or a new window). Unchanged: the crane's
  `sfx-12-voice-wave`, the window tear, the boss landing. `plane-to-crane.wav` was reviewed for the window change
  and left out: the tear and the narration line already play there.
- The sponsor folder `sponsors/elevenlabs/` is untouched (19 MP3, 522,051 bytes). The eight new cues are game-ready
  re-encodes and sit under `assets/`, not with the sponsor originals.

### Extra allies — PROPOSAL, not final, OFF by default

`FOLD.ALLIES.ENABLED` is `false`: the default run has the art (finishes, fold moments, the rise of the plane, wall
or crane) and none of the support effects below, so the base route can be compared with them. `?allies=1` (or
`__dotgevoV2.allies(true)`) turns them on for QA; such a run is never recorded as a best score.

Numbers are in `balance.json` → `v2.FOLD.ALLIES`. The three shapes are unchanged; at most one extra ally joins a fold
the player earned, in this order when several apply.

| Ally | Joins when (proposal) | Does | Cap (proposal) |
|---|---|---|---|
| Dragon | VIEWPORT, all three shapes folded this run, loop of 3+ enemies | Hunts 4 foes, stops 6 shots, wounds the Eraser by 1 | Once a run; never when the Eraser has 1 HP (no last hit), uses the boss's own hit cooldown |
| Butterfly | Ink ≤ 50 | +4 ink, +5 shield at the first pulse | One gift a fold, 2 butterflies a window |
| Fox | From the 3rd fold of a run, loop of 2+ enemies | Hunts 2 foes, carries 2 ink each back to the player | 8 ink a window |

No ally closes a loop, folds, feeds the loop-heal counter or the combo. Stairs are used only for the VIEWPORT rise.
The sentry (fixed support) is a candidate and is not in the build.

## Tests

- `v2-fold-allies.test.mjs`: allies off by default, ally unlocks, caps, bounded healing, no last hit on the boss, restart reset, cue rules, shipped files, and the boss frame right after a failed companion stamp.

- `games/jeomjeom/tests/v2-lasso.test.mjs`, `v2-core.test.mjs`, `v2-sprites.test.mjs` (run with the other unit tests).
- `v2-copy.test.mjs`: the wording rules (English, one verb, guide length, only real keys, no text written outside `copy.js`).
- `v2-layer3d.test.mjs`: the 3D camera lands board points on the same pixel as the board camera, at every tilt; a tile lands where the full view would.
- `v2-result.test.mjs`: best score with working, blocked and missing storage; stamps; window times; the fail tip.
- `v2-difficulty.test.mjs`: Normal is `balance.json` as written; only the listed numbers differ per level; an older
  `balance.json` plays every level as Normal; Easy's line and pointer; Hard's flankers and bonus caps; records per level.
- `v2-tool-combo.test.mjs`: the PAINT tool combo (longer tool, TEAR once per loop, caps, no score, the three ways it is off).
- `tests/v2_smoke.py`: first key, a square drawn with real keys, sprites, bot through all three windows at 4×,
  difficulty chosen on the title by key and by click and kept for the next visit; a best saved before levels shown as the
  Normal best; Easy and Hard PAINT; the new scripts with an older cached `balance.json`;
  a lost run's result screen with its best score and restart on R; listed assets load and the 3D layer draws (models fit the tile);
  the run plays with every asset missing, and with no WebGL (one warning, no console error).
  Fold Studio: cues with a play spy (wall, reflect not block, unfold, nothing when muted or restarted), pause,
  the dragon standing up in VIEWPORT, the same without WebGL, and with reduced motion; the default run without
  allies; no GLB request without WebGL or before PAINT, and a held download not blocking VIEWPORT; a companion
  stamp made to throw (boss keeps drawing, canvas state stack does not grow).
  Locally, `CHROMIUM_PATH=<chrome-headless-shell>` points it at a preinstalled browser.

## TXT pacing and release checks

Directly enclosing a text line earns 0.75 TEAR. Scrolling it away earns 0.5.
The goal stays at 8. After 45 seconds FIND opens even if the goal is unmet.
The player still has to enclose FIND. Run `node tools/txt-balance.mjs` from
the repository root to compare 40 seeds per steering interval and scroll
preference. Times cover successful runs only. Hits and trail cuts cover all runs.

After changing game modules or balance.json, run
`node games/jeomjeom/tools/version-modules.mjs` and commit the updated
index.html with the sources. The entry script, local module imports and balance
request share a content hash. The release test checks for a stale map and
the Chromium smoke test checks the requested URLs across a warm reload.

## Difficulty and the PAINT tool combo (2026-12-13)

- Three levels, chosen on the title with `1` / `2` / `3` or a click. Normal plays `balance.json` → `v2` as written.
  `v2.DIFFICULTY.easy` and `.hard` list only what they replace; `difficulty.js` merges a block key by key.
- Records: Normal keeps `dotgevo_v2_best` (so a best saved before levels existed is the Normal best) and
  `dotgevo_v2_stamps`; Easy and Hard add `_easy` / `_hard`. The level chosen last is `dotgevo_v2_difficulty`.
- `PAINT.TOOL_COMBO` is an experiment that is on by default: `ENABLED: false` restores the previous rule.
- Numbers, bot comparisons and what is still a proposal: `docs/next-patch-2026-12-13.md`.
- Normal alone has PAINT tools arrive every 15 s (`PAINT.TOOL_EVERY_S`; Easy and Hard keep 13) to offset the combo.
- Probes share `tools/lib/sim.mjs`: `tools/txt-candidates.mjs`, `tools/paint-tools.mjs`, `tools/paint-tool-frequency.mjs`, `tools/difficulty-balance.mjs`,
  `tools/viewport-balance.mjs` (`--md` prints Markdown tables; a path argument runs another checkout).
