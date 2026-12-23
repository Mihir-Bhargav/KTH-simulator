# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/assets.py
import bpy, bmesh, math, os
from mathutils import Vector

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, color, metal=0.0, rough=0.5, emit=None, emit_strength=0.0, clearcoat=0.0, alpha=None):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    if clearcoat:
        for k in ('Coat Weight', 'Clearcoat'):
            if k in b.inputs: b.inputs[k].default_value = clearcoat
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*emit, 1); b.inputs['Emission Strength'].default_value = emit_strength
    return m

def finish(obj, m, bevel=None, subsurf=0, smooth=True):
    obj.data.materials.clear(); obj.data.materials.append(m)
    if bevel:
        md = obj.modifiers.new('bev', 'BEVEL'); md.width = bevel[0]; md.segments = bevel[1]; md.limit_method = 'ANGLE'
    if subsurf:
        md = obj.modifiers.new('sub', 'SUBSURF'); md.levels = subsurf; md.render_levels = subsurf
    if smooth: bpy.ops.object.shade_smooth() if False else [setattr(p, 'use_smooth', True) for p in obj.data.polygons]
    return obj

def loft(name, rings, closed=True):
    """rings: list of lists of 4 (x,y,z) verts (rectangular cross sections along the length); builds a lofted solid."""
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); vs = [[bm.verts.new(p) for p in r] for r in rings]
    n = len(rings[0])
    for i in range(len(rings) - 1):
        for j in range(n):
            bm.faces.new([vs[i][j], vs[i][(j + 1) % n], vs[i + 1][(j + 1) % n], vs[i + 1][j]])
    bm.faces.new(vs[0][::-1]); bm.faces.new(vs[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); return ob

def sect(y, hw, z0, z1, inset=0.0):
    # cross-section at length y: half-width hw, bottom z0, top z1 (inset narrows the top)
    return [(-hw, y, z0), (hw, y, z0), (hw - inset, y, z1), (-hw + inset, y, z1)]

def cyl(name, r, depth, loc, rot=(0, 0, 0), verts=32):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object; o.name = name; return o

def box(name, size, loc):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.active_object; o.scale = size; o.name = name
    bpy.ops.object.transform_apply(scale=True); return o

def export(path, selection=None):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False, export_vertex_color='ACTIVE')

