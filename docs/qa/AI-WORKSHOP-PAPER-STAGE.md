# AI Workshop first room – paper stage

This revision builds the concept's ivory paper stage as projected 3D geometry using the existing VIEWPORT BoardCamera. Runtime meshes are source-editable in workshop-stage.js, with separate paper cliff banks, layered sides and a hinged bridge. Floating dashed guide rails are player-facing editor selection aids and match the existing collision volumes. The decorative eraser shell is a standby prop; it cannot attack.

| Asset | Runtime source |
| --- | --- |
| Cliff pair + gorge | Procedural BoardCamera meshes in workshop-stage.js |
| One-tile hinge bridge | Same mesh and footprint in preview and applied state; finite 0.4 s hinge open |
| Paper face | Existing paper-quiet.webp |
| Second paper face | Existing paper-creased.webp, lightly tinted in a separate material |
| Selection / unfolding foley | New offline deterministic WebAudio synthesis in workshop-foley.js |
| Landing | Existing bundled sfx-13-land.mp3 (no external request) |

This is no-cost art production, not Meshy/fal/ElevenLabs generation. Their workshop cards are diegetic simulations. Lasso, collision and ink rules are unchanged from the first-room branch. There is no main/production registration or new API path.

Run PC coverage with `CHROMIUM_PATH=/path/to/chromium WORKSHOP_SHOT=/tmp/workshop.png python tests/workshop_lasso.py -v`. The same keyboard walkthrough should retain the 72% ring, retain the preview footprint when solid, and report no external requests. No physical GPU or listening signoff is inferred from browser automation.

## Approved vendor integration

- Meshy T2.5: one untextured cliff and one untextured bridge, no refine. Source results were 324 and 314 triangles; the Blender normalization script limits each projected runtime mesh to 294. The meshes supply the relief, bridge underside, and card preview. The original walkable surfaces and collision remain authoritative.
- fal FLUX Schnell: ivory front and cobalt underside, one 1024² source each, downscaled to bundled 512² WebP. The source seed pair is 2042117189 / 640426544. Flat tints are available even when a texture cannot load.
- ElevenLabs Sound Effects v2: one 0.6-second paper unfolding cue, bundled as mono Ogg. Apply plays this cue; missing decode falls back to procedural foley, and mute is respected.
- All assets are local at runtime. Provider status cards remain a timed editor simulation and do not start generations during play.
