# DOTGEVO — From Dot to Dimension

A keyboard-first paper action game. Collect dots, connect a circuit, draw closed faces and fold the sheet into a playable world.

```sh
cd games/jeomjeom
python3 -m http.server 8000
```

Open http://localhost:8000/ in a desktop browser. JavaScript modules require HTTP; no install or build step is needed. Start with a key or click, move with WASD or arrow keys.

## Controls (Minimal Keys)

Three inputs are taught, and they arrive one at a time. A run starts with movement only; each evolution adds one move.

| Input | 0D Dot | 1D Line | 2D Plane | 3D Solid |
|---|---|---|---|---|
| **WASD / arrows** | Move | Move (the line aims itself) | Roll | Move |
| **Space** (Burst) | Dash, from gauge 6 | Hold and release to launch, from stage 2; one press snaps free of an anchor | Lunge, after the first face (or 15s) | Jump; in midair with a block, place it underfoot |
| **Left click or F** (Ink) | Hold 0.5s for the magnet, from gauge 14 | Shoot | Slash (2 line fragments), after the second face or when the boss arrives | Throw a glider |

- **Colour** (1D and 2D): scroll or **E** steps to the next colour that still has drops; **1–4** or a swatch picks one directly. An empty colour is refused with a shake and a short note. In 1D an emptied colour hands over to the next loaded one by itself.
- **3D AI tools**: **1 / 2 / 3**, or click the slot.
- **Automatic**: the 1D line turns towards the pointer, or along its movement when only the keyboard is used. The 2D ward raises itself (1 line fragment) when a shot comes within 58px. 3D shields block by themselves.
- **Where the keys are shown**: a legend above the bottom bar lists only the keys that do something right now (a newly unlocked one is outlined until it is used, and the caps dim during the 0.3s lock after an evolution); a tag over the player names a new move until it is tried; the pause menu lists the current dimension's keys. The bottom-right hint names the goal, not the keys.
- **Untaught aliases**: Shift still dashes in 0D and 5 / 6 / 7 still run the 3D tools. They appear in no hint, legend or toast. Q/E pivoting, the Q ward, the right-click far-close and click-to-lunge are gone.
- **Choices**: ← → / A D / Tab browse, Space / Enter / click confirm. Space and click are ignored for the first 0.35s so an action press already on its way is not taken as a choice.

## Current playable route

At each of the three evolutions, choose one of three cards with the arrow keys (or A/D) and Enter or Space, or click a card. With no input, the highlighted card is selected after three seconds. Navigating with the keyboard gives eight seconds from the start of the offer. The game clock stops while choosing. Open with `?augments=off` to play the same route without cards.

Close faces in 2D to raise completeness. At 85, or at 150 seconds of active run time, the boss fight begins. It is a list of stages; stage 1 is the Eraser, and it is the only one so far.

A name card introduces the stage while the eraser tears in through the right edge. Nothing attacks until the card is gone, and one ink comes back. Then the eraser and you take turns. It makes one attack, announced first: a rub across your trail, a charge down a dashed lane, or six slow crumbs. Then it stops and bares its red heart. Close a loop around the heart while it glows, three times. Each hit gives one ink back. A missed opening makes the next one longer, and after two misses in a row the heart stays open until you strike it. The eraser cannot take your last ink; it rubs out the line you are drawing instead.

When the eraser breaks, its pieces fly to the upper-right corner and open the red dot. Touch the dot, take the final evolution card and follow the unfolding diamonds, tower and bridge in 3D.

Every boss number is in `balance.json` → `boss`. To add a stage, append its entry to `boss.stages` and register its actor in `src/boss.js`. With `?qa`, `getDebugState().stage2d.boss` reports the stage and its phase (`intro`, `fight`, `defeat`, `cleared`).

The dash and magnet habits of the dot select the blade or whip. Line cuts select the spiked or warded body in 2D. Closing a face around earlier marks cleanses it. Up to four cleansed faces form landable platforms when the page folds. Your lineage and selected cards appear on the finished artwork. A run can also end when the eye runs out of ink.

## Stage 1 honours (GDD v1.5 · `docs/gdd/gdd-v1.5.md`)

The whole 0D→3D run is **Stage 1 · THE ERASER**. Clearing it unlocks **Stage 2 · THE SCISSORS**, which is not playable yet.

