# VIEWPORT paper props

Blender 4.3.2 source for the folded paper cube (66 triangles) and the board clip (48 triangles). The GLBs are reference exports, not additional runtime requests. The game projects the lightweight Blender geometry data locally and preserves the existing boss and Fold Studio rigs.

Regenerate from the repository root:

```sh
blender --background --factory-startup --python tools/blender/viewport-paper/build_viewport_props.py -- /tmp/dotgevo-viewport
cp /tmp/dotgevo-viewport/viewport-mesh-data.js games/jeomjeom/src/v2/
```
