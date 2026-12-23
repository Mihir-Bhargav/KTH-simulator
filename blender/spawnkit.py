# Spawn-area quality kit for KTH Walk (original designs, 2026-12-23).
#   modern cars:  car_ev_hatch, car_ev_cross, car_ev_estate, car_ev_fastback   (smooth lofted shell + subsurf, boolean
#                 wheel wells, surface-projected LED light bars / shut lines / flush handles, aero wheels, real tyres)
#   furniture:    bench_mod, bin_sort, lamp_led, bollard_led, planter_mod, grate_mod, bikeshare, ev_charger, shelter
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/spawnkit.py -- cars furniture   (or only:NAME)
# Conventions as props.py: Blender Z-up, front -Y (= three.js +Z). Named materials are contracts with the JS:
#   Paint (per-instance tint), Glass, HeadLight / TailLight (night emission), LampGlow (lamp emission), Wood, etc.
import bpy, bmesh, math, os, sys
from mathutils import Vector
from mathutils.bvhtree import BVHTree
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from assets import mat, finish, cyl, box, reset

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'models')

def export(name):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, name), export_format='GLB', use_selection=True, export_apply=True, export_yup=True,
                              export_materials='EXPORT', export_cameras=False, export_lights=False)
    dg = bpy.context.evaluated_depsgraph_get(); tris = 0
    for o in bpy.context.scene.objects:
        if o.type == 'MESH':
            me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles); o.evaluated_get(dg).to_mesh_clear()
    print('wrote', name, 'tris', tris)

def apply_mods(o):
    bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o
    for m in list(o.modifiers): bpy.ops.object.modifier_apply(modifier=m.name)

def lathe(name, prof, m, segs=16, axis='Z', loc=(0, 0, 0), smooth=True):
    """Revolve (r, h) around Z (axis 'X' turns it to lie along X)."""
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    bm = bmesh.new(); rings = []
    for r, h in prof:
        rings.append([bm.verts.new((math.cos(k / segs * 6.2832) * r, math.sin(k / segs * 6.2832) * r, h)) for k in range(segs)])
    for i in range(len(rings) - 1):
        for k in range(segs):
            bm.faces.new([rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]])
    if prof[0][0] > 0: bm.faces.new(rings[0][::-1])
    if prof[-1][0] > 0: bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if axis == 'X': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__('mathutils').Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bm.to_mesh(me); bm.free(); ob.location = loc
    return finish(ob, m, smooth=smooth)

def rod(name, a, b, r, m, verts=8):
    a, b = Vector(a), Vector(b); d = b - a
    c = cyl(name, r, d.length, tuple((a + b) / 2), verts=verts)
    c.rotation_mode = 'QUATERNION'; c.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return finish(c, m)

def ribbon(name, pts, m, offset=0.004):
    """pts: list of (loc, normal, side_vector*halfwidth) -> a thin quad strip floating over a surface."""
    me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
    vs, fs = [], []
    for i, (p, n, s) in enumerate(pts):
        q = p + n * offset; vs += [q - s, q + s]
        if i: fs.append((2 * i - 2, 2 * i, 2 * i + 1, 2 * i - 1))
    me.from_pydata([tuple(v) for v in vs], [], fs); me.update()
    for p in me.polygons: p.use_smooth = True
    ob.data.materials.append(m); return ob

class Surf:
    """Ray-cast helper over the finished car shell to place lights, shut lines, handles, plates exactly on the surface."""
    def __init__(self, obj):
        dg = bpy.context.evaluated_depsgraph_get(); self.bvh = BVHTree.FromObject(obj, dg); self.mw = obj.matrix_world
    def hit(self, origin, d):
        loc, nor, _, _ = self.bvh.ray_cast(Vector(origin), Vector(d).normalized(), 20)
        return (loc, nor.normalized()) if loc is not None else (None, None)
    def strip(self, name, targets, d, half, m, tang=None, offset=0.004):
        """targets: points off the surface; each is projected along direction d. half: ribbon half width."""
        hits = [self.hit(Vector(t) - Vector(d).normalized() * 3, d) for t in targets]
        hits = [(p, n) for p, n in hits if p is not None]
        if len(hits) < 2: return None
        pts = []
        for i, (p, n) in enumerate(hits):
            a = hits[max(0, i - 1)][0]; b = hits[min(len(hits) - 1, i + 1)][0]; t = (b - a).normalized()
            s = n.cross(t).normalized() * half; pts.append((p, n, s))
        return ribbon(name, pts, m, offset)

