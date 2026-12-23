# Street furniture + vehicles for KTH Walk (original designs).
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/props.py [-- furniture cars]
# Conventions: Blender Z-up; model "front" faces -Y (exports to three.js +Z). Named materials are contracts with the JS:
#   LampGlow (night emission), Paint (per-instance tint), HeadLight/TailLight, Flag (JS texture), Water.
import bpy, bmesh, math, os, sys, random
from mathutils import Vector, Matrix
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import mat, finish, loft, sect, cyl, box, reset

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')

def export(name):
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            for p in o.data.polygons: p.use_smooth = p.use_smooth
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False)
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in bpy.context.scene.objects if o.type == 'MESH')
    print('wrote', name, 'approx tris (pre-modifier)', tris)

def flat(o):
    for p in o.data.polygons: p.use_smooth = False
    return o

def rod(name, a, b, r, m, verts=8):
    a, b = Vector(a), Vector(b); d = b - a
    c = cyl(name, r, d.length, tuple((a + b) / 2), verts=verts)
    c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return finish(c, m)

def torus(name, R, r, loc, rot, m, maj=24, mn=6):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=maj, minor_segments=mn, location=loc, rotation=rot)
    o = bpy.context.active_object; o.name = name; return finish(o, m)

def lathe(name, prof, m, segs=16, loc=(0, 0, 0)):
    """Revolve a (r, z) profile around Z."""
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); rings = []
    for r, z in prof:
        rings.append([bm.verts.new((math.cos(k / segs * 6.2832) * r, math.sin(k / segs * 6.2832) * r, z)) for k in range(segs)])
    for i in range(len(rings) - 1):
        for k in range(segs):
            bm.faces.new([rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]])
    if prof[0][0] > 0: bm.faces.new(rings[0][::-1])
    if prof[-1][0] > 0: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); ob.location = loc
    return finish(ob, m)

# ---------------------------------------------------------------- materials (shared look)
def M():
    return dict(
        iron=mat('Iron', (0.035, 0.04, 0.045), metal=0.6, rough=0.45),
        steel=mat('Steel', (0.42, 0.44, 0.46), metal=0.8, rough=0.35),
        wood=mat('Wood', (0.42, 0.24, 0.12), rough=0.7),
        green=mat('BinGreen', (0.06, 0.2, 0.12), metal=0.3, rough=0.45),
        glow=mat('LampGlow', (1.0, 0.93, 0.78), emit=(1, 0.82, 0.55), emit_strength=0.0, rough=0.15),
        stone=mat('Stone', (0.33, 0.32, 0.3), rough=0.9),
        white=mat('White', (0.9, 0.9, 0.88), rough=0.5),
    )

# ---------------------------------------------------------------- lamps
def lantern_lamp():
    """Classic park lantern: fluted cast-iron post, four-paned lantern with cap."""
    reset(); m = M()
    lathe('base', [(0.0, 0), (0.2, 0), (0.2, 0.08), (0.15, 0.14), (0.13, 0.5), (0.1, 0.6), (0.085, 0.7)], m['iron'], 16)
    lathe('post', [(0.07, 0.7), (0.055, 3.1), (0.07, 3.15), (0.07, 3.22), (0.1, 3.28), (0.0, 3.3)], m['iron'], 12)
    # lantern body: tapered (wider top), 4 glass panes + frame
    lathe('lbase', [(0.0, 3.28), (0.14, 3.3), (0.14, 3.36), (0.0, 3.36)], m['iron'], 4).rotation_euler.z = math.pi / 4
    g = lathe('glass', [(0.0, 3.36), (0.15, 3.36), (0.21, 3.82), (0.0, 3.82)], m['glow'], 4); g.rotation_euler.z = math.pi / 4; flat(g)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 4
        rod('mull', (math.cos(a) * 0.152, math.sin(a) * 0.152, 3.36), (math.cos(a) * 0.215, math.sin(a) * 0.215, 3.83), 0.012, m['iron'], 4)
    c = lathe('cap', [(0.0, 3.82), (0.27, 3.82), (0.27, 3.86), (0.12, 4.02), (0.05, 4.06), (0.05, 4.12), (0.025, 4.18), (0.0, 4.2)], m['iron'], 4); c.rotation_euler.z = math.pi / 4; flat(c)
    export('lamp_lantern.glb')

