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
