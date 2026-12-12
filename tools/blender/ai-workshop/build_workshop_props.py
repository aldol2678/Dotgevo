"""Editable low-poly DOTGEVO Workshop source. Run with: blender -b -P build_workshop_props.py"""
from pathlib import Path
import bpy

OUT = Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, rgba, roughness):
    m = bpy.data.materials.new(name)
    m.diffuse_color = rgba
    m.use_nodes = True
    p = m.node_tree.nodes.get("Principled BSDF")
    p.inputs["Base Color"].default_value = rgba
    p.inputs["Roughness"].default_value = roughness
    return m

ivory = mat("Paper | ivory front", (.84, .77, .61, 1), .94)
edge = mat("Paper | cut edge", (.57, .46, .30, 1), .91)
blue = mat("Paper | cobalt underside", (.09, .19, .34, 1), .95)
dark = mat("Paper | shadow fold", (.26, .26, .30, 1), .95)

def sheet(name, outline, sections, materials, bands, inset_origin=(0., 0.)):
    # XY outlines, Blender Z up. Each ring has an inner paper edge and an outer crease.
    n = len(outline)
    ox, oy = inset_origin
    verts = [((x-ox)*scale+ox+sx,(y-oy)*scale+oy+sy,z) for z,scale,sx,sy in sections for x,y in outline]
    faces, ids = [tuple(range(n))], [0]
    for k in range(len(sections)-1):
        for i in range(n):
            j = (i+1)%n
            faces.append((k*n+j,k*n+i,(k+1)*n+i,(k+1)*n+j))
            ids.append(bands[k][i%len(bands[k])])
    faces.append(tuple(reversed(range((len(sections)-1)*n,len(sections)*n))))
    ids.append(2)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    for m in materials:
        mesh.materials.append(m)
    uv = mesh.uv_layers.new(name="PaperUV")
    for poly, material in zip(mesh.polygons, ids):
        poly.material_index = material
        for i, li in enumerate(poly.loop_indices):
            x,y,z = mesh.vertices[mesh.loops[li].vertex_index].co
            uv.data[li].uv = (x/5+.5,y/5+.5) if poly.index in (0,len(mesh.polygons)-1) else ((i==1 or i==2)*.98,(i>=2)*.98)
    return obj

materials = (ivory, edge, blue, dark)
outline = [(-2.6,-1.55),(-.45,-1.78),(1.35,-1.75),(2.55,-1.2),(2.75,-.38),(2.43,.03),(2.58,.91),(1.78,1.53),(-.52,1.71),(-2.46,1.42)]
cliff = sheet("Workshop_Cliff",outline,[(0.,1.,0.,0.),(-.08,1.,0.,0.),(-.56,.88,-.10,-.07),(-1.32,.71,-.07,.09),(-1.57,.60,-.01,.12)],materials,[(1,),(1,3,2),(2,3,2,1),(3,2)])
cliff["anchor"]="Top centre at the walking surface; mirror along X for the far bank."

panel = [(0,-.56),(.9,-.56),(.99,-.48),(.99,.48),(.9,.56),(0,.56)]
bridge = []
for i in range(3):
    obj=sheet(f"Workshop_Bridge_Leaf_{i+1}",panel,[(0.,1.,0.,0.),(-.025,1.,0.,0.),(-.07,1.,0.,0.)],materials,[(1,),(2,)])
    obj.location.x=i*.99
    obj["hinge_axis"]="Local Y, along near edge at local X=0."
    bridge.append(obj)

def export(objects,name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active=objects[0]
    bpy.ops.export_scene.gltf(filepath=str(OUT/name),export_format='GLB',use_selection=True,export_animations=False)
    tris=0
    for o in objects:
        o.data.calc_loop_triangles()
        tris+=len(o.data.loop_triangles)
    print(f"ASSET {name} triangles={tris}")

export([cliff],"workshop-cliff.glb")
export(bridge,"workshop-bridge.glb")
cliff.location.x=-4.0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/"workshop-props.blend"))