def street_lamp():
    """Slim galvanised pole with a gentle curved arm toward -Y (road) and a flat LED head."""
    reset(); m = M()
    lathe('pole', [(0.0, 0), (0.1, 0), (0.1, 0.4), (0.075, 0.45), (0.05, 7.6), (0.0, 7.62)], m['steel'], 12)
    pts = []
    for k in range(10):
        t = k / 9; pts.append(Vector((0, -1.5 * t, 7.6 + math.sin(t * math.pi * 0.5) * 0.35 - t * t * 0.1)))
    for a, b in zip(pts, pts[1:]): rod('arm', a, b, 0.035, m['steel'], 8)
    end = pts[-1]
    h = box('head', (0.28, 0.75, 0.09), (0, end.y - 0.3, end.z - 0.03)); finish(h, m['steel'], bevel=(0.03, 2)); flat(h)
    l = box('lens', (0.22, 0.6, 0.02), (0, end.y - 0.3, end.z - 0.085)); finish(l, m['glow']); flat(l)
    export('lamp_street.glb')

# ---------------------------------------------------------------- bench, bin, bollard
def bench():
    """Park bench, 1.8 m: warm wooden slats on black cast-iron frames with armrests. Front = -Y."""
    reset(); m = M(); L = 1.8
    for x in (-0.78, 0.78):  # side frames
        for a, b, r in [((x, -0.22, 0), (x, -0.2, 0.44), 0.025), ((x, 0.2, 0), (x, 0.18, 0.44), 0.025), ((x, -0.24, 0.44), (x, 0.22, 0.44), 0.022),
                        ((x, 0.2, 0.42), (x, 0.3, 0.86), 0.022), ((x, -0.22, 0.42), (x, -0.2, 0.66), 0.02), ((x, -0.22, 0.66), (x, 0.15, 0.66), 0.022)]:
            rod('frame', a, b, r, m['iron'], 6)
        f = box('foot', (0.06, 0.5, 0.03), (x, 0, 0.015)); finish(f, m['iron'])
    for i in range(4):  # seat slats
        s = box('slat', (L, 0.085, 0.035), (0, -0.19 + i * 0.105, 0.46)); finish(s, m['wood'], bevel=(0.01, 1)); flat(s)
    for i in range(3):  # back slats, reclined
        z = 0.56 + i * 0.11; y = 0.22 + (z - 0.5) * 0.22
        s = box('back', (L, 0.035, 0.085), (0, y, z)); s.rotation_euler.x = -0.22; finish(s, m['wood'], bevel=(0.01, 1)); flat(s)
    export('bench.glb')

def bin_():
    """Green litter bin on a post with a dark lid and a cigarette plate."""
    reset(); m = M()
    rod('post', (0, 0.12, 0), (0, 0.12, 1.05), 0.035, m['iron'], 8)
    lathe('body', [(0.0, 0.32), (0.19, 0.32), (0.22, 0.36), (0.23, 0.98), (0.0, 0.98)], m['green'], 16)
    lathe('lid', [(0.0, 0.98), (0.245, 0.98), (0.245, 1.02), (0.2, 1.08), (0.0, 1.1)], m['iron'], 16)
    o = box('slot', (0.2, 0.02, 0.08), (0, -0.225, 0.92)); finish(o, m['iron'])
    export('bin.glb')

def bollard():
    reset(); m = M()
    lathe('b', [(0.0, 0), (0.11, 0), (0.11, 0.06), (0.09, 0.1), (0.085, 0.78), (0.1, 0.8), (0.1, 0.86), (0.07, 0.94), (0.0, 0.97)], m['iron'], 14)
    band = lathe('band', [(0.087, 0.66), (0.087, 0.72)], mat('Reflect', (0.85, 0.85, 0.82), rough=0.3), 14)
    export('bollard.glb')