# ====================================================== CAR ======================================================
def build_car():
    reset()
    paint = mat('Paint', (0.75, 0.05, 0.05), metal=0.45, rough=0.22, clearcoat=1.0)
    glass = mat('Glass', (0.03, 0.05, 0.08), metal=0.9, rough=0.04)
    tire = mat('Tire', (0.015, 0.015, 0.016), rough=0.85)
    rim = mat('Rim', (0.75, 0.77, 0.8), metal=1.0, rough=0.25)
    trim = mat('Trim', (0.025, 0.025, 0.03), rough=0.55)
    head = mat('HeadLight', (1, 1, 0.92), emit=(1, 0.95, 0.8), emit_strength=0.0, rough=0.1)
    tail = mat('TailLight', (0.6, 0.02, 0.02), emit=(1, 0.05, 0.03), emit_strength=0.0, rough=0.2)
    chrome = mat('Chrome', (0.9, 0.9, 0.92), metal=1.0, rough=0.15)

    L = 2.25  # half length
    # lower body: nose to tail, rounded
    body = loft('body', [
        sect(-L, 0.80, 0.42, 0.70, 0.18), sect(-L + 0.25, 0.90, 0.28, 0.88, 0.1), sect(-1.0, 0.92, 0.28, 0.98, 0.04),
        sect(0.6, 0.92, 0.28, 0.98, 0.04), sect(1.65, 0.91, 0.30, 0.95, 0.06), sect(L - 0.1, 0.86, 0.38, 0.88, 0.14), sect(L, 0.76, 0.50, 0.78, 0.2)])
    finish(body, paint, bevel=(0.07, 3), subsurf=2)
    # cabin (glass greenhouse) + roof
    cabin = loft('cabin', [sect(-0.95, 0.72, 0.95, 1.18, 0.34), sect(-0.55, 0.80, 0.95, 1.42, 0.30), sect(0.65, 0.80, 0.95, 1.43, 0.30), sect(1.35, 0.74, 0.95, 1.20, 0.36)])
    finish(cabin, glass, bevel=(0.05, 3), subsurf=2)
    roof = loft('roof', [sect(-0.5, 0.47, 1.41, 1.455, 0.0), sect(0.62, 0.47, 1.41, 1.455, 0.0)]); finish(roof, paint, bevel=(0.025, 3), subsurf=1)
    # bumpers + grille + lower trim
    fb = box('fbumper', (1.6, 0.14, 0.18), (0, -L + 0.06, 0.36)); finish(fb, trim, bevel=(0.05, 3))
    rb = box('rbumper', (1.55, 0.14, 0.18), (0, L - 0.04, 0.38)); finish(rb, trim, bevel=(0.05, 3))
    gr = box('grille', (0.8, 0.04, 0.16), (0, -L + 0.02, 0.62)); finish(gr, trim, bevel=(0.01, 2))
    sk = box('skirtL', (0.06, 3.0, 0.1), (-0.92, 0.0, 0.34)); finish(sk, trim, bevel=(0.02, 2)); sk2 = box('skirtR', (0.06, 3.0, 0.1), (0.92, 0.0, 0.34)); finish(sk2, trim, bevel=(0.02, 2))
    # lights
    for sx in (-1, 1):
        h = box('headlight', (0.42, 0.06, 0.12), (sx * 0.6, -L + 0.07, 0.66)); finish(h, head, bevel=(0.03, 3))
        t = box('taillight', (0.42, 0.05, 0.1), (sx * 0.58, L - 0.02, 0.7)); finish(t, tail, bevel=(0.03, 3))
        m = box('mirror', (0.18, 0.1, 0.1), (sx * 0.98, -0.65, 1.08)); finish(m, paint, bevel=(0.03, 3))
        hd = box('handle', (0.02, 0.14, 0.025), (sx * 0.935, 0.1, 0.9)); finish(hd, chrome)
    # wheels (named for animation)
    wr = 0.34
    for nm, x, y in (('FL', -0.9, -1.42), ('FR', 0.9, -1.42), ('RL', -0.9, 1.35), ('RR', 0.9, 1.35)):
        t = cyl('wheel_' + nm, wr, 0.24, (x, y, wr), rot=(0, math.radians(90), 0), verts=40); finish(t, tire, bevel=(0.03, 3))
        r = cyl('rim_' + nm, wr * 0.66, 0.255, (x + (0.005 if x > 0 else -0.005), y, wr), rot=(0, math.radians(90), 0), verts=40); finish(r, rim)
        sgn = 1 if x > 0 else -1
        dk = cyl('rimdark_' + nm, wr * 0.52, 0.26, (x + sgn * 0.006, y, wr), rot=(0, math.radians(90), 0), verts=40); finish(dk, trim)
        for k in range(5):  # spokes built as thin wedges around the hub, pivoting about the wheel centre
            ang = k * 2 * math.pi / 5
            bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0)); sp = bpy.context.active_object; sp.scale = (0.03, 0.05, wr * 0.55); sp.name = 'spoke'
            bpy.ops.object.transform_apply(scale=True)
            sp.location = (0, 0, 0); sp.rotation_euler = (ang, 0, 0)
            bpy.ops.object.transform_apply(rotation=True)
            sp.location = (x + sgn * 0.02, y, wr); finish(sp, rim)
        hub = cyl('hub_' + nm, wr * 0.16, 0.30, (x + sgn * 0.02, y, wr), rot=(0, math.radians(90), 0), verts=24); finish(hub, chrome)
    export(os.path.join(OUT, 'car.glb'))

