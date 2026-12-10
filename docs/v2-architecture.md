# DOTGEVO v2.0 — core architecture (ARK's part, done by Claude for Aldol, 12-10)

The GDD v2.0 reboot plays one action from start to finish: wrap a loop of ink round enemies, bullets or UI on
the canvas and everything inside is cut out at once. This note is the engineering side; the rules belong in
`docs/gdd/gdd-v2.0.md` (Athena).

## Run it

- `games/jeomjeom/v2.html`, next to the v1 game at `index.html`. v1 and its CI stay untouched until v2 runs
  end to end; then `index.html` switches to v2 (target 12-14).
- QA URL flags: `?seed=N`, `?window=0|1|2` (start in TXT/PAINT/VIEWPORT), `?god=1` (no ink loss), `?bot=1`
  (lasso bot plays), `?speed=1..8` (simulation N× real time).
- `window.__dotgevoV2`: `getDebugState()`, `bot(on)`, `god(on)`, `setWindow(i)`, `speed(n)`, `sprites()`, `restart()`, `log`.

## Files (`games/jeomjeom/src/v2/`)

| File | Job | DOM |
|---|---|---|
| `lasso.js` | The trail and its two closes (`cross`, `snap`), lifted from v1 `stage2d.js`; inside tests; trail cuts; grazes | no |
| `core.js` | `CoreGame`: one fixed-step simulation for all three windows. Emits `events` for drawing and sound | no |
| `windows.js` | Every kind of thing (`KINDS`) and the three windows (`WINDOWS`): spawns, UI weapons, exit, boss | no |
| `bot.js` | Lasso bot for tests and QA | no |
| `camera.js` | VIEWPORT camera: board point → screen. Tilt 0 = flat (identity) | no |
| `sprites.js` | Pixel sprites by kind (`assets/v2/sprites/<key>.png`, listed in `index.json`); `spriteKey` picks a colour variant first | loader only |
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

Node, 30 seeds, `LassoBot` with simple dodging: in god mode all 30 clear, median 2:27
(TXT 31 s, PAINT 63 s, VIEWPORT 48 s; slowest PAINT 105 s). Without god mode the bot clears 12/30 and
mostly dies at the boss. Human time and feel are not measured yet.

## Tests

- `games/jeomjeom/tests/v2-lasso.test.mjs`, `v2-core.test.mjs` (run with the other unit tests).
- `tests/v2_smoke.py`: first key, a square drawn with real keys, bot through all three windows at 4×.
  Locally, `CHROMIUM_PATH=<chrome-headless-shell>` points it at a preinstalled browser.
