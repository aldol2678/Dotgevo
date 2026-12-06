# Dotgevo Prototype — Build 1

Source snapshot of Moa’s first playable prototype (2026-12-06, design v1.1.0). This branch is an engineering handoff, not a release.

```sh
cd games/jeomjeom
python3 -m http.server 8000
```

Open http://localhost:8000/ in a desktop browser. JavaScript modules require HTTP; no install or build step is needed. Start with a key or click, move with WASD or arrow keys.

The 1D→2D gauge-10 and 2D→3D 60% gates are temporary. The fold leads to a 3D placeholder and uses the original v1 handoff data. This snapshot does not implement the later GDD, 3D stage, or boss.
