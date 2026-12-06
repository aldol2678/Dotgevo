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
- **QA**: open with `?qa` and call `JeomJeom.debugSkipTo3D({ drops, loops })` to jump to the fold; `getDebugState().stage3d` and `getWorldEntities()` expose the 3D state.