# ================================================================ modern cars
CARS = {
    # stations: (y, bottom, belt, top, half-width at shoulder, half-width of top)       front = -Y
    'hatch': dict(L=2.13, W=0.9, wr=0.36, wb=(-1.42, 1.32), roof=(-0.5, 1.72), ws=(-1.12, -0.5), rw=(1.72, 2.1), B=0.15, cross=False,
                  st=[(-2.13, 0.40, 0.66, 0.70, 0.76, 0.66), (-2.04, 0.30, 0.76, 0.82, 0.86, 0.78), (-1.70, 0.28, 0.86, 0.91, 0.9, 0.82),
                      (-1.20, 0.28, 0.93, 1.00, 0.9, 0.80), (-0.85, 0.28, 0.97, 1.22, 0.9, 0.72), (-0.45, 0.28, 0.99, 1.47, 0.9, 0.68),
                      (0.20, 0.28, 1.0, 1.52, 0.9, 0.67), (1.20, 0.28, 1.02, 1.49, 0.9, 0.67), (1.72, 0.30, 1.02, 1.45, 0.89, 0.66),
                      (2.00, 0.34, 0.98, 1.28, 0.86, 0.65), (2.13, 0.44, 0.90, 1.06, 0.79, 0.62)]),
    'cross': dict(L=2.2, W=0.93, wr=0.38, wb=(-1.38, 1.36), roof=(-0.42, 1.80), ws=(-1.10, -0.42), rw=(1.80, 2.16), B=0.2, cross=True,
                  st=[(-2.2, 0.46, 0.74, 0.78, 0.78, 0.68), (-2.1, 0.34, 0.84, 0.90, 0.89, 0.80), (-1.70, 0.32, 0.95, 1.00, 0.93, 0.85),
                      (-1.15, 0.32, 1.01, 1.08, 0.93, 0.82), (-0.80, 0.32, 1.03, 1.34, 0.93, 0.74), (-0.38, 0.32, 1.04, 1.60, 0.93, 0.71),
                      (0.30, 0.32, 1.05, 1.66, 0.93, 0.70), (1.30, 0.32, 1.06, 1.64, 0.93, 0.70), (1.80, 0.34, 1.06, 1.60, 0.92, 0.69),
                      (2.07, 0.38, 1.03, 1.42, 0.89, 0.68), (2.2, 0.48, 0.98, 1.16, 0.82, 0.64)]),
    'estate': dict(L=2.38, W=0.92, wr=0.36, wb=(-1.52, 1.40), roof=(-0.45, 2.02), ws=(-1.15, -0.45), rw=(2.02, 2.34), B=0.25, cross=False,
                   st=[(-2.38, 0.40, 0.64, 0.68, 0.78, 0.68), (-2.28, 0.30, 0.74, 0.80, 0.88, 0.80), (-1.85, 0.28, 0.84, 0.89, 0.92, 0.84),
                       (-1.25, 0.28, 0.90, 0.97, 0.92, 0.82), (-0.88, 0.28, 0.92, 1.18, 0.92, 0.74), (-0.42, 0.28, 0.93, 1.42, 0.92, 0.70),
                       (0.40, 0.28, 0.94, 1.46, 0.92, 0.69), (1.60, 0.28, 0.95, 1.45, 0.92, 0.69), (2.02, 0.30, 0.95, 1.42, 0.91, 0.68),
                       (2.26, 0.34, 0.93, 1.30, 0.88, 0.67), (2.38, 0.44, 0.88, 1.06, 0.80, 0.64)]),
    'fastback': dict(L=2.3, W=0.93, wr=0.37, wb=(-1.45, 1.42), roof=(-0.38, 0.85), ws=(-1.10, -0.38), rw=(0.85, 1.95), sw1=1.55, B=0.22, cross=False,
                     st=[(-2.3, 0.38, 0.62, 0.66, 0.78, 0.68), (-2.2, 0.28, 0.72, 0.78, 0.88, 0.80), (-1.75, 0.26, 0.83, 0.88, 0.93, 0.84),
                         (-1.18, 0.26, 0.90, 0.97, 0.93, 0.82), (-0.80, 0.26, 0.92, 1.20, 0.93, 0.74), (-0.36, 0.26, 0.93, 1.42, 0.93, 0.70),
                         (0.30, 0.26, 0.94, 1.46, 0.93, 0.69), (0.85, 0.26, 0.95, 1.42, 0.93, 0.68), (1.45, 0.27, 0.96, 1.26, 0.93, 0.70),
                         (1.95, 0.30, 0.97, 1.08, 0.91, 0.76), (2.18, 0.34, 0.96, 1.02, 0.87, 0.76), (2.3, 0.44, 0.90, 0.95, 0.80, 0.70)]),
}