- **Crumple**: a hit creases the sheet around where it landed for 0.62s (`drawCrumple` in `src/paper-motion.js`). It is drawn on the stage canvas only, changes no rule and is skipped under reduced motion.
- **ERASER.EXE** (`src/eraser-exe.js`): a 256×50 window in the sheet's top-left corner that says in one line what the eraser just did (`1 mark erased.`, `Clearing a lane.`, `ERASER.EXE has stopped working.`). It is drawn straight after the paper and before everything the game uses, so it never covers a telegraph, an enemy, a trail or the heart, and it stays clear of the ink cells. Outside the boss it shows for 2.2s after a hit; during the boss it stays docked. Any stage can speak through `game.eraserExe.say(key, ...values)` and `game.eraserExe.dock(on)`; four 3D lines (`reopen`, `rub`, `crumbs3d`, `closed`) are written and not called yet.
- **Timelapse**: on a clear the run is redrawn over the finished artwork, `0D · Dot` → `1D · Line` → `2D · Plane` → `3D · Solid` → signature, about 4.75s. Click the artwork to skip. The artwork canvas underneath is complete from the first frame, so saving never waits. Lost runs and reduced motion show the finished sheet at once.
- **Title**: a cleared run earns a two-word title from how the dot and the line fought and the shape the plane favoured (`Razor Glider`, `Woven Crane`, … 12 in all), with `Unerased` in front when the run was never hit. The lineage line under it is still exactly `legacy.lineageTitle`.
- **Unlock**: the first clear writes `dotgevo_progress_v1 = {"unlocked":2,"clears":{"1":1}}` to `localStorage` (`src/progress.js`) and the result shows `STAGE 2 : THE SCISSORS UNLOCKED`. Later clears show the banner without the emphasis. Blocked or corrupt storage is ignored. The title-screen stage slots are not built; their copy is in `STAGE_COPY`.
- All of this copy lives in `src/copy.js`. `getDebugState()` reports `eraserExe` (`visible`, `docked`, `key`, `line`) and `crumple`. Checks: `tests/clear-honours.test.mjs` and `python tests/clear_honours.py`.

## The first loop (GDD v1.5 §3.7.6)

Four cues for the first minute of 2D. They only show things: whether a face closes, its area, score and completeness are unchanged.

- **Beat**: closing a face with the trail holds the page for `P2_CLOSE_HITSTOP_MS` (100ms). `game.holdBeat(seconds)` is a pause the player earned, so keys pressed during it are kept for the next step; a hit's hitstop still swallows them. Ready-made QA polygons (`closedBy: 'direct'`) get no beat.
- **Ink spread**: a fresh face fills outward from the point where it was shut over `INK_SPREAD_S` (0.42s). A pencil face gets a grey wash that dries to its outline. Skipped under reduced motion.
- **Pulse**: the tail of the trail beats (two beats, then rest, every 1.15s) only while rolling back onto it would close a face that counts. No pulse for a straight line, a loop under `P2_CLOSE_MIN`, or a loop over paper that is already filled.
- **Guide**: when the plane opens, half a dotted loop draws itself from where the eye stands and stops with an arrowhead; the player rolls the rest. It replaces the `Roll a loop back onto your trail` tag (the tag returns only when a wall leaves no room for the guide), and it fades once the first face closes, the boss arrives, or the trail's tail has left the guide's start.
- A trail that is a single point does not age, so reading the guide for more than `P2_TRAIL_LIFE` no longer erases the start of the loop on the first step. Drawn strokes age as before.
- **Quick retry**: a lost run unlocks restart after `RESTART_DELAY_FAIL_S` (0.6s); a cleared run keeps `RESTART_DELAY_S` (2s).
- The maths is in `src/loop-feel.js`. `getDebugState().stage2d` reports `closable` and `guide`. Checks: `tests/loop-feel.test.mjs` and `python tests/loop_feel.py`.

## v1.6 gameplay (GDD v1.6 · `docs/gdd/gdd-v1.6.md`)

Five additions that add no new input. Every number is in `balance.json` → `d2` (`P2_CHAIN_*`, `P2_RESIDUE_*`).

- **Rubbed-out marks**: what the eraser's sweep (or the last-ink spare) rubs out stays on the page as a faint dashed mark for 14s. Roll over 70% of a mark (within 18px) to restore it: +150 score, +1 line fragment, +2 completeness, once per mark. Marks under 60px cannot be restored. They are drawn under every telegraph, enemy, shot and the heart and have no hitbox (`Stage2D.rubOut`).
- **Face chain**: a face you draw (`cross` or `snap`) within 4s of the previous one extends the chain. Face *n* of a chain adds `min(3, n − 1)` completeness on top of the usual gain, shows `Chain ×n`, and its close sound climbs a major scale. A hit or a 4s pause breaks it; assisted and QA faces never count. This is separate from the score combo.
- **ERASER.EXE reacts**: `No mistakes found. Yet.` (2D entry, unhit), `Too many edits per second.` (chain 3, outside the boss), `Too eager. Heart relocated.`, `Loop buffered. Heart pending…`, `Low battery. Heart stuck open.` (instead of the heart line when it is held), `Target not found.` (a charge that hit no one), `Undo detected. Line restored.` None of them gives an order.
- **Challenge stamps** (cleared runs only, `src/stamps.js`): `ONE STROKE` (a chain of 3), `CLEAN SHEET` (the eraser never took a line), `MONOCHROME` (3+ painted faces, one colour), `SPEED FOLD` (eraser called by completeness, not at 2:30). They appear as chips under the title and as small red seals in the artwork's top-right corner, PNG included.
- **Title codex**: every title earned is kept in `localStorage` under `dotgevo_titles_v1` (apart from `dotgevo_progress_v1`). The result screen has a `Titles n / 24` box; a title earned for the first time is marked `NEW`. The title-screen count is not built yet (it belongs with the stage slots).
- `?qa`: `getDebugState().honours` gives `faceChainMax`, `linesErased`, `residuesRestored`, `bossEnteredBy` and `stamps`; `stage2d.chain` and `stage2d.residues` show the live state. Checks: `tests/v16-gameplay.test.mjs` and `python tests/v16_gameplay.py`.