# ====================================================== CREST ======================================================
def build_crest():
    reset()
    gold = mat('Gold', (1.0, 0.72, 0.22), metal=1.0, rough=0.22)
    enamel = mat('Enamel', (0.04, 0.12, 0.34), metal=0.3, rough=0.3, clearcoat=1.0)
    # facing +Y (forward) so it hangs on a wall whose normal is +Y
    def disc(name, r, depth, y, material, verts=96):
        o = cyl(name, r, depth, (0, y, 0), rot=(math.radians(90), 0, 0), verts=verts); finish(o, material, bevel=(min(0.012, depth * 0.4), 3)); return o
    disc('plate', 0.92, 0.06, 0.0, gold)
    disc('enamel', 0.70, 0.05, 0.05, enamel)
    ring = bpy.data.objects.new('ring', bpy.data.meshes.new('ring')); bpy.context.collection.objects.link(ring)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.80, minor_radius=0.05, major_segments=96, minor_segments=16, location=(0, 0.08, 0), rotation=(math.radians(90), 0, 0))
    t = bpy.context.active_object; finish(t, gold)
    # sunburst rays between enamel and rim
    for k in range(48):
        a = k * 2 * math.pi / 48
        r = box('ray', (0.028, 0.03, 0.10), (math.cos(a) * 0.76, 0.075, math.sin(a) * 0.76)); r.rotation_euler = (0, -a + math.pi / 2, 0)
        r.rotation_euler = (0, 0, 0)
        bpy.context.view_layer.objects.active = r
        r.rotation_mode = 'XYZ'; r.rotation_euler = (0, math.radians(90) - a, 0) if False else (0, 0, 0)
        # orient the ray radially about the Y axis (disc faces +Y)
        r.rotation_euler = (0, 0, 0); r.rotation_euler.y = -a + math.pi / 2; r.rotation_euler.x = 0
        finish(r, gold, bevel=(0.006, 2))
    # lettering
    def text(body, size, z, y=0.085, extrude=0.025):
        bpy.ops.object.text_add(location=(0, y, z), rotation=(math.radians(90), 0, math.radians(180)))
        o = bpy.context.active_object; o.data.body = body; o.data.size = size; o.data.align_x = 'CENTER'; o.data.align_y = 'CENTER'; o.data.extrude = extrude; o.data.bevel_depth = 0.004
        o.data.materials.append(gold); return o
    text('KTH', 0.46, 0.06)
    text('ROYAL INSTITUTE', 0.075, -0.30); text('OF TECHNOLOGY', 0.075, -0.40)
    # five-point star where a crown might sit (original motif)
    star = bpy.data.meshes.new('star'); so = bpy.data.objects.new('star', star); bpy.context.collection.objects.link(so)
    bm = bmesh.new(); pts = []
    for k in range(10):
        r = 0.16 if k % 2 == 0 else 0.07; a = math.pi / 2 + k * math.pi / 5; pts.append(bm.verts.new((math.cos(a) * r, 0.082, 0.52 + math.sin(a) * r)))
    bm.faces.new(pts); bmesh.ops.solidify(bm, geom=bm.faces[:] + bm.edges[:] + bm.verts[:], thickness=0.03) if False else None
    bm.to_mesh(star); bm.free(); so.data.materials.append(gold)
    md = so.modifiers.new('solid', 'SOLIDIFY'); md.thickness = 0.03
    export(os.path.join(OUT, 'crest.glb'))