def ring(y, bot, belt, top, w, wt):
    hw = []
    side = [(w * 0.80, bot), (w * 0.97, bot + 0.07), (w, bot + 0.24), (w * 1.0, belt - 0.14), (w * 0.985, belt - 0.02),
            (w * 0.94, belt + 0.03), (wt + (w * 0.94 - wt) * 0.45, belt + (top - belt) * 0.45), (wt, top - 0.08), (wt * 0.86, top - 0.015)]
    pts = [(0.0, bot)] + side + [(0.0, top)] + [(-x, z) for x, z in reversed(side)]
    return [(x, y, z) for x, z in pts]

def dense(st, step=0.34, extra=()):
    out = [st[0]]
    for a, b in zip(st, st[1:]):
        n = max(1, int(math.ceil((b[0] - a[0]) / step)))
        ys = sorted(set([a[0] + (b[0] - a[0]) * k / n for k in range(1, n + 1)] + [y for y in extra if a[0] < y < b[0]]))
        for y in ys: t = (y - a[0]) / (b[0] - a[0]); out.append(tuple(a[i] + (b[i] - a[i]) * t for i in range(6)))
    # drop stations closer than 4 cm to the previous one (keeps the cage clean)
    res = [out[0]]
    for q in out[1:]:
        if q[0] - res[-1][0] > 0.04: res.append(q)
    return res

def car_shell(P, mats, kind):
    """Lofted cage (materials assigned per cage face so window edges follow cage edges), subsurf 1, boolean wheel wells."""
    PA, GL, TR, CL, LI = 0, 1, 2, 3, 4
    me = bpy.data.meshes.new('body'); ob = bpy.data.objects.new('body', me); bpy.context.collection.objects.link(ob)
    for m in mats: ob.data.materials.append(m)
    st = dense(P['st'], 0.34 if not P.get('lod') else 0.6, () if P.get('lod') else (P['B'] - 0.05, P['B'] + 0.05)); bm = bmesh.new(); rings = [[bm.verts.new(p) for p in ring(*s)] for s in st]
    n = len(rings[0]); r0, r1 = P['roof']; ws0, ws1 = P['ws']; rw0, rw1 = P['rw']; B = P['B']
    def side_j(j): return j if j <= 10 else 20 - j     # ring index -> profile index (0 bottom ... 10 top centre)
    for i in range(len(rings) - 1):
        ym = (st[i][0] + st[i + 1][0]) / 2
        for j in range(n):
            f = bm.faces.new([rings[i][j], rings[i][(j + 1) % n], rings[i + 1][(j + 1) % n], rings[i + 1][j]])
            k = min(side_j(j), side_j((j + 1) % n))          # lower profile index of this face band
            mi = PA
            if k <= 0: mi = TR
            elif P['cross'] and k <= 2: mi = CL
            elif k >= 5:
                if ws0 <= ym <= r0: mi = GL                                  # windscreen + A-pillar area
                elif rw0 <= ym <= rw1 - 0.07 and k >= 6: mi = GL if k <= 9 else (GL if kind != 'fastback' or ym > rw0 + 0.15 else PA)   # rear glass
                elif r0 < ym < rw0 or (r0 < ym < P.get('sw1', rw0) and k <= 7):
                    if k <= 7: mi = TR if abs(ym - B) < 0.06 else GL     # side windows with a black B pillar
                    elif k == 8: mi = TR if P['cross'] else PA          # cant rail
                    else: mi = TR if P['cross'] else PA                 # roof (black on the crossover)
                if kind == 'fastback' and r1 < ym < rw0 and k >= 9: mi = GL
            f.material_index = mi
    for cap in (bm.faces.new(rings[0][::-1]), bm.faces.new(rings[-1])): cap.material_index = PA
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
    if not P.get('lod'):
        md = ob.modifiers.new('sub', 'SUBSURF'); md.levels = 1; md.render_levels = 1
        apply_mods(ob)
    for y in P['wb']:
        c = cyl('cut', P['wr'] + 0.075, 3.0, (0, y, P['wr'] + 0.02), rot=(0, math.radians(90), 0), verts=22 if not P.get('lod') else 12)
        c.data.materials.append(mats[LI])
        b = ob.modifiers.new('bool', 'BOOLEAN'); b.operation = 'DIFFERENCE'; b.object = c; b.solver = 'EXACT'
        try: b.material_mode = 'TRANSFER'
        except Exception: pass
        apply_mods(ob); bpy.data.objects.remove(c)
    for p in me.polygons: p.use_smooth = True
    return ob