# ---------------------------------------------------------------- bike + rack
def bike():
    """City bike (Paint = frame tint). Wheels in the YZ plane, front = -Y."""
    reset(); m = M(); paint = mat('Paint', (0.6, 0.1, 0.1), metal=0.3, rough=0.4); rub = mat('Tire', (0.02, 0.02, 0.02), rough=0.9)
    wr = 0.34; fy, ry = -0.53, 0.52
    for y in (fy, ry):
        torus('tire', wr, 0.022, (0, y, wr), (0, math.pi / 2, 0), rub, 28, 5)
        torus('rim', wr - 0.03, 0.01, (0, y, wr), (0, math.pi / 2, 0), m['steel'], 24, 4)
        for k in range(8):
            a = k / 8 * 6.283; rod('spoke', (0, y, wr), (0, y + math.cos(a) * (wr - 0.03), wr + math.sin(a) * (wr - 0.03)), 0.003, m['steel'], 3)
        cyl('hub', 0.03, 0.1, (0, y, wr), rot=(0, math.pi / 2, 0), verts=8); finish(bpy.context.active_object, m['steel'])
    bb = Vector((0, 0.02, 0.3)); st = Vector((0, 0.16, 0.82)); ht = Vector((0, -0.4, 0.78)); hb = Vector((0, -0.42, 0.62))
    for a, b in [(bb, st), (bb, hb), (st + Vector((0, 0.01, -0.1)), ht), (bb, Vector((0, ry, wr))), (st + Vector((0, 0, -0.1)), Vector((0, ry, wr))), (ht, Vector((0, fy, wr)))]:
        rod('tube', a, b, 0.022, paint, 8)
    rod('seatpost', st, st + Vector((0, 0.03, 0.12)), 0.014, m['steel'], 6)
    s = box('saddle', (0.13, 0.26, 0.05), tuple(st + Vector((0, 0.02, 0.15)))); finish(s, m['iron'], bevel=(0.02, 2))
    rod('stem', ht, ht + Vector((0, 0.02, 0.18)), 0.014, m['steel'], 6)
    rod('bar', ht + Vector((-0.28, 0.08, 0.2)), ht + Vector((0.28, 0.08, 0.2)), 0.012, m['steel'], 6)
    for x in (-0.28, 0.28): rod('grip', ht + Vector((x, 0.08, 0.2)), ht + Vector((x * 1.2, 0.12, 0.2)), 0.02, m['iron'], 6)
    # mudguards + rear rack + front basket (Swedish city bike)
    for y in (fy, ry):
        bpy.ops.mesh.primitive_torus_add(major_radius=wr + 0.03, minor_radius=0.02, major_segments=20, minor_segments=3, location=(0, y, wr), rotation=(0, math.pi / 2, 0))
        g = bpy.context.active_object
        bm = bmesh.new(); bm.from_mesh(g.data)
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.x < -0.05 or (v.co.y > 0.05 and y < 0) or (v.co.y < -0.05 and y > 0)], context='VERTS')  # keep upper arc
        bm.to_mesh(g.data); bm.free(); finish(g, paint)
    r = box('rack', (0.14, 0.36, 0.015), (0, ry - 0.02, wr + 0.38)); finish(r, m['iron'])
    rod('stay', (0, ry - 0.1, wr + 0.37), (0, ry + 0.02, wr), 0.008, m['iron'], 4)
    k = box('basket', (0.3, 0.24, 0.2), (0, fy - 0.08, 0.92)); finish(k, m['iron'], bevel=(0.02, 1))
    # hollow the basket by deleting its top face
    bm = bmesh.new(); bm.from_mesh(k.data); bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z > 0.9], context='FACES'); bm.to_mesh(k.data); bm.free()
    rod('kick', bb + Vector((0.04, 0.1, 0)), Vector((0.2, 0.35, 0.0)), 0.01, m['iron'], 4)
    export('bike.glb')