# ====================================================== LAMP ======================================================
def build_lamp():
    reset()
    metal = mat('PoleMetal', (0.17, 0.18, 0.2), metal=0.8, rough=0.38)
    glow = mat('LampGlow', (1, 0.95, 0.85), emit=(1, 0.85, 0.6), emit_strength=0.0, rough=0.2)
    pole = cyl('pole', 0.055, 6.4, (0, 0, 3.2), verts=24); finish(pole, metal, bevel=(0.01, 2))
    base = cyl('base', 0.11, 0.5, (0, 0, 0.25), verts=24); finish(base, metal, bevel=(0.02, 3))
    # curved arm: quarter-circle of cylinders
    pts = []
    R = 0.9
    for k in range(9):
        a = k / 8 * (math.pi / 2); pts.append((R - R * math.cos(a), 0, 6.3 + R * math.sin(a) * 0.55))
    for i in range(len(pts) - 1):
        a, b = Vector(pts[i]), Vector(pts[i + 1]); d = b - a
        c = cyl('arm', 0.04, d.length, tuple((a + b) / 2), verts=12)
        c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized()); finish(c, metal)
    head = box('head', (0.9, 0.26, 0.09), (1.2, 0, 6.65)); finish(head, metal, bevel=(0.04, 3))
    lens = box('lens', (0.78, 0.2, 0.02), (1.2, 0, 6.6)); finish(lens, glow, bevel=(0.01, 2))
    export(os.path.join(OUT, 'lamp.glb'))

# ====================================================== TREES ======================================================
import random
from mathutils import noise

def vcol(obj, fn):
    me = obj.data
    if 'Col' in me.color_attributes: me.color_attributes.remove(me.color_attributes['Col'])
    ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER')
    for loop in me.loops:
        v = me.vertices[loop.vertex_index].co
        ca.data[loop.index].color = (*fn(v), 1.0)
    me.color_attributes.active_color = ca

def blob(name, center, r, squash, seed, amp, freq, detail=2):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=r, location=(0, 0, 0))
    o = bpy.context.active_object; o.name = name
    for v in o.data.vertices:
        p = v.co.copy(); n = p.normalized()
        d = 1 + amp * noise.noise(p * freq + Vector((seed, seed * 0.7, seed * 1.3))) + amp * 0.45 * noise.noise(p * freq * 2.7 + Vector((seed * 2, 1, 3)))
        v.co = Vector((n.x * r * d, n.y * r * d, n.z * r * d * squash))
    o.location = center
    for p in o.data.polygons: p.use_smooth = True
    return o

def tube(name, a, b, r0, r1, verts=10):
    d = b - a; bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r0, radius2=r1, depth=d.length, location=tuple((a + b) / 2))
    o = bpy.context.active_object; o.name = name; o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    for p in o.data.polygons: p.use_smooth = True
    return o

def join(objs, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    for o in objs:
        bpy.context.view_layer.objects.active = o; bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]; bpy.ops.object.join(); j = bpy.context.active_object; j.name = name; return j