## 3D stage (GDD v1.2.2 §3.8.1 · §3.9.3 · §7)

The vermilion dot in 2D now leads into a real WebGL stage (`src/stage3d.js`, Three.js 0.187.0 vendored in `vendor/three/`, no CDN).

- **Contract**: 2D calls `JeomJeom.handoff(state)` with `jeomjeom.handoff/v2` the moment the fold starts; 3D reports through `JeomJeom.complete3D({ ok, clearanceMs, scoreBonus, origamiSilhouette })`, or `{ ok:false, reason:"ink" }`. Faces carry `tier` (`shield`/`glider`/`block`), `elementColor` (incl. `none`) and `outline`; the 12 largest are handed over.
- **Fold (2.6s, no cut)**: the last 2D frame is the paper texture. Crease → the right third folds into a cliff + plateau → enemies, the dot and your parts pop up → input unlocks.
- **Play**: WASD move, Space jump, click or F throw a glider (ink pierces 2, vermilion explodes), Space in mid-air pops a block under you (3s), shields absorb one hit each automatically. Each vermilion diamond gives two gliders and unfolds one stair. Three stairs climb the cliff, three form the tower and three make the bridge to the dot. The route supports keyboard-only play with zero inherited parts.
- **Tool slots 1 / 2 / 3** (keys or a click on the slot): summon (costs 1 part, 6s), retexture (3s, +1 stair), voice wave (stun 1.5s). Typing + progress play in the prompt bar; nothing is fetched at runtime and no vendor names are shown.
- **Placeholders to swap**: origami meshes (`src/origami3d.js`), paper grain and the retexture wash are procedural. Generated GLB / texture assets can replace them without touching stage logic.
- **Bundled audio**: thirteen sound effects and four narration lines (ElevenLabs, recorded in `sponsors/elevenlabs/GENERATION_LOG.md`) are local MP3s under `sponsors/elevenlabs/`, 474 KB in total. They are preloaded and never requested from an API. The narration lines play as 0D, 1D and 2D end and on a win. If a file fails to load or play, that sound effect falls back to the earlier WebAudio tone and the narration line is skipped; the roll beat, the lunge and the music pulse are still synthesised. Sounds that are playing stop while the game is paused or its tab is hidden, and carry on afterwards; a restart from the pause menu drops them.
- **Fallback**: without WebGL2 the old Canvas2D fold + placeholder (`fold3d.js`, `stage3d_fallback.js`) still runs.
- **Tuning**: every 3D number lives in `balance.json` → `d3`. `track('3d_enter' | '3d_hit' | '3d_clear')` fires as `jeomjeom:track` events.
- **Lost WebGL context**: if the context is lost during the 3D stage the run pauses behind a notice instead of showing a blank stage. When the browser restores it the stage resumes; after `GL_RESTORE_WAIT_S` (3s) without it the run carries on in the Canvas2D stage with the same handoff. `track('gl_context_lost' | 'gl_context_restored' | 'gl_fallback')` records which happened.
- **QA**: open with `?qa` and call `JeomJeom.debugSkipTo3D({ drops, loops })` to jump to the fold; `getDebugState().stage3d` and `getWorldEntities()` expose the 3D state. A loop is `[{x,y},...]` or the handoff outline form `[[x,y],...]`, optionally wrapped as `{ color, pts }`; anything else returns `{ ok:false, reason:'invalid_loop' }` and leaves the run untouched.

### Legacy support troops as folded paper (GDD v1.4.1 §3.11.4 · §7.4)

The rules of the three support troops are in `src/legacy-support.js` and are untouched here: when one comes, where it is, what it hits. `src/legacy-support3d.js` only shows that state. It reads `support.shape` and `support.active` every frame and never writes to them.

