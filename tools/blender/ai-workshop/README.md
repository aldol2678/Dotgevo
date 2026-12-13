# AI Workshop · editable paper kit

Art source for the first room. Run `blender -b -P tools/blender/ai-workshop/build_workshop_props.py` to regenerate both GLBs and the editable Blender scene. Blender 4.3.2 imported both exports with UVs and intact topology:

| Asset | Triangles | Bytes | Pivot |
| --- | ---: | ---: | --- |
| workshop-cliff.glb | 96 | 10,288 | Centre of the walkable top; mirror for the far bank |
| workshop-bridge.glb | 96 | 12,612 | Start of the bridge, each of the three leaves has its own near-edge Y hinge in Blender |

These are art source files, not runtime downloads. The first-room build draws paper faces with the existing BoardCamera and the actual bridge collision bounds. It reuses the two existing paper textures and existing landing cue, and synthesizes the paper movement cues offline. No vendor generation is required. The shared art rule is a light paper face, warm cut edge and cool underside.
