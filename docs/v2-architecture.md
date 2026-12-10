# DOTGEVO v2.0 — core architecture (ARK's part, done by Claude for Aldol, 12-10)

The GDD v2.0 reboot plays one action from start to finish: wrap a loop of ink round enemies, bullets or UI on
the canvas and everything inside is cut out at once. This note is the engineering side; the rules belong in
`docs/gdd/gdd-v2.0.md` (Athena).

## Run it

- `games/jeomjeom/v2.html`, next to the v1 game at `index.html`. v1 and its CI stay untouched until v2 runs
  end to end; then `index.html` switches to v2 (target 12-14).
- QA URL flags: `?seed=N`, `?window=0|1|2` (start in TXT/PAINT/VIEWPORT), `?god=1` (no ink loss), `?bot=1`
  (lasso bot plays), `?speed=1..8` (simulation N× real time).
- `window.__dotgevoV2`: `getDebugState()`, `bot(on)`, `god(on)`, `setWindow(i)`, `speed(n)`, `restart()`, `log`.

## Files (`games/jeomjeom/src/v2/`)

| File | Job | DOM |
|---|---|---|
| `lasso.js` | The trail and its two closes (`cross`, `snap`), lifted from v1 `stage2d.js`; inside tests; trail cuts; grazes | no |
| `core.js` | `CoreGame`: one fixed-step simulation for all three windows. Emits `events` for drawing and sound | no |
| `windows.js` | Every kind of thing (`KINDS`) and the three windows (`WINDOWS`): spawns, UI weapons, exit, boss | no |
| `bot.js` | Lasso bot for tests and QA | no |
| `camera.js` | VIEWPORT camera: board point → screen. Tilt 0 = flat (identity) | no |
| `render.js` | Canvas2D: window chrome, entities (`SPRITES`, keyed by kind so pixel art can replace them), fx, HUD | yes |
| `main.js` | Browser entry: input, 60 Hz loop, ElevenLabs sound (v1 `audio.js`), QA contract | yes |

All numbers live in `balance.json` → `v2`.

## Decisions

- **Everything runs on a flat board.** The VIEWPORT window tilts the camera only; capture, cut and hit rules
  are the same 2D code in every window. A three.js layer (Meshy boss/gizmo GLBs) can be added on top later
  with the same camera; `vendor/three` still needs `GLTFLoader` for that.
- **Rules filled in where the GDD v2.0 post was silent** (proposals; the GDD owner can change them):
  - Hurt: an enemy body or bullet touching the player dot costs 1 ink (3 total; 0 ends the run) and drops the
    loop being drawn. Touching the *line* does not hurt: bullets, carets, the boss and its rub cut the line
    there, and a bullet is spent on the cut. Swarmers (pixels, cubes) and fodder (text lines) never cut.
  - Window exit: catching things fills the TEAR gauge; full, the exit appears (TXT: Find box, PAINT: New 3D
    Layer). Past the window's soft cap the gauge fills itself; an exit left alone for 15 s grows and comes to
    the player.
  - VIEWPORT: the eraser boss arrives at once (HP 5). Looping `Extrude` raises an ink pillar under it (1 hit);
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

## Baseline (bot, not people)

Node, 30 seeds, `LassoBot` with simple dodging: in god mode all 30 clear, median 2:27
(TXT 31 s, PAINT 63 s, VIEWPORT 48 s; slowest PAINT 105 s). Without god mode the bot clears 12/30 and
mostly dies at the boss. Human time and feel are not measured yet.

## Tests

- `games/jeomjeom/tests/v2-lasso.test.mjs`, `v2-core.test.mjs` (run with the other unit tests).
- `tests/v2_smoke.py`: first key, a square drawn with real keys, bot through all three windows at 4×.
  Locally, `CHROMIUM_PATH=<chrome-headless-shell>` points it at a preinstalled browser.