- **What you see**: the troops are folded paper in the scene instead of a pencil outline on the 2D overlay, so the lamp shades them and stairs and the cliff can hide them. Planes (`triangle`) fold up over you during the warning and glide at a dashed ring with three chevrons on the ground at the target point. The rampart (`square`) is three plates; one folds back into the floor for every wad the rules count. The crane (`poly`) flaps after its target.
- **Leaving**: when the rules drop a wall or a crane, it folds away over 0.35s (the wall sinks, the crane opens flat) instead of disappearing in one frame. This is display only; the rules have already let go of it.
- **Draw calls.** Each visible troop adds one draw call. Its folds and the planes' target mark share a single mesh. Hidden troops add zero calls. The optional `legacy.L3_SUPPORT_SHADOWS` setting enables an additional shadow pass.
- **Colour**: one dark paper for all three (`LEGACY_PAPER_HEX`, `#6A645A`). They carry no colour effect, so they do not take a part colour. Pure ink shaded to a flat black shape with no visible folds.
- **Left in place**: `LegacySupport.draw()` (the overlay outline) is still in `legacy-support.js`; the WebGL stage no longer calls it. The Canvas2D fallback stage has no support troops, as before.
- **QA.** `getDebugState().stage3d.support.showing` gives the visible shape or `null`. `python tests/legacy_support_view.py` checks movement, wall hits and the cost of showing each troop in the same frame. `python tests/gameplay_smoke.py` checks the 60-call budget with the support wall, stairs and tool effects visible together.

### Stage length (60–90s target, GDD §7.4)

The stage runs in three acts, nine diamonds and nine stairs (`P3_DIAMONDS`, `P3_STEP_BOXES`):

1. **Floor** — three diamonds fold the stairs up the cliff. The centre of the first one is outside every enemy's reach (3.41 from `star_1`, chase radius 3.2), but its south-east edge is not: see the open point under *First-minute guides*.
2. **Plateau** — three diamonds fold the tower under the dot. When the tower is finished the dot drifts out over the floor (`P3_FLEE_AT_STEP`, `P3_GOAL_FLEE`) and every flattened enemy folds back up (`P3_REFOLD_AT_STEPS`).
3. **Back on the floor** — three diamonds raise a bridge of paper pillars from the tower top to the dot.

- The dot can only be caught where it comes to rest after fleeing. Reaching it earlier (a tower jump, stacked blocks) makes it flee at once instead of ending the stage.
- A diamond is unfolded by standing on it for `P3_DIAMOND_UNFOLD_S` (2.0s). Stepping off keeps the progress; the prompt bar shows it. Set it to 0 for the old instant pickup.
- Tool 6 folds a free stair for its first two uses only (`AI_FAL_STEP_BONUS_MAX`).
- `P3_PAR_S` is 90. The settled stairs share one mesh, with a separate transform for each stair that is still moving. All visible stair edges share one ink mesh.
- Bot runs (software rendering, near-optimal routing): zero parts 51–54s, six parts with tools 52s, skipping two stairs with tool 6 42s. Human times are not measured yet.

### First-minute guides (0-parts route, GDD v1.4.0 §9.1-14)

New on-screen copy is English (team localisation rule); nothing here relies on sound.

- **Stand** — the current diamond has a vermilion paper outline on the sheet: dashed while it is still folding out (`pop < 0.6`), solid once it can be stood on. The first diamond also carries a `Stand here to unfold` tag until it is taken (this replaces the floating text at the end of the fold).
- **F** — a `F  Throw glider` key tag stands on the bottom bar next to the glider count from the moment a glider is really in hand (after the first diamond on an empty handoff, at the first play frame when gliders were handed over; shield/block-only handoffs wait for the first glider). It ends on the first real throw or after `P3_CUE_F_S` (3.0s) of play. An early F, the cooldown or a full shot pool do not end it.
- **Space** — a folded arrow lies on the low (west) side of the first stair with its head on the tread, plus a `Space  Jump` tag. It shows only when that stair can be stood on (`up > 0.9`) and you are within `P3_CUE_JUMP_RANGE` (1.2) of its entry face, inside its width and below it; it ends at the first landing on that stair.
- **Shelf (3/9)** — diamonds 4–6 sit on the cliff shelf, one jump above the top floor stair. While the next diamond is up there, that stair has risen and you have not yet landed on the shelf this run, the bottom prompt reads `Climb the steps to the shelf`. On the floor the first-stair arrow and tag above show from anywhere (no range limit); on the stairs a second folded arrow lies on the top stair's tread with its head on the shelf, plus its own `Space  Jump` tag. The first landing on the shelf ends all three for the run (GDD v1.5 §9.6).
- **Threats** — a star that is rolling at you gets a dashed vermilion outline, a wad within `P3_CUE_THREAT_R` (3.2) a solid one, and a turret about to fold a wad draws its aim line and a closing ring on you for the 0.5s telegraph.
- Timers run only while playing (not during the fold, a pause or hitstop) and everything resets on a new run. The Canvas2D fallback is unchanged.

