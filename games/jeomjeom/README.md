# Dotgevo Prototype — Build 1

Source snapshot of Moa’s first playable prototype (2026-12-06, design v1.1.0). This branch is an engineering handoff, not a release.

```sh
cd games/jeomjeom
python3 -m http.server 8000
```

Open http://localhost:8000/ in a desktop browser. JavaScript modules require HTTP; no install or build step is needed. Start with a key or click, move with WASD or arrow keys.

The 1D→2D gauge-10 and 2D→3D 60% gates are temporary. This snapshot does not implement the later GDD 2D changes or the boss.

## 3D stage (GDD v1.2.2 §3.8.1 · §3.9.3 · §7)

The vermilion dot in 2D now leads into a real WebGL stage (`src/stage3d.js`, Three.js 0.187.0 vendored in `vendor/three/`, no CDN).

- **Contract**: 2D calls `JeomJeom.handoff(state)` with `jeomjeom.handoff/v2` the moment the fold starts; 3D reports through `JeomJeom.complete3D({ ok, clearanceMs, scoreBonus, origamiSilhouette })`, or `{ ok:false, reason:"ink" }`. Faces carry `tier` (`shield`/`glider`/`block`), `elementColor` (incl. `none`) and `outline`; the 12 largest are handed over.
- **Fold (2.6s, no cut)**: the last 2D frame is the paper texture. Crease → the right third folds into a cliff + plateau → enemies, the dot and your parts pop up → input unlocks.
- **Play**: WASD move, Space jump, F throw a glider (ink pierces 2, vermilion explodes), Space in mid-air pops a block under you (3s), shields absorb one hit each automatically. Vermilion diamonds appear one at a time; each gives +2 gliders and folds one stair out of the paper (3 up the cliff, 3 up the tower under the dot). Clearable with zero inherited parts, no kills, keyboard only.
- **Tool slots 5 / 6 / 7**: summon (costs 1 part, 6s), retexture (3s, +1 stair), voice wave (stun 1.5s). Typing + progress play in the prompt bar; nothing is fetched at runtime and no vendor names are shown.
- **Placeholders to swap**: origami meshes (`src/origami3d.js`), paper grain and the retexture wash are procedural, and the voice wave is a synth tone. Generated GLB / texture / audio assets can replace them without touching stage logic.
- **Fallback**: without WebGL2 the old Canvas2D fold + placeholder (`fold3d.js`, `stage3d_fallback.js`) still runs.
- **Tuning**: every 3D number lives in `balance.json` → `d3`. `track('3d_enter' | '3d_clear')` fires as `jeomjeom:track` events.
- **Lost WebGL context**: if the context is lost during the 3D stage the run pauses behind a notice instead of showing a blank stage. When the browser restores it the stage resumes; after `GL_RESTORE_WAIT_S` (3s) without it the run carries on in the Canvas2D stage with the same handoff. `track('gl_context_lost' | 'gl_context_restored' | 'gl_fallback')` records which happened.
- **QA**: open with `?qa` and call `JeomJeom.debugSkipTo3D({ drops, loops })` to jump to the fold; `getDebugState().stage3d` and `getWorldEntities()` expose the 3D state. A loop is `[{x,y},...]` or the handoff outline form `[[x,y],...]`, optionally wrapped as `{ color, pts }`; anything else returns `{ ok:false, reason:'invalid_loop' }` and leaves the run untouched.

### Stage length (60–90s target, GDD §7.4)

The stage runs in three acts, nine diamonds and nine stairs (`P3_DIAMONDS`, `P3_STEP_BOXES`):

1. **Floor** — three diamonds fold the stairs up the cliff. The first one is out of every enemy's reach.
2. **Plateau** — three diamonds fold the tower under the dot. When the tower is finished the dot drifts out over the floor (`P3_FLEE_AT_STEP`, `P3_GOAL_FLEE`) and every flattened enemy folds back up (`P3_REFOLD_AT_STEPS`).
3. **Back on the floor** — three diamonds raise a bridge of paper pillars from the tower top to the dot.

- The dot can only be caught where it comes to rest after fleeing. Reaching it earlier (a tower jump, stacked blocks) makes it flee at once instead of ending the stage.
- A diamond is unfolded by standing on it for `P3_DIAMOND_UNFOLD_S` (2.0s). Stepping off keeps the progress; the prompt bar shows it. Set it to 0 for the old instant pickup.
- Tool 6 folds a free stair for its first two uses only (`AI_FAL_STEP_BONUS_MAX`).
- `P3_PAR_S` is 90. A finished flight of three stairs is drawn as one mesh and all stair edges share one line buffer (peak 57 draw calls in bot runs).
- Bot runs (software rendering, near-optimal routing): zero parts 51–54s, six parts with tools 52s, skipping two stairs with tool 6 42s. Human times are not measured yet.

## QA fixes (GDD v1.2.2 §3.3 · §3.5 · §3.7.2 · §5.6)

- **Time caps**: 0D ends at 30s and 1D at 28s if the gauge is not full (`P0_TIME_CAP_S`, `P1_TIME_CAP_S`). An `[알림]` notice shows once and `track('time_cap')` fires. A capped 0D leaves the field drops behind; a capped 1D gives no circuit quill.
- **Input lock after evolution**: actions are ignored for 0.3s (`EVOLVE_INPUT_LOCK_S`) after 0D→1D and 1D→2D, and a key held across the transition stays ignored until it is released. Movement is not locked.
- **Overlapping faces**: a loop only counts for the area not already covered by closed faces (4px mask). The overlap is removed before the 60,000px² cap is applied, and the new area is computed as `area × free cells ÷ covered cells` so a strip of exactly 4,000px² still closes. Under 4,000px² of new area it is not closed, no ink is spent and the trail is cleared.
- **Completeness**: each face gives `floor(6 + new area / 5,000)`, capped at 16 (`COMPLETE_PER_CLOSE_BASE`, `COMPLETE_AREA_DIV`, `COMPLETE_PER_CLOSE_MAX`). Score, tier and the handoff outline still use the closed area.
- **Settled faces**: a closed face fades from solid to 20% over 1.5s (`P2_CLOSE_SETTLE_S`, `P2_CLOSE_SETTLE_ALPHA`) and settled faces are flattened into one layer, so stacked faces no longer turn into a black blob. Coloured faces keep a small colour stamp.
- **QA**: with `?qa`, `JeomJeom.debugEngine` exposes the engine for automated tests.
- **Uncoloured faces**: a face closed with no drops (`none`) is a pencil outline only — no fill and no shadow on the play screen or the artwork card.
- **Trail life**: `P2_TRAIL_LIFE` is 7.0s (GDD v1.3.1, was 5.0s); `P2_TRAIL_MAX` stays 2,400px. A ~480px square walked with the keyboard now closes; at 5.0s the tail expired first.
- **No dev text on screen** (GDD §5.4, §9.1-29): the 3D frame title is `VIEWPORT_3D.BLEND`, the tool prompts read `origami summon` / `watercolor wash` / `warm lamp paper` / the narration line, and the Canvas2D fallback has no watermark or "placeholder" label.