def build_ev(kind):
    reset(); P = CARS[kind]; L, W, wr = P['L'], P['W'], P['wr']
    paint = mat('Paint', (0.75, 0.05, 0.05), metal=0.35, rough=0.28, clearcoat=1.0)
    glass = mat('Glass', (0.02, 0.03, 0.04), metal=0.7, rough=0.05)
    trim = mat('Trim', (0.018, 0.019, 0.021), rough=0.45)               # gloss black pillars / roof
    clad = mat('Cladding', (0.035, 0.036, 0.038), rough=0.8)             # matte textured plastic
    liner = mat('Liner', (0.012, 0.012, 0.013), rough=0.95)
    tire = mat('Tire', (0.022, 0.022, 0.024), rough=0.88)
    rimm = mat('Rim', (0.55, 0.57, 0.6), metal=0.9, rough=0.3)
    rimd = mat('RimDark', (0.06, 0.065, 0.07), metal=0.6, rough=0.4)
    head = mat('HeadLight', (0.85, 0.88, 0.92), emit=(1, 0.97, 0.9), emit_strength=0.0, rough=0.08)
    tail = mat('TailLight', (0.45, 0.02, 0.025), emit=(1, 0.05, 0.03), emit_strength=0.0, rough=0.15)
    plate = mat('Plate', (0.9, 0.9, 0.88), rough=0.45); chrome = mat('Chrome', (0.7, 0.72, 0.75), metal=1.0, rough=0.18)
    body = car_shell(P, [paint, glass, trim, clad, liner], kind)
    st = P['st']
    def lerp_st(y, k):
        for a, b in zip(st, st[1:]):
            if a[0] <= y <= b[0]: t = (y - a[0]) / (b[0] - a[0]); return a[k] + (b[k] - a[k]) * t
        return st[0][k] if y < st[0][0] else st[-1][k]
    r0, r1 = P['roof']
    S = Surf(body)
    if P.get('lod'): return lod_rest(P, S, lerp_st, kind, dict(head=head, tail=tail, plate=plate, trim=trim, tire=tire, rimd=rimd))
    # lights: full-width LED bars + headlight pods, tail bar
    zf = lerp_st(-L + 0.1, 2) - 0.07
    S.strip('drl', [(x * 0.01, -5, zf) for x in range(-72, 73, 8)], (0, 1, 0), 0.014, head)
    for sx in (-1, 1):
        S.strip('pod', [(sx * x * 0.01, -5, zf - 0.045) for x in range(50, 76, 5)], (0, 1, 0), 0.026, head)
        S.strip('podb', [(sx * x * 0.01, -5, zf - 0.045) for x in range(46, 80, 6)], (0, 1, 0), 0.045, trim, offset=0.002)
    zr = lerp_st(L - 0.08, 2) - 0.08
    S.strip('tailbar', [(x * 0.01, 5, zr) for x in range(-78, 79, 6)], (0, -1, 0), 0.03, tail)
    for sx in (-1, 1): S.strip('tailpod', [(sx * x * 0.01, 5, zr - 0.07) for x in range(52, 80, 4)], (0, -1, 0), 0.04, tail)
    # plates, lower grille / diffuser
    S.strip('plate_f', [(x * 0.01, -5, 0.46) for x in range(-26, 27, 4)], (0, 1, 0), 0.056, plate)
    S.strip('plate_r', [(x * 0.01, 5, zr - 0.3) for x in range(-26, 27, 4)], (0, -1, 0), 0.056, plate)
    S.strip('intake', [(x * 0.01, -5, 0.37) for x in range(-66, 67, 6)], (0, 1, 0), 0.07, trim)
    S.strip('diffuser', [(x * 0.01, 5, 0.38) for x in range(-66, 67, 6)], (0, -1, 0), 0.05, trim)
    # door shut lines, flush handles, mirrors, charge flap
    for sx in (-1, 1):
        d = (-sx, 0, 0)
        for y in (P['ws'][0] + 0.22, P['B'], P['B'] + 1.02 if kind != 'hatch' else P['B'] + 0.95):
            S.strip('shut', [(sx * 3, y + (z - 0.6) * 0.04, z) for z in [0.38 + i * 0.06 for i in range(int((lerp_st(y, 2) - 0.38) / 0.06) + 1)]], d, 0.004, liner, offset=0.002)
        for y in (P['B'] - 0.3, P['B'] + 0.72):
            S.strip('handle', [(sx * 3, y + k * 0.03, lerp_st(y, 2) - 0.1) for k in range(7)], d, 0.014, chrome)
        lo, ln = S.hit((sx * 3, P['ws'][0] + 0.3, lerp_st(P['ws'][0] + 0.3, 2) + 0.06), d)
        if lo is not None:
            mr = box('mirror', (0.2, 0.1, 0.11), tuple(lo + Vector((sx * 0.1, 0.02, 0.0)))); finish(mr, trim, bevel=(0.035, 2))
            ms = box('mstalk', (0.08, 0.05, 0.03), tuple(lo + Vector((sx * 0.02, 0.03, -0.03)))); finish(ms, trim)
    # rails / fin
    if kind in ('estate', 'cross'):
        for sx in (-1, 1):
            pts = [(sx * (lerp_st(y, 5) * 0.86), y, 4) for y in [r0 + 0.25 + i * 0.12 for i in range(int((r1 - r0 - 0.5) / 0.12) + 1)]]
            hs = [S.hit(p, (0, 0, -1)) for p in pts]; hs = [h for h in hs if h[0] is not None]
            if len(hs) > 1:
                ribbon('rail', [(p + Vector((0, 0, 0.035)), n, Vector((0.02, 0, 0))) for p, n in hs], chrome if kind == 'estate' else trim)
                ribbon('railv', [(p + Vector((0, 0, 0.0)), Vector((0, 0, 1)), Vector((0, 0, 0.035))) for p, n in hs], chrome if kind == 'estate' else trim, offset=0)
    lo, _ = S.hit((0, r1 - 0.25, 4), (0, 0, -1))
    if lo is not None:
        f = box('fin', (0.05, 0.16, 0.06), tuple(lo + Vector((0, 0, 0.03)))); finish(f, trim, bevel=(0.025, 2))
    # wheels: tyre with a rounded sidewall, recessed aero rim with 5 twin spokes
    tw = 0.12
    for y in P['wb']:
        for sx in (-1, 1):
            x = sx * (W - 0.13); cx = Vector((x, y, wr))
            t = lathe('tyre', [(wr * 0.66, -tw), (wr * 0.92, -tw - 0.01), (wr - 0.015, -tw + 0.02), (wr, -tw + 0.06), (wr, tw - 0.06), (wr - 0.015, tw - 0.02), (wr * 0.92, tw + 0.01), (wr * 0.66, tw)], tire, 18, 'X', tuple(cx))
            rim_r = wr * 0.7
            rm = lathe('rim', [(0.0, sx * (tw - 0.02)), (rim_r * 0.25, sx * (tw - 0.005)), (rim_r * 0.9, sx * (tw - 0.03)), (rim_r, sx * (tw - 0.01)), (rim_r, -sx * 0.02)], rimd, 18, 'X', tuple(cx))
            for k in range(5):
                a = k / 5 * 6.2832
                for da in (-0.13, 0.13):
                    p0 = cx + Vector((sx * (tw + 0.0), math.cos(a + da * 0.6) * rim_r * 0.2, math.sin(a + da * 0.6) * rim_r * 0.2))
                    p1 = cx + Vector((sx * (tw - 0.02), math.cos(a + da) * rim_r * 0.93, math.sin(a + da) * rim_r * 0.93))
                    rod('spoke', p0, p1, 0.024, rimm, 4)
            lathe('cap', [(0.0, sx * (tw + 0.012)), (rim_r * 0.2, sx * (tw + 0.008)), (rim_r * 0.2, sx * (tw - 0.01))], rimm, 14, 'X', tuple(cx))
            lathe('lip', [(rim_r * 0.95, sx * (tw - 0.004)), (rim_r * 1.0, sx * (tw - 0.004)), (rim_r * 1.0, sx * (tw - 0.03))], rimm, 18, 'X', tuple(cx))
    export('car_ev_%s.glb' % kind)