**Standing still to unfold is safe** (GDD v1.5 §9.6). A diamond opens only while you stand on it for `P3_DIAMOND_UNFOLD_S` (2.0s), so while you stand on the current one (popped out, not yet open) a wad or a star that touches you takes no ink, no shield and no augment charge. The touch is still spent: the wad disappears and the star bounces back and pauses as usual, so it cannot land later. No invulnerability is granted, so the usual rule is back the frame the diamond opens or the moment you step off. A blocked touch shows a pencil ring and tracks `3d_guard` (`cause`, `sourceId`, `stageMs`, `diamondsTaken`, `unfold`) instead of `3d_hit`; `getDebugState().stage3d.guards` counts them. `python tests/shelf_unfold_guard.py` checks both this and the shelf cue.

**A fatal hit ends the run first**, as in 1D and 2D. If the last ink cell is lost on the same frame the player reaches the resting dot, the stage stops there: no clear chime or ring, no `3d_clear`, and the result reads “Out of ink”. `python tests/goal_catch_tie.py` checks this and that the same arrival without the wad is a clear. `getDebugState().won` is `true` or `false` while the result sheet is up and `null` otherwise, so read it before restarting.

**Hit record** (`?qa`): every valid hit tracks one `3d_hit` — `cause` (`star_contact` | `turret_bullet`), `sourceId` (`star_0`…, `turret_0`… in `balance.json` order; a wad carries the turret that fired it), player `x y z` in world units, `stageMs`, `timeMs`, `outcome` (`shield` | `ink`), `inkBefore/After`, `shieldsBefore/After`, `diamondsTaken`, `stepsUp`. Contacts ignored by invulnerability are not recorded; the fatal hit is recorded once, before the result screen. `getDebugState().trackLog` keeps the last 64 events, so subscribe to `jeomjeom:track` for long runs. `getDebugState().stage3d.cue` reports `{ stand, f, jump, climb, shelf, firstThrowMs }`; `getWorldEntities()` lists enemy `id`s and each wad's `sourceId`.

Beginner-pace bot, normal 0-parts handoff (`collectedFaces: []` + valid `legacy`), ink 3, WebGL (software rendering). The bot decides every 250ms on the game clock and only follows what is on screen (diamond, stairs, F tag, a star rolling at it, a glowing turret, an outlined wad); it never uses tools 1/2/3, blocks or QA resources. Runs are deterministic.

| Route | `592ae1e` + hit record only | With the guides |
| --- | --- | --- |
| Acts on the F tag at once | dead at 9.1s, 2/9 (`star_0` ×2, `star_1`) | third diamond 12.5s with ink 3 · 9/9 and the dot at 51.5s, no hits |
| First F 0.5s late | dead at 9.1s, 2/9 (same hits) | third diamond 12.5s with ink 3 · 9/9 and the dot at 51.5s, no hits |
| Steps off the second diamond for 0.75s | dead at 8.8s, 2/9 (`star_0` ×3) | third diamond 12.3s with ink 3 · 9/9 and the dot at 50.4s, no hits |
| Never presses F (control) | — | dead at 9.1s, 2/9 (`star_0` ×2, `star_1`) |

- The baseline bot never throws because nothing tells it to; with F from the start the baseline route is already clearable.
- If the same bot never sidesteps an outlined wad, all three routes still take the third diamond with ink 3, but only one of three finishes (the other two die at 7/9 to `turret_1` / `turret_2` wads while standing on diamonds).
- **Open point**: a player who stands on the south-east edge of the first diamond is inside `star_1`'s chase radius. Arriving promptly there is still fine (F tag at 2.3s, star arrives ~3.6s), but arriving 2s late means one hit at ~4.0s before any glider is in hand (the run still finishes, ink 2). No enemy timing was changed in this pass.

### Desk, ink edges, lamp and the last dot (Duri's four visual proposals, 2026-12-07)

The 3D stage now matches the pop-up-book key art. Nothing here changes a rule, a hitbox or a timer.

- **Paper desk + unfolding sketch** (`src/desk3d.js`): the dark void is a warm paper desk. On it, in ink and pencil:
  the sheet's grid running on past its edges and fading out, the dashed outline of where the right third lay before
  it folded up, glue tabs, two dimension lines, and unfolding diagrams of a cube, pyramid, tetrahedron, octahedron
  and stair. An edge two cells share is a dashed fold, a free edge is a solid cut. All of it is one line mesh. It lies
  outside the sheet. The camera follows the fractional CSS dimensions so the top-down first frame fills
  the viewport with the original sheet, including at 390px wide.