def rack():
    """Five-slot hoop rack along X, 0.7 m pitch."""
    reset(); m = M()
    for i in range(-2, 3):
        x = i * 0.7; pts = []
        for k in range(13):
            a = k / 12 * math.pi; pts.append(Vector((x, math.cos(a) * 0.3, 0.55 + math.sin(a) * 0.3 if 0 < k < 12 else 0.0)))
        pts[0] = Vector((x, 0.3, 0)); pts[-1] = Vector((x, -0.3, 0))
        pts = [pts[0], Vector((x, 0.3, 0.55))] + [Vector((x, math.cos(k / 10 * math.pi) * 0.3, 0.55 + math.sin(k / 10 * math.pi) * 0.25)) for k in range(1, 10)] + [Vector((x, -0.3, 0.55)), pts[-1]]
        for a, b in zip(pts, pts[1:]): rod('hoop', a, b, 0.022, m['steel'], 6)
    rod('rail', (-1.6, 0, 0.05), (1.6, 0, 0.05), 0.02, m['steel'], 6)
    export('rack.glb')

# ---------------------------------------------------------------- signs, flags, fountain, rocks
def signpost():
    """Wayfinding post with two blank finger panels (JS may texture 'SignFace')."""
    reset(); m = M(); face = mat('SignFace', (0.06, 0.2, 0.45), rough=0.4)
    lathe('post', [(0.0, 0), (0.05, 0), (0.045, 2.7), (0.06, 2.72), (0.0, 2.8)], m['iron'], 10)
    for z, d in ((2.35, 1), (2.0, -1)):
        b = box('panel', (0.85, 0.04, 0.2), (d * 0.46, 0, z)); finish(b, face, bevel=(0.01, 1)); flat(b)
        tip = bpy.data.meshes.new('tip'); to = bpy.data.objects.new('tip', tip); bpy.context.collection.objects.link(to)
        x0 = d * 0.885
        tip.from_pydata([(x0, -0.02, z - 0.1), (x0, -0.02, z + 0.1), (x0 + d * 0.12, -0.02, z), (x0, 0.02, z - 0.1), (x0, 0.02, z + 0.1), (x0 + d * 0.12, 0.02, z)], [], [(0, 1, 2), (5, 4, 3), (0, 2, 5, 3), (1, 4, 5, 2)])
        finish(to, face, smooth=False)
        for s in (-1, 1):  # white text-ish strokes
            ln = box('txt', (0.5, 0.004, 0.03), (d * 0.42, s * 0.022, z + 0.03)); finish(ln, m['white'])
            ln = box('txt', (0.3, 0.004, 0.025), (d * 0.36, s * 0.022, z - 0.04)); finish(ln, m['white'])
    export('signpost.glb')

def flagpole():
    """10 m white pole + ball; flag as a subdivided plane 'Flag' (UV 0..1) hanging off +X near the top."""
    reset(); m = M()
    lathe('pole', [(0.0, 0), (0.09, 0), (0.08, 0.3), (0.06, 0.35), (0.035, 10.0), (0.0, 10.02)], mat('PoleGrey', (0.5, 0.51, 0.52), metal=0.4, rough=0.45), 12)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.07, segments=12, ring_count=8, location=(0, 0, 10.07)); finish(bpy.context.active_object, mat('Gilt', (0.9, 0.7, 0.25), metal=1, rough=0.3))
    fl = mat('Flag', (1, 1, 1), rough=0.8)
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=16, y_subdivisions=10, size=1, location=(0, 0, 0))
    f = bpy.context.active_object; f.name = 'flag'
    for v in f.data.vertices: v.co = Vector(((v.co.x + 0.5) * 2.4 + 0.04, 0, 9.85 - (0.5 - v.co.y) * 1.5))
    # UVs: u along length, v up
    uv = f.data.uv_layers.active
    for loop in f.data.loops:
        co = f.data.vertices[loop.vertex_index].co; uv.data[loop.index].uv = ((co.x - 0.04) / 2.4, (co.z - 8.35) / 1.5)
    finish(f, fl, smooth=True)
    export('flagpole.glb')