def lod_rest(P, S, lerp_st, kind, m):
    L, W, wr = P['L'], P['W'], P['wr']
    zf = lerp_st(-L + 0.1, 2) - 0.07; zr = lerp_st(L - 0.08, 2) - 0.08
    S.strip('drl', [(x * 0.01, -5, zf - 0.02) for x in range(-72, 73, 24)], (0, 1, 0), 0.035, m['head'])
    S.strip('tailbar', [(x * 0.01, 5, zr - 0.02) for x in range(-78, 79, 26)], (0, -1, 0), 0.05, m['tail'])
    S.strip('plate_r', [(x * 0.01, 5, zr - 0.3) for x in range(-26, 27, 26)], (0, -1, 0), 0.056, m['plate'])
    for y in P['wb']:
        for sx in (-1, 1):
            cx = Vector((sx * (W - 0.13), y, wr))
            lathe('tyre', [(wr * 0.7, -0.12), (wr, -0.1), (wr, 0.1), (wr * 0.7, 0.12)], m['tire'], 10, 'X', tuple(cx))
            lathe('rim', [(0.0, sx * 0.11), (wr * 0.7, sx * 0.11)], m['rimd'], 10, 'X', tuple(cx))
    export('car_ev_%s_lod.glb' % kind)

# ================================================================ furniture
def M():
    return dict(
        steel=mat('Steel', (0.5, 0.52, 0.54), metal=0.85, rough=0.32),
        dark=mat('DarkSteel', (0.05, 0.055, 0.06), metal=0.6, rough=0.45),
        anth=mat('Anthracite', (0.085, 0.09, 0.095), metal=0.4, rough=0.5),
        wood=mat('Wood', (0.46, 0.3, 0.17), rough=0.62),
        conc=mat('Concrete', (0.5, 0.49, 0.46), rough=0.85),
        corten=mat('Corten', (0.32, 0.13, 0.06), metal=0.3, rough=0.75),
        glow=mat('LampGlow', (1.0, 0.97, 0.9), emit=(1, 0.9, 0.75), emit_strength=0.0, rough=0.2),
        glass=mat('Glass', (0.55, 0.62, 0.66), metal=0.3, rough=0.05),
        soil=mat('Soil', (0.09, 0.07, 0.05), rough=1.0),
    )

