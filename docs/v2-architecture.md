# DOTGEVO v2.0 — core architecture (ARK's part, done by Claude for Aldol, 12-10)

The GDD v2.0 reboot plays one action from start to finish: wrap a loop of ink round enemies, bullets or UI on
the canvas and everything inside is cut out at once. This note is the engineering side; the rules belong in
`docs/gdd/gdd-v2.0.md` (Athena).

## Run it

- `games/jeomjeom/index.html` loads v2. The previous `v2.html` link forwards here with its query and fragment.
  The v1 game and its browser regression checks use `v1.html`.
- QA URL flags: `?seed=N`, `?window=0|1|2` (start in TXT/PAINT/VIEWPORT), `?god=1` (no ink loss), `?bot=1`
  (lasso bot plays), `?speed=1..8` (simulation N× real time).
- `window.__dotgevoV2`: `getDebugState()`, `bot(on)`, `god(on)`, `setWindow(i)`, `speed(n)`, `restart()`, `log`, `best()`;
  what loaded: `sprites()` / `spritesReady`, `bg()` / `bgReady`, `models()` / `modelsReady`, `layer3d()` / `layerReady` (3D layer on or off, frames drawn per kind).

## Files (`games/jeomjeom/src/v2/`)

| File | Job | DOM |
|---|---|---|
| `lasso.js` | The trail and its two closes (`cross`, `snap`), lifted from v1 `stage2d.js`; inside tests; trail cuts; grazes | no |
| `core.js` | `CoreGame`: one fixed-step simulation for all three windows. Emits `events` for drawing and sound | no |
| `windows.js` | Every kind of thing (`KINDS`) and the three windows (`WINDOWS`): spawns, UI weapons, exit, boss | no |
| `bot.js` | Lasso bot for tests and QA | no |
| `dmath.js` | `sin`, `cos`, `atan`, `atan2`, `hypot` built from `+ - * /` and `sqrt` only, so they give the same bits in every engine. The four files above use these and never `Math.sin` and friends | no |
| `copy.js` | Every word on screen (`COPY`) and the keys it may name (`KEYS`). `render.js` and `windows.js` write no text of their own | no |
| `summary.js` | What the result screen says about a run: best score (storage passed in), stamps, time per window, which tip | no |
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
  - Hurt: an enemy body or bullet touching the player dot costs 1 ink (3 total; 0 ends the run) and drops the
    loop being drawn. Touching the *line* does not hurt: bullets, carets, the boss and its rub cut the line
    there, and a bullet is spent on the cut. Swarmers (pixels, cubes) and fodder (text lines) never cut.
  - Window exit: catching things fills the TEAR gauge; full, the exit appears (TXT: Find box, PAINT: New 3D
    Layer). Past the window's soft cap the gauge fills itself; an exit left alone for 15 s grows and comes to
    the player.
  - VIEWPORT: `Extrude` is on the floor beside the player from the first frame and the eraser boss arrives a
    second later (HP 5). Looping `Extrude` raises an ink pillar under it (1 hit);
    enclosing the whole boss also hits; looping the XYZ gizmo locks it for 2.5 s.
  - Feel: a cut stops 0.1 s + 0.008 s per extra catch (max 0.16 s); shake grows with the catch; 4+ hostile in
    one loop bursts an ink blast that takes everything hostile nearby; a close call (danger within 60 px when
    the loop closes) ×1.5; a graze scores once per thing; Space dashes (cuts small things it passes through)
    and a Space pressed during a hitstop is kept.
  - Keys: WASD/arrows, Space, R, M, P/Esc. Ctrl/Cmd combinations are never taken (Ctrl+F stays the browser's).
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
- **Nothing cuts the line yet.** No caret spawns before the first cut, or before `TXT.CARET_GRACE_S` (7 s)
  if the cut does not come. The first caret follows the first cut by 0.8 s.
- **A miss says so.** A closed loop with nothing in it shows `nothing inside`.
- **UI objects say what they do.** One line under each UI kind (`UI_HINT`) until the player has looped that
  kind once in the run (`game.usedUi`, also in `getDebugState().usedUi`); exits always say
  `loop it to tear out`. When the exit opens it is announced on the spot, and a chevron beside the player
  points at it while it is more than 220 px away.

With real keys in headless Chromium, walking a box round the marked line gives the first cut at about 3.4 s
(seeds 1, 7, 12). That is a script doing what the screen says, not a person.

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

## Same seed, same run, in every engine

`Math.sin`, `Math.cos`, `Math.atan2` and `Math.hypot` are allowed to differ in the last digit between
JavaScript engines, and they do: Node 22 gives `Math.sin(2.5) = 0.5984721441039564`, Chromium 158 gives
`…565`. A fight amplifies that. Before `dmath.js`, the same 60 seeds with the same bot were won 16 times in
Node 22 and 21 times in Chromium 158 (45 of the 60 runs differed, 19 of them in who won), so a number measured in
one engine could not be checked in another, and a shared `?seed=` link was not the same run in two browsers.

The simulation now takes its trig from `dmath.js`. With it the 60 seeds give the same row in both engines
(26 wins), and `tests/v2_smoke.py` plays 18 bot runs in Node and in the browser and compares a hash of every
tick. `v2-dmath.test.mjs` fails if a simulation file calls an engine-dependent `Math` function again.
Drawing code may keep using `Math.*`: it does not feed back into the run.

The three win counts (16, 21, 26) are the same game. That spread is the noise of this bot; a balance
change has to move the count by more than that before it means anything.

## Baseline (bot, not people)

Any engine, 30 seeds, `LassoBot` with simple dodging: in god mode all 30 clear, median 2:15
(TXT 29 s, PAINT 51 s, VIEWPORT 45 s; slowest PAINT 105 s). Without god mode the bot clears 13/30
(deaths: PAINT 11, VIEWPORT 6). Human time and feel are not measured yet.

Before `dmath.js` the same run in Node 22 gave 2:16 (29 / 57 / 46 s, slowest PAINT 95 s) and 11/30
(PAINT 10, VIEWPORT 9). No rule changed between the two: the difference is the last digit of the trig.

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

## Tests

- `games/jeomjeom/tests/v2-lasso.test.mjs`, `v2-core.test.mjs`, `v2-sprites.test.mjs` (run with the other unit tests).
- `v2-copy.test.mjs`: the wording rules (English, one verb, guide length, only real keys, no text written outside `copy.js`).
- `v2-layer3d.test.mjs`: the 3D camera lands board points on the same pixel as the board camera, at every tilt; a tile lands where the full view would.
- `v2-result.test.mjs`: best score with working, blocked and missing storage; stamps; window times; the fail tip.
- `v2-dmath.test.mjs`: the trig stays within a few last-place units of `Math.*`, answers the edge cases the same way, keeps its recorded fingerprint, and no simulation file calls an engine-dependent `Math` function.
- `v2-run-digest.mjs` (a helper, not a test): bot runs reduced to one hash each; prints JSON in Node and returns the same in a browser.
- `tests/v2_smoke.py`: first key, a square drawn with real keys, sprites, bot through all three windows at 4×,
  a lost run's result screen with its best score and restart on R; listed assets load and the 3D layer draws (models fit the tile);
  the run plays with every asset missing, and with no WebGL (one warning, no console error);
  18 bot runs hash the same in Node and in the browser (skipped when `node` is not installed).
  Locally, `CHROMIUM_PATH=<chrome-headless-shell>` points it at a preinstalled browser.