def fountain(RR=6.8):
    """Borggården-style round pool (rim radius RR m) with a two-tier centre bowl and jets. Water/Spray named for JS."""
    reset(); m = M(); water = mat('Water', (0.2, 0.42, 0.52), metal=0.0, rough=0.04); spray = mat('Spray', (0.85, 0.93, 1.0), rough=0.1)
    stone2 = mat('Stone2', (0.4, 0.38, 0.35), rough=0.85)
    lathe('rim', [(RR - 0.35, -0.2), (RR - 0.35, 0.42), (RR - 0.4, 0.46), (RR - 0.4, 0.55), (RR + 0.12, 0.55), (RR + 0.12, 0.46), (RR + 0.05, 0.42), (RR + 0.05, -0.2)], stone2, 96)
    lathe('step', [(RR + 0.05, 0.12), (RR + 0.55, 0.12), (RR + 0.55, -0.2)], m['stone'], 96)
    lathe('floor', [(0.0, -0.05), (RR - 0.35, -0.05)], m['stone'], 48)
    lathe('water', [(0.0, 0.34), (RR - 0.34, 0.34)], water, 96)
    lathe('ped', [(0.0, -0.05), (0.75, -0.05), (0.75, 0.2), (0.45, 0.35), (0.35, 1.1), (0.5, 1.2)], stone2, 32)
    lathe('bowl', [(0.0, 1.15), (0.5, 1.15), (1.5, 1.35), (1.62, 1.5), (1.5, 1.52), (0.0, 1.4)], stone2, 48)
    lathe('w2', [(0.0, 1.46), (1.52, 1.46)], water, 48)
    lathe('ped2', [(0.0, 1.4), (0.22, 1.4), (0.16, 2.2), (0.28, 2.28)], stone2, 24)
    lathe('bowl2', [(0.0, 2.25), (0.3, 2.25), (0.75, 2.4), (0.8, 2.5), (0.72, 2.52), (0.0, 2.45)], stone2, 32)
    lathe('w3', [(0.0, 2.48), (0.73, 2.48)], water, 32)
    lathe('sheet', [(1.62, 1.5), (1.72, 1.1), (1.85, 0.35)], spray, 48)
    lathe('sheet2', [(0.8, 2.5), (0.86, 2.1), (0.95, 1.5)], spray, 32)
    lathe('jet', [(0.0, 2.45), (0.07, 2.6), (0.05, 3.6), (0.12, 3.9), (0.0, 4.05)], spray, 10)
    for k in range(8):  # ring of small jets arcing inward
        a = k / 8 * 6.2832; r0 = RR - 0.6
        pts = [Vector((math.cos(a) * (r0 - t * 2.2), math.sin(a) * (r0 - t * 2.2), 0.36 + math.sin(t * math.pi) * 1.3)) for t in [i / 8 for i in range(9)]]
        for p0, p1 in zip(pts, pts[1:]): rod('arc', p0, p1, 0.035, spray, 5)
    export('fountain.glb')

def rocks():
    """Three lumpy granite boulders (Stockholm erratics), flat-shaded, vertex-noise displaced."""
    reset(); m = mat('Rock', (0.16, 0.155, 0.15), rough=0.92); moss = mat('Moss', (0.1, 0.16, 0.05), rough=1.0)
    from mathutils import noise
    random.seed(3)
    for i in range(3):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.5, location=(i * 1.5 - 1.5, 0, 0.15))
        o = bpy.context.active_object; sx, sy, sz = random.uniform(0.8, 1.3), random.uniform(0.7, 1.1), random.uniform(0.45, 0.7)
        for v in o.data.vertices:
            n = v.co.normalized(); d = 1 + 0.22 * noise.noise(v.co * 2.5 + Vector((i * 3, 1, 2)))
            v.co = Vector((n.x * 0.5 * d * sx, n.y * 0.5 * d * sy, max(-0.12, n.z * 0.5 * d * sz)))
        finish(o, m, smooth=False)
        o.data.materials.append(moss)
        for p in o.data.polygons:
            if p.normal.z > 0.75 and random.random() < 0.6: p.material_index = 1
    export('rocks.glb')