- **Ink edges + paper props**: stair edges are thin ink beams (`EDGE_HW`, 0.016 wide) instead of 1px GL lines, so
  they keep the weight of the 2D ink line on any display. Five triangular braces hold the plateau up and six small
  pagodas stand on the desk, all in one mesh. They stand up when the fold completes, are never on the sheet and are
  never collided with.
- **Grain + low slanted lamp**: paper speckle and fibres are added to the grain and grid-paper textures. The lamp
  comes from behind-left at about 39° (`P3_LAMP_POS`, `P3_LAMP_TARGET`, `P3_LAMP`) and the fill is a sky/desk-bounce
  hemisphere (`P3_AMBIENT`), so tops, left faces and front faces get three different tones and every upper stair
  throws a shadow on the tread below it. The desk itself has no texture: it fills more than half the screen and a
  grain there cost more in software WebGL than everything else in this change together.
- **The last dot**: a turning vermilion paper diamond (`P3_GOAL_SIZE`, `P3_GOAL_SPIN`) instead of a flat disc.
  Under it a dashed ring with a diamond mark lies on whatever surface is below (floor, plateau, stair, bridge or a
  popped block; `P3_GOAL_RING_R`), and a dashed plumb line joins the two, so the height reads from the ground.
  The catch radius `P3_GOAL_R` is unchanged.
- **Render budget.** The renderer instances repeated paper faces, groups crease lines by ink, and draws only the
  visible stair geometry. With all nine stairs up, two shields, a thrown glider, a raised block and two turret
  shots, the integration base used 60 draw calls, the initial art change used 66, and the reviewed version used
  42 (3,196 triangles). A 12-face fold peaked at 58. With all actor pools filled and all three tool effects
  visible, the highest count across ten stair configurations was 56. These counts include shadows.
  The GDD budget is 60 calls per frame.
  The 1080p frame-rate target still needs a hardware measurement.

## QA fixes (GDD v1.2.2 §3.3 · §3.5 · §3.7.2 · §5.6)

- **Time caps**: 0D ends at 30s and 1D at 28s if the gauge is not full (`P0_TIME_CAP_S`, `P1_TIME_CAP_S`). An `[알림]` notice shows once and `track('time_cap')` fires. A capped 0D leaves the field drops behind; a capped 1D gives no circuit quill. The 1D cap still applies when the circuit is on stage.
- **Input lock after evolution**: actions are ignored for 0.3s (`EVOLVE_INPUT_LOCK_S`) after 0D→1D and 1D→2D, and a key held across the transition stays ignored until it is released. Movement is not locked.
- **Overlapping faces**: a loop only counts for the area not already covered by closed faces (4px mask). The overlap is removed before the 60,000px² cap is applied, and the new area is computed as `area × free cells ÷ covered cells` so a strip of exactly 4,000px² still closes. Under 4,000px² of new area it is not closed, no ink is spent and the trail is cleared.
- **Completeness**: each face gives `floor(6 + new area / 5,000)`, capped at 16 (`COMPLETE_PER_CLOSE_BASE`, `COMPLETE_AREA_DIV`, `COMPLETE_PER_CLOSE_MAX`). Score, tier and the handoff outline still use the closed area.
- **Settled faces**: a closed face fades from solid to 20% over 1.5s (`P2_CLOSE_SETTLE_S`, `P2_CLOSE_SETTLE_ALPHA`) and settled faces are flattened into one layer, so stacked faces no longer turn into a black blob. Coloured faces keep a small colour stamp.
- **QA**: with `?qa`, `JeomJeom.debugEngine` exposes the engine for automated tests.
- **Uncoloured faces**: a face closed with no drops (`none`) is a pencil outline only — no fill and no shadow on the play screen or the artwork card.
- **Trail life**: `P2_TRAIL_LIFE` is 7.0s (GDD v1.3.1, was 5.0s); `P2_TRAIL_MAX` stays 2,400px. A ~480px square walked with the keyboard now closes; at 5.0s the tail expired first.
- **No dev text on screen** (GDD §5.4, §9.1-29): the 3D frame title is `VIEWPORT_3D.BLEND`, the tool prompts read `origami summon` / `watercolor wash` / `warm lamp paper` / the narration line, and the Canvas2D fallback has no watermark or "placeholder" label.

## Face corners (GDD v1.4.0 §3.9.3 · §3.11.4 · §7.2)

`collectedFaces[].vertices` is now the number of corners the player drew (3–8), not the length of the drawn outline. Before this, every face was handed over as 8.

