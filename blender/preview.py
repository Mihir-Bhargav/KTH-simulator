import bpy, sys, math, os
from mathutils import Vector
name, cam_loc, target, out, GZ = (sys.argv[sys.argv.index('--') + 1:] + ['0'])[:5]; GZ = float(GZ)
cam_loc = Vector([float(v) for v in cam_loc.split(',')]); target = Vector([float(v) for v in target.split(',')])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=name)
sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; sc.cycles.device = 'CPU'
sc.render.resolution_x = 900; sc.render.resolution_y = 560
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
bg = w.node_tree.nodes['Background']; bg.inputs['Color'].default_value = (0.55, 0.7, 0.9, 1); bg.inputs['Strength'].default_value = 1.1
sun = bpy.data.lights.new('sun', 'SUN'); sun.energy = 4; so = bpy.data.objects.new('sun', sun); so.rotation_euler = (math.radians(50), 0, math.radians(35)); sc.collection.objects.link(so)
cam = bpy.data.cameras.new('c'); cam.lens = 45; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
co.location = cam_loc; co.rotation_euler = (target - cam_loc).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, GZ)); g = bpy.context.active_object
gm = bpy.data.materials.new('g'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.3, 0.3, 0.32, 1); g.data.materials.append(gm)
sc.render.filepath = out; bpy.ops.render.render(write_still=True)