# ---------------------------------------------------------------- vehicles
def car_body(kind):
    """Parametric body: returns dims. Sections along Y (front -Y), lofted + subdivided."""
    P = dict(
        sedan=dict(L=2.32, W=0.9, hood=0.98, roof=1.44, cab=(-0.75, -0.35, 0.75, 1.3), boot=0.98, rear=0.95),
        hatch=dict(L=2.02, W=0.88, hood=0.96, roof=1.48, cab=(-0.55, -0.15, 0.95, 1.6), boot=1.2, rear=1.18),
        estate=dict(L=2.4, W=0.92, hood=0.98, roof=1.46, cab=(-0.75, -0.35, 1.75, 2.2), boot=1.35, rear=1.3),
        suv=dict(L=2.35, W=0.96, hood=1.12, roof=1.72, cab=(-0.65, -0.25, 1.55, 2.0), boot=1.5, rear=1.45),
        van=dict(L=2.5, W=0.98, hood=1.15, roof=2.3, cab=(-1.6, -1.15, 2.2, 2.42), boot=2.2, rear=2.2),
        taxi=dict(L=2.4, W=0.92, hood=0.98, roof=1.46, cab=(-0.75, -0.35, 1.75, 2.2), boot=1.35, rear=1.3),
    )[kind]
    return P