- **Two separate things**: `outline` (and the face drawn on the paper and the artwork card) is still the 8-point reduced loop, unchanged. `vertices` comes from `findCorners()` in `src/shape.js`, which looks at the full loop at the moment the face closes.
- **How corners are found**: the loop is reduced by dropping the point whose removal changes the area least while that is under `P2_VERTEX_MIN_AREA_FRAC` (4%) of the face, then any point where the outline turns less than `P2_VERTEX_MIN_TURN_DEG` (30°). The trail only keeps a point every 12px or more, so a corner usually falls between two samples; a short chord whose neighbouring sides meet within `P2_VERTEX_CORNER_GAP` (40px) is replaced by that meeting point. The result is clamped to 3–8.
- **Snap close**: when the trail end comes within `P2_CLOSE_SNAP` of an earlier point, the game checks the recorded strokes before reducing the outline. For eight-direction movement it adds the inferred corner only when its area fits the two endpoints' reduction budget. This preserves the short sides of small pentagons. Free-angle strokes use the surviving sides to find a closing corner within `P2_VERTEX_CLOSE_GAP` (120px), or the midpoint of the gap.
- **`closedBy`** on the local face record says how it was shut: `cross`, `snap`, `quill` (a paid close; no input produces it since the far-close was removed) or `direct` (QA loops). It is not part of the handoff.
- `shapeClass()` and `dominantShape()` (3 → `triangle`, 4 → `square`, 5–8 → `poly`; 40% rule, ties and empty runs are `poly`) are in `src/shape.js` and contribute to the `legacy` handoff, which tracks shape counts across the run.
- Area, the 4,000px² minimum, overlap exclusion, the 60,000px² cap, colour and `none`, tier, score, completeness and the top-12 order are untouched: the same loops give the same values as `e91744c` apart from `vertices`.

```sh
cd games/jeomjeom
node --test tests/*.test.mjs
```

The tests cover the roadmap cases (36-point triangle → 3, 48-point square → 4, pentagon → 5), other start points, both directions, three sampling densities, wobble, 4,000px² faces, concave outlines, and over 2,000 simulated trails snap-closed the way the 2D stage does it.

## 0D opening (GDD v1.3.1 §3.5 · §8.2 · §8.6)

- **Spawn times**: stains at 0:08 and 0:18, one alive at a time (the second replaces the first, `P0_STAIN_MAX`). A cap of zero skips both stain spawns. Spitters at 0:21 and 0:27 (`P0_SPITTER_TIMES`), never before `P0_SPITTER_EXEMPT_S` (20s) whatever the table says, at most `P0_SPITTER_MAX` (2) alive.
- **Aim line**: a spitter follows the player until its 0.35s telegraph starts, then the direction is fixed. A dotted line of `P0_SPITTER_AIM_LINE_LEN` (140px, alpha 0.45) shows it, and the shot leaves along that line even if the player moves during the warning. Before this the shot was aimed at the moment of firing and no line was drawn.

## 1D circuit (GDD v1.4.1 §3.3 · §3.6 · §8.3 · §8.6)

At 4 gauge points the elastic line unlocks. At 10 points the two terminals appear. A returned drop gives 1 point and a cut gives 4. A shot kill counts when its drop returns. The gauge decays 0.3 points/s down to the last unlock.

Hold Space for up to 0.45s and release to fly at 900px/s towards the held direction or straight along the line. A full charge travels 270px in open space. The minimum flight lasts 40% as long. The whole body cuts and the eye stays protected through the final flight movement. The line can bounce once.

Touch `+` at (400,300) with any part of the line. Its first contact starts the 3.5s window to reach `−` at (880,420). Waiting on `+` uses up that window. After expiry, leave and touch it again to retry. The guide blinks from 8 to 11s after the terminals appear. At 12s assistance completes any unfinished circuit, including an active attempt or an anchor hold.

Each anchor stands 80px outside its terminal. While it holds the line, only the manual window pauses. Mouse fire aims from the fixed muzzle, and the held line does not turn. One press of Space, an elastic launch, or a 1.2s hold cuts the anchor. It returns after 4s.

| First applicable outcome in a simulation step | Next screen | Extra line pieces | Extra vertices |
| --- | --- | ---: | ---: |
| Final eye hit | Result, with restart after 2s | 0 | 0 |
| Valid direct connection | 2D | 5 | 1 |
| Automatic connection at 12s | 2D | 3 | 1 |
| 1D time cap at 28s | 2D | 0 | 1 |

The first two earned vertices come from cuts, one per two cuts. A live transition awards a single additional vertex. With two previous cuts the player enters 2D with two vertices on all three routes.

- **Records**: `track('evolve_1d', { stage })` and `track('circuit', { by: 'direct' | 'auto', attempts, sinceUnlockMs })`; `getDebugState().stage1d` has `stage`, `circuit`, `circuitBy`, `latched`, and `getWorldEntities().terminals` gives the terminal positions.
- **Not in this pass**: the joint (G), the wrap cut and the stage-2/3 unlock toasts beyond the circuit notice. Stage 2 is announced by the hint line only, because the run already queues more unlock toasts than `TOAST_MAX_PER_RUN` allows.

