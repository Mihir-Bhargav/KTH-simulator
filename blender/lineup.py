# Render several GLBs side by side: Blender -b --python blender/lineup.py -- out.png spacing camdist elev a.glb b.glb ...
import bpy, sys, math, os
from mathutils import Vector
a = sys.argv[sys.argv.index('--') + 1:]
out, spacing, dist, elev, files = a[0], float(a[1]), float(a[2]), float(a[3]), a[4:]
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
for i, f in enumerate(files):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=f)
    for o in set(bpy.data.objects) - before:
        if o.parent is None: o.rotation_mode = 'XYZ'; o.rotation_euler.z += float(os.environ.get('ROT', '1.0')); o.location.x += (i - (len(files) - 1) / 2) * spacing
try:
    sc.render.engine = 'BLENDER_EEVEE_NEXT'
except Exception:
    sc.render.engine = 'BLENDER_EEVEE'
sc.render.resolution_x = 1400; sc.render.resolution_y = 700
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.6, 0.75, 0.95, 1); bg.inputs['Strength'].default_value = 1.0
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4; so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(45), 0, math.radians(30)); sc.collection.objects.link(so)
cam = bpy.data.cameras.new('c'); cam.lens = 40; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
span = spacing * len(files)
target = Vector((0, 0, elev * 0.5)); co.location = Vector((0, -dist, elev + dist * float(os.environ.get('UPK', '0.25'))))
co.rotation_euler = (target - co.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, 0)); g = bpy.context.active_object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.35, 0.36, 0.34, 1); g.data.materials.append(gm)
sc.render.filepath = out; bpy.ops.render.render(write_still=True)