def build_vehicle(kind):
    reset(); P = car_body(kind); L, W = P['L'], P['W']
    paint = mat('Paint', (0.75, 0.05, 0.05), metal=0.15, rough=0.38, clearcoat=0.3)
    glass = mat('Glass', (0.04, 0.06, 0.08), metal=0.6, rough=0.06)
    tire = mat('Tire', (0.02, 0.02, 0.022), rough=0.85); rim = mat('Rim', (0.28, 0.29, 0.31), metal=0.7, rough=0.45)
    trim = mat('Trim', (0.03, 0.03, 0.035), rough=0.6); head = mat('HeadLight', (0.62, 0.62, 0.6), emit=(1, 0.95, 0.8), emit_strength=0.0, rough=0.1)
    tail = mat('TailLight', (0.55, 0.03, 0.03), emit=(1, 0.05, 0.03), emit_strength=0.0, rough=0.2); chrome = mat('Chrome', (0.85, 0.85, 0.87), metal=1.0, rough=0.15)
    hood, boot, rear = P['hood'], P['boot'], P['rear']
    c0, c1, c2, c3 = P['cab']   # windscreen base, windscreen top, rear window top, rear window base (along Y)
    bottom = 0.3
    # lower body: belt line at hood height front, rising to boot height
    body = loft('body', [
        sect(-L, W * 0.86, 0.42, hood - 0.25, 0.12), sect(-L + 0.18, W * 0.97, bottom, hood - 0.08, 0.08), sect(-L + 0.7, W, bottom, hood, 0.05), sect(c0, W, bottom, hood + 0.02, 0.05),
        sect((c0 + c3) / 2, W, bottom, hood + 0.04, 0.05), sect(c3 - 0.05, W, bottom, min(boot, hood + 0.06) if kind in ('sedan',) else hood + 0.06, 0.05),
        sect(L - 0.5, W * 0.99, bottom, boot if kind == 'sedan' else hood + 0.07, 0.06), sect(L - 0.12, W * 0.95, bottom + 0.03, boot - 0.04 if kind == 'sedan' else hood + 0.04, 0.1), sect(L, W * 0.86, 0.4, (boot - 0.16) if kind == 'sedan' else hood - 0.05, 0.14)])
    finish(body, paint, bevel=(0.06, 2), subsurf=1)
    belt = hood + 0.03
    # greenhouse: windscreen -> roof -> rear window
    rf = P['roof']; tw = W * 0.78
    if kind == 'van':
        cab = loft('cab', [sect(c0, W * 0.96, belt - 0.05, belt + 0.02, 0.05), sect(c1, W * 0.95, belt - 0.05, rf - 0.05, 0.1), sect(L - 0.1, W * 0.95, belt - 0.05, rf - 0.05, 0.1), sect(L, W * 0.93, belt - 0.05, rf - 0.1, 0.1)])
        finish(cab, paint, bevel=(0.06, 2), subsurf=1)
        ws = loft('ws', [sect(c0 + 0.02, W * 0.9, belt + 0.02, belt + 0.06, 0.06), sect(c1 + 0.1, W * 0.86, belt + 0.06, rf - 0.18, 0.1), sect(c1 + 0.14, W * 0.86, belt + 0.06, rf - 0.18, 0.1)])
        finish(ws, glass, bevel=(0.03, 1))
        for sx in (-1, 1):  # cab side windows only
            g = box('sidewin', (0.02, 0.75, 0.5), (sx * W * 0.965, c1 + 0.45, belt + 0.38)); finish(g, glass, bevel=(0.01, 1))
    else:
        cab = loft('cab', [sect(c0, W * 0.92, belt - 0.05, belt + 0.02, 0.06), sect(c1, tw, belt - 0.05, rf, 0.12), sect(c2 - 0.12, tw, belt - 0.05, rf, 0.12),
                             sect(c2, tw * 0.98, belt - 0.05, rf - 0.04, 0.14), sect(c3, W * 0.9, belt - 0.05, (boot + 0.02) if kind == 'sedan' else belt + 0.04, 0.08)])
        finish(cab, glass, bevel=(0.04, 2), subsurf=1)
        roof = loft('roof', [sect(c1 + 0.05, tw - 0.1, rf - 0.03, rf + 0.03, 0.02), sect(c2 - 0.1, tw - 0.1, rf - 0.03, rf + 0.03, 0.02)]); finish(roof, paint, bevel=(0.025, 2), subsurf=1)
        if kind == 'taxi':
            t = box('taxisign', (0.5, 0.18, 0.1), (0, (c1 + c2) / 2, rf + 0.09)); finish(t, mat('TaxiSign', (0.95, 0.85, 0.1), emit=(1, 0.9, 0.3), emit_strength=0.0), bevel=(0.02, 1))
    # bumpers, grille, skirts
    fb = box('fbumper', (W * 1.9, 0.16, 0.2), (0, -L + 0.08, 0.38)); finish(fb, trim, bevel=(0.05, 2))
    rb = box('rbumper', (W * 1.88, 0.16, 0.2), (0, L - 0.06, 0.4)); finish(rb, trim, bevel=(0.05, 2))
    gr = box('grille', (W * 0.9, 0.04, 0.14), (0, -L + 0.03, hood - 0.28)); finish(gr, trim, bevel=(0.01, 1))
    for sx in (-1, 1):
        sk = box('skirt', (0.05, L * 1.15, 0.09), (sx * (W + 0.005), 0.0, 0.33)); finish(sk, trim, bevel=(0.02, 1))
        h = box('headlight', (0.38, 0.06, 0.11), (sx * W * 0.66, -L + 0.07, hood - 0.18)); finish(h, head, bevel=(0.03, 2))
        tz = (boot - 0.2) if kind == 'sedan' else (hood - 0.16 if kind != 'van' else 1.0)
        t = box('taillight', (0.34, 0.05, 0.12), (sx * W * 0.7, L - 0.01, tz)); finish(t, tail, bevel=(0.02, 2))
        mz = belt + 0.08 if kind != 'van' else belt + 0.2
        mr = box('mirror', (0.16, 0.09, 0.1), (sx * (W + 0.07), c0 + 0.12, mz)); finish(mr, paint, bevel=(0.03, 2))
        hd = box('handle', (0.02, 0.13, 0.025), (sx * (W + 0.005), (c0 + c3) / 2 - 0.1, belt - 0.12)); finish(hd, chrome)
        hd = box('handle', (0.02, 0.13, 0.025), (sx * (W + 0.005), (c0 + c3) / 2 + 0.55, belt - 0.12)); finish(hd, chrome)
    plate = mat('Plate', (0.92, 0.92, 0.9), rough=0.4)
    p = box('plate_f', (0.52, 0.02, 0.11), (0, -L - 0.01, 0.4)); finish(p, plate)
    p = box('plate_r', (0.52, 0.02, 0.11), (0, L + 0.01, 0.5)); finish(p, plate)
    wr = 0.355 if kind != 'suv' else 0.39; wb = (-L + 0.75, L - 0.75) if kind != 'van' else (-L + 0.8, L - 0.7)
    for y in wb:
        for sx in (-1, 1):
            x = sx * (W - 0.1)
            t = cyl('wheel', wr, 0.23, (x, y, wr), rot=(0, math.radians(90), 0), verts=20); finish(t, tire, bevel=(0.03, 1))
            r = cyl('rim', wr * 0.62, 0.24, (x + sx * 0.004, y, wr), rot=(0, math.radians(90), 0), verts=16); finish(r, rim, smooth=False)
            hb = cyl('hub', wr * 0.2, 0.25, (x + sx * 0.008, y, wr), rot=(0, math.radians(90), 0), verts=8); finish(hb, trim)
            # dark wheel-arch liner
            arch = cyl('arch', wr + 0.06, 0.2, (x - sx * 0.02, y, wr + 0.04), rot=(0, math.radians(90), 0), verts=16); finish(arch, trim)
    export('car_%s.glb' % kind)

