# PAINT ink return playtest

Base: the jam route-only main, 89adb61. The public game and official score path are not part of this experiment.

```sh
python -m http.server 8000 --directory games/jeomjeom
```

- [Full route, experimental rule on](http://127.0.0.1:8000/?inkreturn=1)
- [PAINT straight away, Normal seed 17](http://127.0.0.1:8000/?inkreturn=1&window=1&seed=17&difficulty=normal)
- [Same PAINT start, rule off](http://127.0.0.1:8000/?window=1&seed=17&difficulty=normal)

Use ordinary movement (WASD or arrows) to close a loop around the hollow red triangle. One eligible shot per loop turns back as a solid arrow; it delays the next brush shot on contact. Opening telegraph and a slower first shot appear once per run. The first brush stays put briefly for the demonstration; ordinary brushes keep moving. No new controls, pickup, automatic return, enemy/supply drops, or bonus score for the reflected hit. The captured shot retains ordinary cut credit. Non-red shots work as before. Missing the opening shot does not stop progress. Experimental runs do not record bests or stamps. Other programs are untouched.

Try once with the opening hint, then continue normally. Does the player choose to loop a second shot without a reminder? Does it hit, and is the difference between hostile and friendly triangles obvious? Do not treat the opening lesson's stationary target as evidence for live combat.

## OpenGame patch compatibility

Moa's OpenGame release patch (archive SHA-256 `806431000e0173daf2b7b6c63d376255f6068e013baa39ddfbce79b59c44a3f1`) declares nine achievements and the difficulty-tagged score board. Its manifest, SDK, and hooks are unchanged; the three calls/imports are combined with this branch's entry rather than replacing that file. `inkreturn=1` skips SDK initialization as well as achievements, leaderboard submission and local records. No release or deployment is issued by this branch.
