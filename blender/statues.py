# Carl Milles' two granite guardian dogs ("dog-like figures inspired by Cerberus", Millesgarden) on the tall end piers
# of the Borggarden gate fence. Stylised archaic block-carving: heavy body, column legs, blunt head, thick neck ruff,
# tail wrapped on the haunch, standing on a thin carved base slab. Sculpted from metaballs -> voxel remesh -> chisel
# noise -> decimate, smooth shaded. Faces +X (three.js +X), base at z = 0, ~1.4 m long, ~1.1 m high.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/statues.py
import bpy, bmesh, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import mat, finish, box, reset, export
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')

def ball(mb, kind, co, r, size=None, rot=None, stiff=2.0):
    e = mb.elements.new(); e.type = kind; e.co = co; e.radius = r; e.stiffness = stiff
    if size is not None:
        if kind == 'CAPSULE': e.size_x = size
        else: e.size_x, e.size_y, e.size_z = size
    if rot is not None: e.rotation = rot
    return e

def quat_y(a):  # rotation about Y (tilts a capsule's x axis in the XZ plane)
    return (math.cos(a / 2), 0, math.sin(a / 2), 0)

def quat_z(a): return (math.cos(a / 2), 0, 0, math.sin(a / 2))

def quat_mul(a, b):
    w1, x1, y1, z1 = a; w2, x2, y2, z2 = b
    return (w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2, w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2)

def cerberus():
    reset()
    stone = mat('Stone', (0.36, 0.35, 0.33), rough=0.85)
    md = bpy.data.metaballs.new('dog'); md.resolution = 0.022; md.render_resolution = 0.022; md.threshold = 0.6
    ob = bpy.data.objects.new('dog', md); bpy.context.collection.objects.link(ob)
    E = 'ELLIPSOID'; C = 'CAPSULE'; B = 'BALL'
    # trunk: deep chest, level back, heavy haunch
    ball(md, E, (0.0, 0, 0.64), 0.5, (0.98, 0.62, 0.62))
    ball(md, E, (0.30, 0, 0.64), 0.5, (0.66, 0.68, 0.76))      # chest / shoulders
    ball(md, E, (-0.34, 0, 0.62), 0.5, (0.62, 0.66, 0.72))     # haunch
    ball(md, E, (0.34, 0, 0.44), 0.4, (0.58, 0.6, 0.6))       # brisket, low and broad
    # neck ruff (the Cerberus mane) and head, slightly lowered, looking ahead
    ball(md, E, (0.52, 0, 0.80), 0.44, (0.66, 0.84, 0.8))
    ball(md, E, (0.72, 0, 0.88), 0.36, (0.7, 0.68, 0.62))    # skull
    ball(md, E, (0.92, 0, 0.80), 0.22, (0.95, 0.8, 0.66))     # muzzle block
    ball(md, E, (0.88, 0, 0.71), 0.15, (1.0, 0.85, 0.5))       # jaw
    for s in (-1, 1):
        ball(md, E, (0.66, s * 0.13, 1.02), 0.12, (0.75, 0.6, 1.0))   # small cropped ears
        ball(md, E, (0.8, s * 0.1, 0.94), 0.08, (1, 1, 0.6))  # brow bosses
    # legs: column-like, front pair straight, hind pair with a gentle hock
    for s in (-1, 1):
        y = s * 0.18
        ball(md, C, (0.38, y, 0.28), 0.15, 0.17, rot=quat_y(math.pi / 2))         # front leg (vertical capsule)
        ball(md, E, (0.43, y, 0.07), 0.15, (1.25, 0.9, 0.55))                     # front paw
        ball(md, E, (-0.36, y, 0.46), 0.24, (1.0, 0.8, 1.15))                     # thigh
        ball(md, C, (-0.40, y, 0.24), 0.14, 0.14, rot=quat_y(math.pi / 2 - 0.12))  # hind shank
        ball(md, E, (-0.35, y, 0.07), 0.15, (1.25, 0.9, 0.55))                   # hind paw
    # tail wrapped down over the left haunch
    ball(md, C, (-0.66, 0.08, 0.45), 0.08, 0.12, rot=quat_y(math.pi / 2 - 0.3))
    ball(md, C, (-0.56, 0.24, 0.26), 0.07, 0.1, rot=quat_mul(quat_z(0.7), quat_y(0.2)))
    # -> mesh
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    bpy.ops.object.convert(target='MESH'); dog = bpy.context.active_object
    # voxel remesh evens the topology; displace with a coarse noise = chisel facets, then smooth a touch
    r = dog.modifiers.new('rm', 'REMESH'); r.mode = 'VOXEL'; r.voxel_size = 0.018
    tex = bpy.data.textures.new('chisel', 'VORONOI'); tex.noise_scale = 0.09; tex.distance_metric = 'DISTANCE'
    d = dog.modifiers.new('ch', 'DISPLACE'); d.texture = tex; d.strength = 0.012; d.mid_level = 0.5
    tex2 = bpy.data.textures.new('grain', 'CLOUDS'); tex2.noise_scale = 0.03
    d2 = dog.modifiers.new('gr', 'DISPLACE'); d2.texture = tex2; d2.strength = 0.004
    sm = dog.modifiers.new('sm', 'SMOOTH'); sm.factor = 0.5; sm.iterations = 3
    dc = dog.modifiers.new('dc', 'DECIMATE'); dc.ratio = 0.14
    bpy.context.view_layer.objects.active = dog
    for m in list(dog.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)
    # cut flat at the base so it sits on the slab
    bm = bmesh.new(); bm.from_mesh(dog.data)
    for v in bm.verts:
        if v.co.z < 0.03: v.co.z = 0.03
    bm.to_mesh(dog.data); bm.free()
    finish(dog, stone)
    print('dog tris', sum(len(p.vertices) - 2 for p in dog.data.polygons))
    # carved base slab under the paws
    b = box('slab', (1.36, 0.6, 0.08), (0.04, 0, 0.04)); finish(b, stone, bevel=(0.02, 2), smooth=False)
    export(os.path.join(OUT, 'cerberus.glb'))

if __name__ == '__main__':
    cerberus()