def bench_mod():
    """2.2 m park bench: thick oiled-oak slats on two folded anthracite steel frames, half-length backrest. Front = -Y."""
    reset(); m = M(); L = 2.2
    for x in (-0.82, 0.82):
        for a, b in [((x, -0.24, 0.0), (x, -0.24, 0.42)), ((x, 0.2, 0.0), (x, 0.2, 0.42)), ((x, -0.27, 0.42), (x, 0.24, 0.42)), ((x, 0.2, 0.42), (x, 0.3, 0.86))]:
            rod('frame', a, b, 0.026, m['anth'], 6)
    for i in range(5):
        s = box('slat', (L, 0.085, 0.05), (0, -0.22 + i * 0.1, 0.465)); finish(s, m['wood'], bevel=(0.012, 2))
    for i in range(3):
        z = 0.56 + i * 0.1; y = 0.235 + (z - 0.5) * 0.2
        s = box('back', (L, 0.04, 0.08), (0, y, z)); s.rotation_euler.x = -0.2; finish(s, m['wood'], bevel=(0.01, 2))
    for x in (-0.82, 0.82):
        a = box('arm', (0.06, 0.42, 0.035), (x, -0.06, 0.66)); finish(a, m['anth'], bevel=(0.012, 2))
        rod('armpost', (x, -0.24, 0.42), (x, -0.24, 0.66), 0.018, m['anth'], 8)
    export('bench_mod.glb')

def bin_sort():
    """Stockholm-style sorting station: three slim anthracite bins (paper / plastic / rest) with colour-coded mouths. Front -Y."""
    reset(); m = M(); cols = [mat('BinBlue', (0.04, 0.2, 0.55), rough=0.4), mat('BinYellow', (0.85, 0.6, 0.04), rough=0.4), mat('BinGrey', (0.35, 0.36, 0.37), rough=0.4)]
    for i, cm in enumerate(cols):
        x = (i - 1) * 0.46
        b = box('bin', (0.42, 0.42, 1.0), (x, 0, 0.52)); finish(b, m['anth'], bevel=(0.05, 3))
        lid = box('lid', (0.44, 0.44, 0.05), (x, 0, 1.045)); finish(lid, m['steel'], bevel=(0.02, 2))
        mo = box('mouth', (0.3, 0.02, 0.14), (x, -0.215, 0.86)); finish(mo, m['dark'], bevel=(0.03, 2))
        band = box('band', (0.42, 0.012, 0.1), (x, -0.214, 0.64)); finish(band, cm, bevel=(0.004, 1))
        ft = box('foot', (0.36, 0.36, 0.04), (x, 0, 0.02)); finish(ft, m['dark'])
    export('bin_sort.glb')

def lamp_led():
    """5.5 m slim LED column with a thin disc head and a lit underside ring (modern campus lighting)."""
    reset(); m = M()
    lathe('pole', [(0.0, 0), (0.095, 0), (0.095, 0.05), (0.07, 0.1), (0.055, 5.3), (0.05, 5.36), (0.0, 5.37)], m['anth'], 16)
    lathe('head', [(0.0, 5.34), (0.36, 5.38), (0.42, 5.42), (0.4, 5.47), (0.0, 5.5)], m['anth'], 32)
    lathe('lens', [(0.07, 5.37), (0.38, 5.405), (0.0, 5.405)], m['glow'], 32)
    lathe('ring', [(0.058, 2.9), (0.058, 3.25)], m['glow'], 16)       # light slot halfway up (wayfinding glow)
    export('lamp_led.glb')

