# Core landmark assets (original designs): gold crest medallion, tall gate flag pole.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/core.py
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import mat, finish, cyl, box, reset, export
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')

def torus(R, r, y, m, maj=96, mn=10, loc=(0, 0, 0), rot=(math.radians(90), 0, 0)):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=maj, minor_segments=mn, location=(loc[0], y, loc[2]), rotation=rot)
    return finish(bpy.context.active_object, m)

def sphere(r, loc, m, seg=12):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=seg, ring_count=max(6, seg // 2), location=loc); return finish(bpy.context.active_object, m)

def text(body, size, z, m, y=0.0, extrude=0.03, spacing=1.0, bold=True):
    bpy.ops.object.text_add(location=(0, y, z), rotation=(math.radians(90), 0, math.radians(180)))
    o = bpy.context.active_object; d = o.data; d.body = body; d.size = size; d.align_x = 'CENTER'; d.align_y = 'CENTER'
    d.extrude = extrude; d.bevel_depth = 0.006; d.space_character = spacing; d.offset_y = 0
    o.data.materials.append(m); return o

def crest():
    """Facade medallion: open double gold ring (beaded band between), KTH + VETENSKAP / OCH KONST lettering, crown on top.
    Faces +Y (three.js -Z); radius 1 (scale in JS). The brick wall shows through the open centre."""
    reset()
    gold = mat('Gold', (1.0, 0.74, 0.32), metal=0.85, rough=0.32)
    # rings + band
    torus(1.0, 0.065, 0.06, gold); torus(0.84, 0.04, 0.06, gold)
    me = bpy.data.meshes.new('band'); ob = bpy.data.objects.new('band', me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); N = 96; inner = []; outer = []
    for k in range(N):
        a = k / N * 2 * math.pi; inner.append(bm.verts.new((math.cos(a) * 0.86, 0.02, math.sin(a) * 0.86))); outer.append(bm.verts.new((math.cos(a) * 0.98, 0.02, math.sin(a) * 0.98)))
    for k in range(N): bm.faces.new([inner[k], inner[(k + 1) % N], outer[(k + 1) % N], outer[k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); finish(ob, gold)
    md = ob.modifiers.new('s', 'SOLIDIFY'); md.thickness = 0.03
    for k in range(40):  # beads on the band
        a = k / 40 * 2 * math.pi
        if abs(math.cos(a)) < 0.2 and math.sin(a) > 0: continue  # crown sits over the top
        sphere(0.03, (math.cos(a) * 0.92, 0.07, math.sin(a) * 0.92), gold, seg=8)
    # lettering
    text('KTH', 0.6, 0.12, gold, y=0.05, extrude=0.05, spacing=1.08)
    bar = box('bar', (1.05, 0.04, 0.028), (0, 0.06, -0.2)); finish(bar, gold)
    text('VETENSKAP', 0.15, -0.34, gold, y=0.05, extrude=0.025, spacing=1.1)
    text('OCH KONST', 0.15, -0.53, gold, y=0.05, extrude=0.025, spacing=1.1)
    # crown (original simple design): band, five points with pearls, two arches, orb and cross
    cz = 1.02; before = set(bpy.data.objects)
    b1 = box('cband', (0.78, 0.12, 0.13), (0, 0.08, cz + 0.06)); finish(b1, gold, bevel=(0.015, 2))
    b2 = box('cband2', (0.86, 0.13, 0.04), (0, 0.08, cz - 0.01)); finish(b2, gold, bevel=(0.01, 2))
    for i, x in enumerate([-0.36, -0.18, 0.0, 0.18, 0.36]):
        h = 0.26 if i % 2 == 0 else 0.18
        c = cyl('pt', 0.075, h, (x, 0.08, cz + 0.12 + h / 2), verts=4); c.rotation_euler = (0, 0, math.radians(45))
        bpy.ops.object.transform_apply(rotation=True); bm = bmesh.new(); bm.from_mesh(c.data)
        top = [v for v in bm.verts if v.co.z > 0.0]
        for v in top: v.co.x *= 0.08; v.co.y *= 0.08
        bm.to_mesh(c.data); bm.free(); finish(c, gold)
        sphere(0.045, (x, 0.08, cz + 0.13 + h + 0.03), gold, seg=10)
    for s in (-1, 1):  # arches
        bpy.ops.mesh.primitive_torus_add(major_radius=0.3, minor_radius=0.03, major_segments=32, minor_segments=6, location=(s * 0.0, 0.08, cz + 0.16), rotation=(math.radians(90), 0, 0))
        t = bpy.context.active_object; bm = bmesh.new(); bm.from_mesh(t.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y < -0.01 or (s < 0 and v.co.x > 0.02) or (s > 0 and v.co.x < -0.02)], context='VERTS')
        bm.to_mesh(t.data); bm.free(); t.scale = (1.2, 1, 1.15); finish(t, gold)
    sphere(0.085, (0, 0.08, cz + 0.58), gold, seg=14)
    finish(box('cr1', (0.035, 0.05, 0.2), (0, 0.08, cz + 0.74)), gold); finish(box('cr2', (0.13, 0.05, 0.035), (0, 0.08, cz + 0.76)), gold)
    bpy.context.view_layer.update()
    for o in set(bpy.data.objects) - before:   # crown 1.5x, pivot at its base on the ring
        for v in o.data.vertices: v.co = (o.matrix_world @ v.co)
        o.matrix_world = Matrix.Identity(4)
        for v in o.data.vertices: v.co.x *= 1.5; v.co.y = 0.08 + (v.co.y - 0.08) * 1.3; v.co.z = (cz - 0.06) + (v.co.z - (cz - 0.06)) * 1.5
    export(os.path.join(OUT, 'crest.glb'))

def lathe(name, prof, m, segs=12):
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); rings = [[bm.verts.new((math.cos(k / segs * 6.2832) * r, math.sin(k / segs * 6.2832) * r, z)) for k in range(segs)] for r, z in prof]
    for i in range(len(rings) - 1):
        for k in range(segs): bm.faces.new([rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return finish(ob, m)

def flagpole_tall(H=18.0, FW=3.2, FH=2.0):
    """18 m tapered dark-bronze pole on a granite foot, gilt knob; flag 'Flag' (UV 0..1) off +X below the top."""
    reset()
    pole = mat('PoleBronze', (0.2, 0.16, 0.13), metal=0.55, rough=0.42)
    lathe('pole', [(0.0, 0.0), (0.16, 0.0), (0.15, 0.5), (0.11, 0.62), (0.105, 1.2), (0.05, H), (0.0, H + 0.02)], pole, 14)
    foot = mat('Granite', (0.34, 0.33, 0.31), rough=0.9)
    b = box('foot', (0.7, 0.7, 0.25), (0, 0, 0.1)); finish(b, foot, bevel=(0.03, 2))
    sphere(0.13, (0, 0, H + 0.12), mat('Gilt', (0.9, 0.7, 0.25), metal=1, rough=0.3), seg=14)
    fl = mat('Flag', (1, 1, 1), rough=0.8)
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=20, y_subdivisions=12, size=1, location=(0, 0, 0))
    f = bpy.context.active_object; f.name = 'flag'; top = H - 0.2
    for v in f.data.vertices: v.co = Vector(((v.co.x + 0.5) * FW + 0.06, 0, top - (0.5 - v.co.y) * FH))
    uv = f.data.uv_layers.active
    for loop in f.data.loops:
        co = f.data.vertices[loop.vertex_index].co; uv.data[loop.index].uv = ((co.x - 0.06) / FW, (co.z - (top - FH)) / FH)
    finish(f, fl, smooth=True)
    # halyard line
    finish(box('halyard', (0.012, 0.012, H - 1.5), (0.07, 0, (H - 1.5) / 2 + 1.2)), mat('Rope', (0.8, 0.8, 0.76), rough=0.8))
    export(os.path.join(OUT, 'flagpole_tall.glb'))

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['crest', 'flag']
    if 'crest' in args: crest()
    if 'flag' in args: flagpole_tall()
