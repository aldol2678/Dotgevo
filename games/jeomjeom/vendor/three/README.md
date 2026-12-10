# vendor/three

Three.js **0.187.0** (MIT), copied unmodified from the npm package `three@0.187.0`
(`build/three.module.js` + `build/three.core.js`; the module file imports the core
file by relative path, so both must stay in the same folder).

No CDN is used at runtime (jam rule: self-contained bundle). The game resolves the
bare specifier `three` through the import map in `index.html`.

## examples/jsm (v2 three.js layer)

Copied unmodified from the same `three@0.187.0` package (the `three.module.js` in this
folder is byte-identical to the package's, so the loaders match it):

- `examples/jsm/loaders/GLTFLoader.js` — loads Meshy boss/gizmo GLBs (`src/v2/models.js`).
- `examples/jsm/loaders/DRACOLoader.js` — Draco decompression; the v1 Meshy GLBs are
  Draco-compressed, so every GLB load wires one. It reads its decoder from
  `examples/jsm/libs/draco/` (see `DRACO_DECODER_PATH` in `src/v2/models.js`).
- `examples/jsm/utils/BufferGeometryUtils.js`, `SkeletonUtils.js` — imported by GLTFLoader.
- `examples/jsm/libs/draco/` — `draco_decoder.js`, `draco_decoder.wasm`,
  `draco_wasm_wrapper.js` (+ the upstream README).

`v2.html` maps the `three/addons/` prefix to `examples/jsm/`, so the loaders are
imported as `three/addons/loaders/GLTFLoader.js`. Nothing under `examples/jsm/` is
fetched until a model is listed in `assets/v2/models/index.json`.