def build_broadleaf(fname, seed, base, tall=1.0, spread=1.0, blobs=58):
    reset(); random.seed(seed)
    bark = mat('Bark', (0.17, 0.12, 0.085), rough=0.95)
    leaf = mat('Foliage', (1, 1, 1), rough=0.8)
    H = 3.6 * tall; parts = []
    trunk = tube('trunk', Vector((0, 0, 0)), Vector((0.0, 0, H)), 0.34, 0.17, 12); parts.append(trunk)
    flare = tube('flare', Vector((0, 0, 0)), Vector((0, 0, 0.7)), 0.5, 0.3, 12); parts.append(flare)
    tops = []
    for k in range(5):
        a = k * 2 * math.pi / 5 + random.random() * 0.8; L = (1.6 + random.random() * 1.2) * tall * spread
        top = Vector((math.cos(a) * L * 0.8, math.sin(a) * L * 0.8, H + (0.4 + random.random() * 1.6) * tall)); tops.append(top)
        parts.append(tube('br%d' % k, Vector((0, 0, H * 0.72)), top, 0.12, 0.05, 7))
    foliage = []
    R = 2.6 * tall * spread; cz = H + 0.9 * tall
    for i in range(blobs):
        u = random.uniform(-0.55, 1); a = random.random() * 6.283; rr = math.sqrt(max(0, 1 - u * u)) * (0.45 + 0.55 * random.random())
        c = Vector((math.cos(a) * rr * R, math.sin(a) * rr * R, cz + u * R * 0.62))
        foliage.append(blob('b%d' % i, c, (0.55 + random.random() * 0.55) * tall * spread, 0.8, random.random() * 50, 0.34, 2.4))
    for t in tops: foliage.append(blob('bt', t + Vector((0, 0, 0.5)), (1.1 + random.random() * 0.4) * tall, 0.8, random.random() * 50, 0.2, 1.5))
    for o in parts: finish(o, bark)
    fj = join(foliage, 'leaves'); fj.data.materials.clear(); fj.data.materials.append(leaf)
    cen = Vector((0, 0, cz)); top = cz + R * 0.7
    def fc(v):
        h = max(0.0, min(1.0, (v.z - (cz - R * 0.6)) / (R * 1.3))); dist = min(1.0, (Vector((v.x, v.y, v.z * 0.6)) - Vector((0, 0, cz * 0.6))).length / (R * 1.1))
        k = 0.30 + 0.55 * h + 0.2 * dist * h; j = 0.85 + 0.3 * noise.noise(v * 3.1)
        return (min(1, base[0] * k * j), min(1, base[1] * k * j), min(1, base[2] * k * j))
    vcol(fj, fc)
    tj = join(parts, 'wood'); vcol(tj, lambda v: (0.17, 0.12, 0.085))
    export(os.path.join(OUT, fname))

def build_spruce(fname, seed):
    reset(); random.seed(seed)
    bark = mat('Bark', (0.17, 0.12, 0.085), rough=0.95); leaf = mat('Foliage', (1, 1, 1), rough=0.85)
    trunk = tube('trunk', Vector((0, 0, 0)), Vector((0, 0, 9.2)), 0.3, 0.05, 10); finish(trunk, bark)
    cones = []
    for i in range(9):
        z = 1.6 + i * 0.85; r = 2.3 - i * 0.24
        for s in range(2):
            bpy.ops.mesh.primitive_cone_add(vertices=18, radius1=max(0.2, r * (1 - 0.18 * s)), radius2=0.0, depth=1.5 + 0.2 * (1 - i / 9), location=(0, 0, z + 0.7 - s * 0.25))
            c = bpy.context.active_object
            for v in c.data.vertices:
                if v.co.z < 0: v.co.x *= 1 + 0.12 * noise.noise(v.co * 3 + Vector((i, s, 1))); v.co.y *= 1 + 0.12 * noise.noise(v.co * 3 + Vector((3, i, s)))
            c.rotation_euler = (0, 0, random.random() * 6.28)
            for p in c.data.polygons: p.use_smooth = True
            cones.append(c)
    fj = join(cones, 'needles'); fj.data.materials.clear(); fj.data.materials.append(leaf)
    vcol(fj, lambda v: tuple(c * (0.55 + 0.1 * (v.z - 1.6)) for c in (0.10, 0.27, 0.15)))
    vcol(trunk, lambda v: (0.17, 0.12, 0.085))
    export(os.path.join(OUT, fname))

def build_trees():
    build_broadleaf('tree0.glb', 11, (0.28, 0.52, 0.2), 1.0, 1.0)
    build_broadleaf('tree1.glb', 23, (0.42, 0.6, 0.2), 1.2, 0.9)
    build_broadleaf('tree2.glb', 37, (0.22, 0.45, 0.24), 0.9, 1.15)
    build_broadleaf('tree3.glb', 51, (0.55, 0.6, 0.18), 1.05, 1.0)
    build_spruce('spruce.glb', 7)

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    import sys
    if 'trees' in sys.argv: build_trees()
    else: build_car(); build_crest(); build_lamp(); build_trees()
    print('assets built to', os.path.abspath(OUT))