def bollard_led():
    """Stainless 0.9 m bollard with a lit band below the cap."""
    reset(); m = M()
    lathe('b', [(0.0, 0), (0.08, 0), (0.08, 0.76), (0.0, 0.76)], m['steel'], 18)
    lathe('band', [(0.081, 0.76), (0.081, 0.82)], m['glow'], 18)
    lathe('cap', [(0.0, 0.82), (0.082, 0.82), (0.082, 0.88), (0.06, 0.9), (0.0, 0.905)], m['anth'], 18)
    export('bollard_led.glb')

def planter_mod():
    """2.4 x 1.2 m corten planter with an oak bench top on one long side, soil + mulch inside (JS adds shrubs)."""
    reset(); m = M(); Lx, Ly, H, t = 2.4, 1.2, 0.5, 0.025
    for sx in (-1, 1):
        w = box('wall', (t, Ly, H), (sx * (Lx / 2 - t / 2), 0, H / 2)); finish(w, m['corten'])
    for sy in (-1, 1):
        w = box('wall', (Lx, t, H), (0, sy * (Ly / 2 - t / 2), H / 2)); finish(w, m['corten'])
    cap = box('rim', (Lx, Ly, 0.012), (0, 0, H)); bpy.data.objects.remove(cap)
    s = box('soil', (Lx - 2 * t, Ly - 2 * t, 0.02), (0, 0, H - 0.07)); finish(s, m['soil'])
    seat = box('seat', (Lx + 0.06, 0.46, 0.06), (0, -Ly / 2 - 0.12, 0.46)); finish(seat, m['wood'], bevel=(0.012, 2))
    for x in (-0.9, 0, 0.9):
        b = box('bracket', (0.05, 0.3, 0.04), (x, -Ly / 2 - 0.12, 0.41)); finish(b, m['anth'])
    export('planter_mod.glb')

def grate_mod():
    """1.6 m square cast-iron tree grate with concentric slots, a granite frame and two flush LED uplights."""
    reset(); m = M(); g = mat('Grate', (0.06, 0.062, 0.065), metal=0.7, rough=0.55)
    fr = box('frame', (2.0, 2.0, 0.04), (0, 0, 0.02)); finish(fr, m['conc'])
    me = bpy.data.meshes.new('slots'); ob = bpy.data.objects.new('slots', me); bpy.context.collection.objects.link(ob)
    vs, fs = [], []
    for k in range(7):                       # concentric square bars (the gaps between them read as slots)
        r0 = 0.22 + k * 0.105; r1 = r0 + 0.06
        for i in range(4):
            a, b = i * math.pi / 2, (i + 1) * math.pi / 2
            c = [(math.cos(a), math.sin(a)), (math.cos(b), math.sin(b))]
            def sq(r, ang): return (max(-r, min(r, r * 1.42 * math.cos(ang))), max(-r, min(r, r * 1.42 * math.sin(ang))))
            for j in range(4):
                a0 = a + j / 4 * (b - a); a1 = a + (j + 1) / 4 * (b - a)
                p = [sq(r0, a0), sq(r0, a1), sq(r1, a1), sq(r1, a0)]; n0 = len(vs)
                vs += [(x, y, 0.045) for x, y in p]; fs.append((n0, n0 + 1, n0 + 2, n0 + 3))
    me.from_pydata(vs, [], fs); me.update(); ob.data.materials.append(g)
    lathe('hole', [(0.0, 0.03), (0.22, 0.03)], m['soil'], 20)
    for x in (-0.8, 0.8):
        lathe('uplight', [(0.0, 0.041), (0.07, 0.041), (0.07, 0.047), (0.0, 0.047)], m['steel'], 16, loc=(x, -0.8 * (1 if x > 0 else -1) * 0, 0))
        lathe('uplens', [(0.0, 0.048), (0.05, 0.048)], m['glow'], 16, loc=(x, 0, 0))
    export('grate_mod.glb')

