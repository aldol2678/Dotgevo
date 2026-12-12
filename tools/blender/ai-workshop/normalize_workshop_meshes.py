"""Normalize the approved Meshy geometry without changing physics. Blender 4.3+.
Run: blender -b -P normalize_workshop_meshes.py -- CLIFF.glb BRIDGE.glb OUTPUT.js
"""
import json,sys
from pathlib import Path
import bpy

def load(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    o=next(o for o in bpy.context.scene.objects if o.type=='MESH')
    bpy.context.view_layer.objects.active=o
    for obj in bpy.context.selected_objects: obj.select_set(False)
    o.select_set(True)
    o.data.calc_loop_triangles()
    original=len(o.data.loop_triangles)
    if original>300:
        d=o.modifiers.new("Web triangle budget","DECIMATE")
        d.ratio=294/original
        bpy.ops.object.modifier_apply(modifier=d.name)
    o.data.calc_loop_triangles()
    v=[o.matrix_world @ v.co for v in o.data.vertices]
    lo=[min(p[i] for p in v) for i in range(3)]
    hi=[max(p[i] for p in v) for i in range(3)]
    q=[[round((p[i]-lo[i])/max(1e-7,hi[i]-lo[i]),4) for i in range(3)] for p in v]
    faces=[list(f.vertices) for f in o.data.loop_triangles]
    assert 50<=len(faces)<=300
    print(Path(path).name, original, "→", len(faces))
    return dict(v=q,f=faces)

p=sys.argv[sys.argv.index('--')+1:]
out={k:load(a) for k,a in zip(('cliff','bridge'),p[:2])}
Path(p[2]).write_text("// Meshy T2.5, normalized in Blender; geometry only, no collision.\nexport const workshopMeshes = "+json.dumps(out,separators=(',',':'))+";\n")