def bus():
    """Articulated-length city bus body (12 m), red with dark window band. Front -Y."""
    reset(); L = 6.0; W = 1.27
    paint = mat('Paint', (0.75, 0.1, 0.1), metal=0.2, rough=0.35); glass = mat('Glass', (0.04, 0.06, 0.08), metal=0.6, rough=0.06)
    tire = mat('Tire', (0.02, 0.02, 0.022), rough=0.85); trim = mat('Trim', (0.05, 0.05, 0.06), rough=0.6); roofm = mat('Roof', (0.85, 0.85, 0.84), rough=0.5)
    head = mat('HeadLight', (0.62, 0.62, 0.6), emit=(1, 0.95, 0.8), emit_strength=0.0, rough=0.1); tail = mat('TailLight', (0.55, 0.03, 0.03), emit=(1, 0.05, 0.03), emit_strength=0.0)
    sign = mat('BusSign', (1.0, 0.6, 0.1), emit=(1, 0.6, 0.1), emit_strength=0.0)
    b = box('body', (W * 2, L * 2, 2.6), (0, 0, 1.65)); finish(b, paint, bevel=(0.12, 2))
    r = box('roofbox', (W * 1.6, L * 1.2, 0.25), (0, 0.6, 3.05)); finish(r, roofm, bevel=(0.08, 2))
    for sx in (-1, 1):
        g = box('band', (0.02, L * 2 - 0.6, 1.15), (sx * (W + 0.005), 0.1, 2.05)); finish(g, glass)
        for k in range(9): p = box('mull', (0.03, 0.06, 1.15), (sx * (W + 0.012), -L + 0.9 + k * 1.3, 2.05)); finish(p, trim)
    ws = box('windscreen', (W * 1.9, 0.02, 1.7), (0, -L - 0.005, 1.95)); finish(ws, glass)
    s = box('dest', (W * 1.4, 0.03, 0.22), (0, -L - 0.01, 3.0)); finish(s, sign)
    for sx in (-1, 1):
        h = box('hl', (0.3, 0.03, 0.12), (sx * 0.9, -L - 0.01, 0.75)); finish(h, head)
        t = box('tl', (0.15, 0.03, 0.4), (sx * 1.1, L + 0.01, 1.0)); finish(t, tail)
        for y in (-L + 1.4, L - 2.2):
            w = cyl('wheel', 0.5, 0.3, (sx * (W - 0.2), y, 0.5), rot=(0, math.radians(90), 0), verts=20); finish(w, tire)
            w = cyl('hub', 0.3, 0.32, (sx * (W - 0.2), y, 0.5), rot=(0, math.radians(90), 0), verts=12); finish(w, roofm)
    d = box('door', (0.02, 1.2, 2.1), (W + 0.012, -L + 1.9, 1.35)); finish(d, glass)   # doors on +X (kerb side in Sweden: right)
    d = box('door2', (0.02, 1.2, 2.1), (W + 0.012, 0.3, 1.35)); finish(d, glass)
    export('bus.glb')

def build_furniture():
    lantern_lamp(); street_lamp(); bench(); bin_(); bollard(); bike(); rack(); signpost(); flagpole(); fountain(); rocks()

def build_cars():
    for k in ('sedan', 'hatch', 'estate', 'suv', 'van', 'taxi'): build_vehicle(k)
    bus()

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['furniture', 'cars']
    os.makedirs(OUT, exist_ok=True)
    if 'furniture' in args: build_furniture()
    if 'cars' in args: build_cars()
    for fn in args:
        if fn.startswith('only:'): globals()[fn[5:]]()