def bikeshare():
    """Bike-share dock: 6 docking posts on a low rail + a slim payment / map terminal at +X. Bikes are separate (JS)."""
    reset(); m = M(); acc = mat('Accent', (0.0, 0.42, 0.62), rough=0.4)
    rl = box('rail', (4.6, 0.22, 0.05), (0, 0, 0.025)); finish(rl, m['anth'], bevel=(0.015, 2))
    for i in range(6):
        x = -2.0 + i * 0.75
        p = box('post', (0.12, 0.16, 0.62), (x, 0, 0.36)); finish(p, m['anth'], bevel=(0.03, 2))
        h = box('head', (0.14, 0.24, 0.1), (x, -0.04, 0.68)); finish(h, acc, bevel=(0.03, 2))
        l = box('led', (0.06, 0.012, 0.03), (x, -0.165, 0.69)); finish(l, m['glow'])
    t = box('totem', (0.5, 0.2, 2.1), (2.65, 0, 1.05)); finish(t, m['anth'], bevel=(0.03, 2))
    s = box('screen', (0.36, 0.012, 0.5), (2.65, -0.106, 1.45)); finish(s, m['glow'])
    a = box('band', (0.5, 0.204, 0.18), (2.65, 0, 2.0)); finish(a, acc, bevel=(0.02, 1))
    export('bikeshare.glb')

def ev_charger():
    """Kerbside EV charging post: slim anthracite column with a lit status ring, two holstered cables."""
    reset(); m = M(); acc = mat('Accent', (0.0, 0.42, 0.62), rough=0.4)
    p = box('post', (0.3, 0.2, 1.45), (0, 0, 0.725)); finish(p, m['anth'], bevel=(0.06, 3))
    c = box('cap', (0.32, 0.22, 0.06), (0, 0, 1.46)); finish(c, acc, bevel=(0.03, 2))
    s = box('status', (0.2, 0.012, 0.03), (0, -0.105, 1.3)); finish(s, m['glow'])
    for sx in (-1, 1):
        h = box('holster', (0.06, 0.1, 0.14), (sx * 0.17, -0.02, 1.0)); finish(h, m['dark'], bevel=(0.02, 1))
        pts = [Vector((sx * 0.2, -0.02, 0.94)), Vector((sx * 0.26, -0.05, 0.6)), Vector((sx * 0.22, -0.06, 0.35)), Vector((sx * 0.14, -0.06, 0.55)), Vector((sx * 0.12, -0.03, 0.85))]
        for a, b in zip(pts, pts[1:]): rod('cable', a, b, 0.014, m['dark'], 6)
    f = box('foot', (0.42, 0.32, 0.05), (0, 0, 0.025)); finish(f, m['conc'], bevel=(0.01, 1))
    export('ev_charger.glb')

def shelter():
    """5 m glass bike / waiting shelter: thin steel frame, clear glass back and ends, green sedum roof with a steel fascia."""
    reset(); m = M(); sed = mat('Sedum', (0.22, 0.28, 0.12), rough=0.95)
    Lx, D, H = 5.0, 2.0, 2.45
    for x in (-Lx / 2, 0, Lx / 2):
        for y in (-D / 2 + 0.1, D / 2 - 0.05):
            p = box('col', (0.08, 0.08, H), (x, y, H / 2)); finish(p, m['anth'])
    r = box('roof', (Lx + 0.3, D + 0.3, 0.16), (0, 0, H + 0.08)); finish(r, m['anth'], bevel=(0.02, 1))
    g = box('sedum', (Lx + 0.1, D + 0.1, 0.05), (0, 0, H + 0.18)); finish(g, sed)
    gb = box('back', (Lx - 0.1, 0.02, H - 0.25), (0, D / 2 - 0.05, H / 2 + 0.05)); finish(gb, m['glass'])
    for x in (-Lx / 2, Lx / 2):
        ge = box('end', (0.02, D - 0.3, H - 0.25), (x, 0.05, H / 2 + 0.05)); finish(ge, m['glass'])
    b = box('rail', (Lx - 0.4, 0.06, 0.06), (0, D / 2 - 0.12, 0.85)); finish(b, m['steel'])
    l = box('light', (Lx - 0.6, 0.08, 0.02), (0, 0, H - 0.01)); finish(l, m['glow'])
    export('shelter.glb')

def build_cars():
    for k in CARS: build_ev(k)
    for k in list(CARS): CARS[k]['lod'] = True; build_ev(k); CARS[k]['lod'] = False

def build_furniture():
    bench_mod(); bin_sort(); lamp_led(); bollard_led(); planter_mod(); grate_mod(); bikeshare(); ev_charger(); shelter()

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['cars', 'furniture']
    os.makedirs(OUT, exist_ok=True)
    if 'cars' in args: build_cars()
    if 'furniture' in args: build_furniture()
    for fn in args:
        if fn.startswith('only:'): globals()[fn[5:]]()
        if fn.startswith('car:'): build_ev(fn[4:])
