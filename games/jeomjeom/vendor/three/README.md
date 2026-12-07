# vendor/three

Three.js **0.187.0** (MIT), copied unmodified from the npm package `three@0.187.0`
(`build/three.module.js` + `build/three.core.js`; the module file imports the core
file by relative path, so both must stay in the same folder).

No CDN is used at runtime (jam rule: self-contained bundle). The game resolves the
bare specifier `three` through the import map in `index.html`.