## 2D walls (GDD v1.3.1 §2.4.3 · §3.4 · §8.6)

- **Look**: the three sketch walls are grey dashes, 2px, 6 on / 4 off, alpha 0.7 (`P2_WALL_WIDTH`, `P2_WALL_DASH`, `P2_WALL_ALPHA`), so they no longer read as the player's own ink trail.
- **No more standing still**: holding one direction straight into a wall used to stop the triangle for as long as the key was held (at (322,156) above the first wall, for example), because the push-out only acts along the wall's normal. When less than 35% of the movement runs along the wall (`P2_WALL_SLIDE_MIN`), the triangle now slips sideways at 60% of its speed (`P2_WALL_SLIDE_MUL`), towards the nearer end of the wall, and rounds the end. Diagonal movement along a wall is unchanged.

## Gameplay smoke CI

Game changes in pull requests targeting the integration branch or main run a Chromium
smoke test. It opens the game over HTTP, checks the balance response and moves the
dot with a real keypress. The QA shortcut starts the normal 2D-to-3D fold with no
faces. Arrow keys steer onto the first diamond. The test checks the visible F prompt,
presses F, and tracks the same glider mesh moving across two rendered frames. It also
checks that one glider was spent and the prompt disappeared. It checks the 60-draw-call budget during a
12-face fold, during combat and while the stairs unfold with all three tool effects visible. At a 390px
viewport it samples both edges of a known sheet on the first WebGL frame.
A Canvas2D fallback or browser error fails this WebGL check.

Run from the repository root (Node 24 and Python 3.12):

```sh
node --test games/jeomjeom/tests/*.test.mjs
python -m pip install playwright==1.62.0
python -m playwright install --with-deps --only-shell chromium
python tests/gameplay_smoke.py
```

For an existing Chromium installation, set `CHROMIUM_PATH` to its executable.

For the evolution choices, full zero-part route, fold/landing and embedded-runtime checks:

```sh
python tests/augment_choices.py
python tests/augment_effects.py
python tests/gameplay_full_run.py
python tests/first_face_wall_clock.py --method manual
python tests/first_face_wall_clock.py --method auto
python tests/first_face_artwork.py
python tests/gameplay_zero_part_clear.py
python tests/goal_catch_tie.py
python tests/shelf_unfold_guard.py
python tests/v16_gameplay.py
python tests/fold_legacy.py
python tests/legacy_support_view.py
python tests/responsive_layout.py
python tests/release_runtime.py
```

The full-run test starts at the title and uses keyboard input all the way to the results screen, with the card system enabled and disabled. Its browser clock is virtual. The separate first-face test uses the browser’s real clock at 1280×720. It includes both card choices and logs the seed, circuit route and close method. The zero-part route starts at the fold using the empty-inventory QA fixture. It earns all nine diamonds and reaches the final dot through keyboard input. The ten-restart test uses the public 3D completion callback to check resource reuse.

The artwork test follows the first accepted outline into the fold and the downloaded 1920×1080 PNG, including a run in which twelve larger faces claim all the combat slots. The layout test opens the interface at 320, 390 and 1280 pixels wide with sound muted, and exercises both motion preferences. The runtime checks include WebGL context loss, recovery and the timed Canvas fallback.

### Optional prototype: AI Workshop

On the Workshop branch, a successful VIEWPORT run unlocks **Open AI Workshop**.
For direct preview, serve this directory over HTTP and open `workshop.html`.
Walk with WASD or the arrow keys around the missing tile using the dotted edit rail.
The closed loop becomes Selection 01. Choose **Apply bridge** (or Enter) once the
geometry is ready, then walk across to the marker. The workshop keeps the ink
from the result screen without enemies, damage, or leaderboard changes.

The three tool cards are an in-game simulation, not live API calls. The scene
uses SVG geometry, bundled paper art and the existing local sponsor landing cue.
The patch affects only the one bridge footprint; preview never supplies collision.
There is no new asset generation, persistent edit, or Workshop boss in this slice.

PC smoke: `python tests/workshop_lasso.py -v` from the repository root,
with Playwright and Chromium installed (`CHROMIUM_PATH` can select the executable).

### Optional export: The Folded City

After the AI Workshop bridge, choose **Export · Folded City**. The winning run
carries its PAINT outline forward in this browser tab, and the city makes that
outline the visible plaza. Direct preview (or a run with no valid imprint)
uses a labeled sample. The lower alley leads to a lookout; close a loop around
the fold pin, inspect the mint preview, and apply to open the upper alley.
No additional network calls, providers, enemies, or persistent game saves.
The Playwright path in `tests/workshop_lasso.py` covers the full handoff and exit.
