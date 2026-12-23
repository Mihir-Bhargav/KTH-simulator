# Vegetation for KTH Walk: leaf atlas + card-canopy trees, conifers, shrubs, flower clumps.
# Run: /Applications/Blender.app/Contents/MacOS/Blender -b --python blender/veg.py [-- atlas trees shrubs]
# All art here is original and procedural.
import bpy, math, os, sys, random
import numpy as np
from mathutils import Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'models')
ATLAS = os.path.join(OUT, 'leaves.png')
S = 1024  # atlas size

# ------------------------------------------------------------------ atlas painting (numpy, row 0 = bottom = Blender UV v=0)
def blank(): return np.zeros((S, S, 4), np.float32)

def draw_leaf(img, cx, cy, ang, L, W, col, power=0.7, vein=True, outline=0.72):
    c, s = math.cos(ang), math.sin(ang); r = L + W
    x0, x1 = int(max(0, cx - r)), int(min(S, cx + r + 1)); y0, y1 = int(max(0, cy - r)), int(min(S, cy + r + 1))
    if x1 <= x0 or y1 <= y0: return
    ys, xs = np.mgrid[y0:y1, x0:x1].astype(np.float32) + 0.5
    dx, dy = xs - cx, ys - cy
    u = (dx * c + dy * s) / L; v = (-dx * s + dy * c) / W
    uc = np.clip(u, 0, 1)
    w = np.sin(np.pi * uc ** power) * 0.5
    inside = (u >= 0) & (u <= 1) & (np.abs(v) < w)
    if not inside.any(): return
    e = 1 - np.abs(v) / np.maximum(w, 1e-4)
    shade = outline + (1 - outline) * np.clip(e * 3.5, 0, 1)
    shade = shade * (0.9 + 0.16 * uc)
    if vein:
        shade = np.where(np.abs(v) < 0.045, shade * 1.07, shade)
        shade = np.where((np.abs(((u * 6 + np.abs(v) * 7) % 1) - 0.5) < 0.06) & (e > 0.2), shade * 1.04, shade)
    sub = img[y0:y1, x0:x1]
    for k in range(3): sub[..., k] = np.where(inside, np.clip(col[k] * shade, 0, 1), sub[..., k])
    sub[..., 3] = np.where(inside, 1.0, sub[..., 3])

def draw_line(img, ax, ay, bx, by, wid, col):
    x0, x1 = int(max(0, min(ax, bx) - wid - 1)), int(min(S, max(ax, bx) + wid + 2)); y0, y1 = int(max(0, min(ay, by) - wid - 1)), int(min(S, max(ay, by) + wid + 2))
    if x1 <= x0 or y1 <= y0: return
    ys, xs = np.mgrid[y0:y1, x0:x1].astype(np.float32) + 0.5
    dx, dy = bx - ax, by - ay; l2 = dx * dx + dy * dy or 1
    t = np.clip(((xs - ax) * dx + (ys - ay) * dy) / l2, 0, 1)
    d = np.hypot(xs - (ax + dx * t), ys - (ay + dy * t))
    m = d < wid * (1 - 0.5 * t)
    sub = img[y0:y1, x0:x1]
    for k in range(3): sub[..., k] = np.where(m, col[k], sub[..., k])
    sub[..., 3] = np.where(m, 1.0, sub[..., 3])

def broad_clump(img, ox, oy, size, R, n=150, L=(46, 72), W=(30, 42), shape_pow=0.7, light=(0.92, 0.98, 0.86)):
    cx, cy = ox + size / 2, oy + size / 2; rad = size * 0.46
    for k in range(6):
        a = k / 6 * 6.283 + R.random() * 0.6; l = rad * (0.55 + R.random() * 0.3)
        draw_line(img, cx, cy, cx + math.cos(a) * l, cy + math.sin(a) * l, 4.5, (0.32, 0.25, 0.2))
    leaves = []
    for i in range(n):
        a = R.random() * 6.283; d = rad * math.sqrt(R.random()) * 0.92
        lx, ly = cx + math.cos(a) * d, cy + math.sin(a) * d
        Lr = R.uniform(*L) * (0.8 + 0.3 * d / rad); ang = a + R.uniform(-0.9, 0.9)
        tipx, tipy = lx + math.cos(ang) * Lr, ly + math.sin(ang) * Lr
        if math.hypot(tipx - cx, tipy - cy) > size * 0.49: Lr *= 0.6; ang = a
        leaves.append((R.random(), lx, ly, ang, Lr, R.uniform(*W)))
    leaves.sort()
    for depth, lx, ly, ang, Lr, Wr in leaves:
        k = 0.62 + 0.38 * depth + 0.08 * ((ly - cy) / rad); hue = R.uniform(-0.04, 0.04)
        draw_leaf(img, lx, ly, ang, Lr, Wr, (light[0] * k * (1 + hue), light[1] * k, light[2] * k * (1 - hue)), power=shape_pow)

def birch_clump(img, ox, oy, size, R):
    cx, cy = ox + size / 2, oy + size * 0.62
    for k in range(7):
        a = -math.pi / 2 + (k - 3) * 0.38 + R.uniform(-0.1, 0.1)
        px, py = cx + R.uniform(-30, 30), oy + size * 0.95
        pts = [(px, py)]; dirx, diry = math.cos(a) * 0.5, -1
        for j in range(12):
            nx, ny = pts[-1][0] + dirx * 36 + math.sin(j * 0.7 + k) * 6, pts[-1][1] + diry * 36
            if not (ox + 20 < nx < ox + size - 20 and oy + 18 < ny < oy + size - 10): break
            pts.append((nx, ny)); dirx += math.cos(a) * 0.05
        for (ax, ay), (bx, by) in zip(pts, pts[1:]): draw_line(img, ax, ay, bx, by, 2.2, (0.3, 0.22, 0.18))
        for j, (ax, ay) in enumerate(pts[1:]):
            for side in (-1, 1):
                if R.random() < 0.15: continue
                ang = -math.pi / 2 + side * R.uniform(0.4, 1.1); k2 = 0.66 + 0.34 * R.random()
                draw_leaf(img, ax + side * 4, ay, ang, R.uniform(30, 42), R.uniform(24, 30), (0.98 * k2, 1.0 * k2, 0.8 * k2), power=0.55)
    for i in range(60):
        a = R.random() * 6.283; d = size * 0.4 * math.sqrt(R.random())
        lx, ly = cx + math.cos(a) * d, cy - size * 0.1 + math.sin(a) * d * 0.9
        if not (ox + 30 < lx < ox + size - 30 and oy + 30 < ly < oy + size - 30): continue
        k2 = 0.6 + 0.4 * R.random(); draw_leaf(img, lx, ly, -math.pi / 2 + R.uniform(-1.2, 1.2), R.uniform(28, 40), R.uniform(22, 28), (0.98 * k2, 1.0 * k2, 0.8 * k2), power=0.55)

def needle_spray(img, ox, oy, size, R):
    y = oy + size / 2; x0, x1 = ox + 14, ox + size - 10
    def needles_along(ax, ay, bx, by, nl, dens, kbase):
        L = math.hypot(bx - ax, by - ay); n = int(L / dens); ang = math.atan2(by - ay, bx - ax)
        for i in range(n):
            t = i / max(1, n); px, py = ax + (bx - ax) * t, ay + (by - ay) * t
            for side in (-1, 1):
                a = ang + side * R.uniform(0.7, 1.15); l = nl * (1 - 0.45 * t) * R.uniform(0.8, 1.1); k = kbase * R.uniform(0.75, 1.05)
                draw_line(img, px, py, px + math.cos(a) * l, py + math.sin(a) * l, 2.6, (0.86 * k, 0.98 * k, 0.9 * k))
    side = []
    for i in range(9):
        t = (i + 0.5) / 9; px = x0 + (x1 - x0) * t * 0.9
        for sgn in (-1, 1):
            l = (size * 0.42) * (1 - t) ** 0.8 + 20; a = sgn * R.uniform(0.6, 0.85)
            side.append((px, y, px + math.cos(a) * l, y + math.sin(a) * l))
    draw_line(img, x0, y, x1, y, 5, (0.35, 0.25, 0.18))
    for (ax, ay, bx, by) in side: draw_line(img, ax, ay, bx, by, 2.8, (0.35, 0.25, 0.18))
    for (ax, ay, bx, by) in side: needles_along(ax, ay, bx, by, 26, 4.5, 0.8)
    needles_along(x0, y, x1, y, 34, 4, 1.0)
    for (ax, ay, bx, by) in side[::2]: needles_along(ax, ay, bx, by, 20, 7, 1.05)

def flower_cell(img, ox, oy, size, R, petal_cols, n=26):
    cx = ox + size / 2
    for i in range(70):
        a = R.uniform(0.15, math.pi - 0.15); d = R.uniform(0.15, 0.62) * size
        k = R.uniform(0.55, 1.0); draw_leaf(img, cx + R.uniform(-0.2, 0.2) * size, oy + 8, a, d, R.uniform(10, 16), (0.24 * k, 0.48 * k, 0.16 * k), power=0.5, outline=0.85)
    for i in range(n):
        fx, fy = ox + R.uniform(0.14, 0.86) * size, oy + R.uniform(0.35, 0.86) * size
        draw_line(img, fx, oy + 10, fx + R.uniform(-6, 6), fy, 2, (0.2, 0.42, 0.14))
    for i in range(n):
        fx, fy = ox + R.uniform(0.14, 0.86) * size, oy + R.uniform(0.38, 0.86) * size
        pc = petal_cols[R.randrange(len(petal_cols))]; pr = R.uniform(9, 14); rot = R.random() * 6
        for p in range(5):
            k = R.uniform(0.85, 1.05); draw_leaf(img, fx, fy, rot + p * 1.2566, pr, pr * 0.9, (pc[0] * k, pc[1] * k, pc[2] * k), power=0.6, vein=False, outline=0.8)
        draw_leaf(img, fx - 3, fy, 0, 6, 6, (1.0, 0.82, 0.2), power=0.5, vein=False, outline=0.9)

def grass_cell(img, ox, oy, size, R):
    for i in range(230):
        bx = ox + size * (0.5 + R.gauss(0, 0.2)); bx = min(ox + size - 10, max(ox + 10, bx))
        h = size * R.uniform(0.35, 0.95) * (1 - abs(bx - (ox + size / 2)) / size); lean = R.uniform(-0.35, 0.35) + (bx - ox - size / 2) / size
        k = R.uniform(0.55, 1.0)
        draw_leaf(img, bx, oy + 4, math.pi / 2 + lean, h, R.uniform(8, 14), (0.88 * k, 1.0 * k, 0.75 * k), power=0.3, vein=False, outline=0.8)

def build_atlas():
    R = random.Random(5); img = blank()
    def cell(rect, fn, *args, **kw):
        tmp = blank(); fn(tmp, *args, **kw); x0, y0, x1, y1 = rect
        img[y0:y1, x0:x1] = tmp[y0:y1, x0:x1]
    cell((0, 0, 512, 512), broad_clump, 0, 0, 512, R)                                   # A broadleaf
    cell((512, 0, 1024, 512), birch_clump, 512, 0, 512, R)                              # B birch / small leaves
    cell((0, 512, 512, 1024), needle_spray, 0, 512, 512, R)                             # C conifer spray
    cell((512, 512, 768, 768), flower_cell, 512, 512, 256, R, [(0.98, 0.98, 0.95), (1.0, 0.85, 0.25)])
    cell((768, 512, 1024, 768), flower_cell, 768, 512, 256, R, [(0.95, 0.35, 0.55), (0.9, 0.15, 0.2)])
    cell((512, 768, 768, 1024), flower_cell, 512, 768, 256, R, [(0.55, 0.4, 0.9), (0.35, 0.45, 0.95)])
    cell((768, 768, 960, 1024), grass_cell, 768, 768, 192, R)
    img[960:1024, 960:1024] = (0.8, 0.84, 0.74, 1)                                      # solid patch for cores / bark
    rgb = img[..., :3].copy(); m = img[..., 3] > 0
    for it in range(8):  # bleed colour into transparent texels (no dark fringes under filtering)
        grown = m.copy()
        for sh in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            r2 = np.roll(rgb, sh, axis=(0, 1)); m2 = np.roll(m, sh, axis=(0, 1)); fill = (~grown) & m2
            rgb[fill] = r2[fill]; grown |= m2
        m = grown
    img[..., :3] = rgb
    im = bpy.data.images.new('leaves', S, S, alpha=True); im.pixels.foreach_set(img.ravel())
    im.filepath_raw = ATLAS; im.file_format = 'PNG'; im.save(); print('atlas ->', ATLAS)

UV = {'broad': (0, 0, .5, .5), 'birch': (.5, 0, 1, .5), 'needle': (0, .5, .5, 1), 'fl_wy': (.5, .5, .75, .75), 'fl_pr': (.75, .5, 1, .75), 'fl_pb': (.5, .75, .75, 1),
      'grass': (.75, .75, .9375, 1), 'solid': (0.94, 0.94, 0.995, 0.995)}

# ------------------------------------------------------------------ mesh assembly
def reset(): bpy.ops.wm.read_factory_settings(use_empty=True)

def mat(name, color=(1, 1, 1), rough=0.8):
    m = bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*color, 1); b.inputs['Roughness'].default_value = rough
    return m

class MB:
    def __init__(self): self.v = []; self.f = []; self.uv = []; self.col = []; self.nrm = []
    def face(self, pts, uvs, cols, nrms):
        base = len(self.v); self.v.extend([tuple(p) for p in pts]); self.f.append(list(range(base, base + len(pts))))
        self.uv.extend(uvs); self.col.extend(cols); self.nrm.extend([tuple(n) for n in nrms])
    def obj(self, name, material):
        me = bpy.data.meshes.new(name); me.from_pydata(self.v, [], self.f); me.update()
        uvl = me.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', [c for u in self.uv for c in u])
        ca = me.color_attributes.new('Col', 'BYTE_COLOR', 'CORNER'); ca.data.foreach_set('color', [c for col in self.col for c in (*col, 1.0)])
        me.color_attributes.active_color = ca
        try: me.normals_split_custom_set([tuple(Vector(n).normalized()) for n in self.nrm])
        except Exception as e: print('custom normals failed', e)
        me.materials.append(material)
        ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob); return ob

def tube(mb, pts, radii, col_fn, sides=7, uvr=UV['solid']):
    rings = []
    for i, p in enumerate(pts):
        d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = Vector((0, 0, 1)) if abs(d.z) < 0.95 else Vector((1, 0, 0)); x = d.cross(a).normalized(); y = d.cross(x).normalized()
        ring = []
        for k in range(sides):
            o = x * math.cos(k / sides * 6.283) + y * math.sin(k / sides * 6.283); ring.append((p + o * radii[i], o))
        rings.append(ring)
    uc = ((uvr[0] + uvr[2]) / 2, (uvr[1] + uvr[3]) / 2)
    for i in range(len(rings) - 1):
        for k in range(sides):
            a, b, c, d = rings[i][k], rings[i][(k + 1) % sides], rings[i + 1][(k + 1) % sides], rings[i + 1][k]
            ps = [a[0], b[0], c[0], d[0]]; mb.face(ps, [uc] * 4, [col_fn(p) for p in ps], [a[1], b[1], c[1], d[1]])

def card(mb, center, normal, up, w, h, uvr, col_fn, nrm_fn, flip_u=False, bend=0.0):
    n = normal.normalized(); x = up.cross(n); x = x.normalized() if x.length > 1e-4 else Vector((1, 0, 0)); y = n.cross(x).normalized()
    u0, v0, u1, v1 = uvr[0] + 0.004, uvr[1] + 0.004, uvr[2] - 0.004, uvr[3] - 0.004
    if flip_u: u0, u1 = u1, u0
    grid = {}
    for i in range(3):
        for j in range(3):
            s, t = i / 2 - 0.5, j / 2 - 0.5
            p = center + x * s * w + y * t * h - n * bend * ((s * 2) ** 2 + (t * 2) ** 2) * 0.5 * min(w, h)
            grid[i, j] = (p, (u0 + (u1 - u0) * (i / 2), v0 + (v1 - v0) * (j / 2)))
    for i in range(2):
        for j in range(2):
            q = [grid[i, j], grid[i + 1, j], grid[i + 1, j + 1], grid[i, j + 1]]
            ps = [a[0] for a in q]; mb.face(ps, [a[1] for a in q], [col_fn(p) for p in ps], [nrm_fn(p) for p in ps])

_ICO = None
def ico(sub=1):
    t = (1 + 5 ** 0.5) / 2
    V = [Vector(v).normalized() for v in [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]]
    F = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    for _ in range(sub):
        cache = {}; F2 = []
        def mid(a, b):
            k = (min(a, b), max(a, b))
            if k not in cache: V.append(((V[a] + V[b]) / 2).normalized()); cache[k] = len(V) - 1
            return cache[k]
        for a, b, c in F: ab, bc, ca = mid(a, b), mid(b, c), mid(c, a); F2 += [(a, ab, ca), (b, bc, ab), (c, ca, bc), (ab, bc, ca)]
        F = F2
    return V, F

def blob(mb, center, r, squash, seed, col_fn, nrm_fn, uvr=UV['solid'], sub=0):
    V, F = ico(sub)
    P = [center + Vector((v.x * r, v.y * r, v.z * r * squash)) * 1.0 + Vector((v.x * r, v.y * r, v.z * r * squash)) * 0.28 * noise.noise(v * 2.2 + Vector((seed, seed * .3, 1))) for v in V]
    uc = ((uvr[0] + uvr[2]) / 2, (uvr[1] + uvr[3]) / 2)
    for a, b, c in F:
        ps = [P[a], P[b], P[c]]; mb.face(ps, [uc] * 3, [col_fn(p) for p in ps], [nrm_fn(p) for p in ps])

def export(path):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_materials='EXPORT',
                              export_cameras=False, export_lights=False, export_vertex_color='ACTIVE')
    print('wrote', path)

def clamp01(c): return tuple(max(0.0, min(1.0, x)) for x in c)
def lin(c): return tuple(max(0.0, min(1.0, x)) ** 2.2 for x in c)

# ------------------------------------------------------------------ branching skeleton
def grow(R, start, direction, length, radius, depth, maxdepth, out, tips, P):
    segs = max(2, int(length / 1.0)); pts = [start]; radii = [radius]; d = direction.normalized()
    for i in range(1, segs + 1):
        d = (d + Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-1, 1))) * P['wiggle'] + Vector((0, 0, P['upward']))).normalized()
        pts.append(pts[-1] + d * (length / segs)); radii.append(radius * (1 - 0.7 * i / segs) + 0.012)
    out.append((pts, radii))
    if depth >= maxdepth:
        tips.append((pts[-1], radius)); tips.append((pts[len(pts) // 2], radius)); return
    nk = P['kids'][depth]
    for k in range(nk):
        t = R.uniform(0.35, 0.95) if depth > 0 else R.uniform(0.6, 1.0)
        idx = min(len(pts) - 1, max(1, int(t * segs)))
        az = (k / nk) * 6.283 + R.uniform(-0.5, 0.5); side = Vector((math.cos(az), math.sin(az), 0))
        nd = (d * (1 - P['spread']) + side * P['spread'] + Vector((0, 0, P['lift']))).normalized()
        grow(R, pts[idx], nd, length * P['decay'] * R.uniform(0.8, 1.1), radii[idx] * 0.72, depth + 1, maxdepth, out, tips, P)

def broadleaf(fname, seed, sp):
    reset(); R = random.Random(seed)
    bark_m = mat('Bark', (1, 1, 1), 0.95); leaf_m = mat('Foliage', (1, 1, 1), 0.85)
    wood = MB(); leaves = MB()
    H = sp['trunk']; crownR = sp['crownR']; crownH = sp['crownH']
    cc = Vector((0, 0, H + crownH * 0.5 - 0.6)); bark = sp['bark']
    def bark_col(p):
        if sp.get('birch'):
            band = noise.noise(Vector((p.x * 3, p.y * 3, p.z * 2.2)) + Vector((seed, 0, 0)))
            dark = 0.18 if band > 0.38 else (0.55 if band > 0.25 else 1.0)
            base = (0.68, 0.66, 0.62) if p.z > 0.6 else (0.42, 0.38, 0.34)
            return lin(tuple(c * dark for c in base))
        k = 0.85 + 0.25 * noise.noise(p * 4)
        return lin(tuple(c * k for c in bark))
    branches, tips = [], []
    P = dict(wiggle=sp.get('wiggle', 0.18), upward=sp.get('upward', 0.08), kids=sp.get('kids', (4, 3, 2)), spread=sp.get('spread', 0.6), lift=sp.get('lift', 0.35), decay=sp.get('decay', 0.62))
    top = Vector((R.uniform(-0.2, 0.2), R.uniform(-0.2, 0.2), H))
    tube(wood, [Vector((0, 0, -0.3)), Vector((0, 0, 0.25)), top * 0.5 + Vector((0, 0, 0.1)), top], [sp['trunkR'] * 1.45, sp['trunkR'] * 1.1, sp['trunkR'] * 0.95, sp['trunkR'] * 0.8], bark_col, sides=9)
    if sp.get('leader'): grow(R, top, Vector((0, 0, 1)), crownH * 0.85, sp['trunkR'] * 0.75, 1, 2, branches, tips, P)
    nl = sp.get('limbs', 4)
    for k in range(nl):
        az = k / nl * 6.283 + R.uniform(-0.3, 0.3); lo = sp.get('limbOut', 0.7)
        grow(R, top + Vector((0, 0, -R.uniform(0, 0.6))), Vector((math.cos(az) * lo, math.sin(az) * lo, 1)), crownH * sp.get('limbLen', 0.6) * R.uniform(0.85, 1.1), sp['trunkR'] * 0.6, 0, 2, branches, tips, P)
    for pts, radii in branches:
        if radii[0] < 0.04: continue
        tube(wood, pts, radii, bark_col, sides=6 if radii[0] > 0.1 else 4)
    clusters = [p + Vector((R.uniform(-.3, .3), R.uniform(-.3, .3), R.uniform(0, .4))) for p, r in tips if R.random() < sp.get('tipKeep', 0.7)]
    tries = 0
    while len(clusters) < sp['nclusters'] and tries < 5000:
        tries += 1; q = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-1, 1)))
        if q.length > 1: continue
        if q.length < sp.get('shell', 0.55) and R.random() < 0.7: continue
        clusters.append(cc + Vector((q.x * crownR, q.y * crownR, q.z * crownH * 0.5)))
    tint = sp['leaf']; lo_z, hi_z = cc.z - crownH * 0.5, cc.z + crownH * 0.5
    def nrm_fn(p):
        q = p - cc; return Vector((q.x / crownR, q.y / crownR, q.z / (crownH * 0.5) + 0.3)).normalized()
    def col_fn(p):
        h = max(0, min(1, (p.z - lo_z) / (hi_z - lo_z))); q = p - cc; rr = Vector((q.x / crownR, q.y / crownR, q.z / (crownH * 0.5))).length
        ao = 0.42 + 0.4 * h + 0.3 * min(1, rr); var = 1 + 0.14 * noise.noise(p * 0.8 + Vector((seed, 2, 3)))
        t = tint
        if sp.get('autumnMix') is not None:
            a = max(0, min(1, (noise.noise(p * 0.45 + Vector((seed * 0.1, 5, 1))) + sp['autumnMix']) * 2))
            t = tuple(tint[i] * (1 - a) + sp['autumn'][i] * a for i in range(3))
        return clamp01(tuple(c * ao * var for c in t))
    core_col = lambda p: clamp01(tuple(c * 0.38 for c in col_fn(p)))
    cell = UV[sp.get('cell', 'broad')]; cs = sp.get('cardSize', 1.6)
    for p in clusters:
        if Vector(((p - cc).x / crownR, (p - cc).y / crownR, (p - cc).z / (crownH * 0.5))).length < 0.6 and R.random() < sp.get('coreChance', 0.0): blob(leaves, p, cs * 0.32, 0.8, R.random() * 40, core_col, nrm_fn)
        for k in range(sp.get('cardsPer', 3)):
            out = p - cc; out = Vector((out.x, out.y, out.z * 0.6)); out = out.normalized() if out.length > 0.1 else Vector((0, 0, 1))
            nd = (out * 0.6 + Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-1, 1))) * 0.8).normalized()
            s = cs * R.uniform(0.75, 1.2)
            up = (Vector((0, 0, 1)) + Vector((R.uniform(-1, 1), R.uniform(-1, 1), 0)) * (0.25 if sp.get('cell') == 'birch' else 0.9)).normalized()
            card(leaves, p + nd * 0.1, nd, up, s, s, cell, col_fn, nrm_fn, flip_u=R.random() < 0.5, bend=0.25)
    wood.obj('wood', bark_m); leaves.obj('leaves', leaf_m)
    print(fname, 'faces wood', len(wood.f), 'leaf faces', len(leaves.f), 'clusters', len(clusters))
    export(os.path.join(OUT, fname))

def conifer(fname, seed, sp):
    reset(); R = random.Random(seed)
    bark_m = mat('Bark', (1, 1, 1), 0.95); leaf_m = mat('Foliage', (1, 1, 1), 0.85)
    wood = MB(); leaves = MB()
    Ht = sp['height']; base = sp['crownBase']; Rb = sp['radius']; bark = sp['bark']; pine = sp.get('pine')
    def bark_col(p):
        k = 0.85 + 0.25 * noise.noise(p * 4); c = bark if not pine or p.z < Ht * 0.45 else (0.62, 0.36, 0.2)
        return lin(tuple(x * k for x in c))
    tube(wood, [Vector((0, 0, -0.3)), Vector((0, 0, 0.4)), Vector((R.uniform(-.15, .15), R.uniform(-.15, .15), Ht * 0.5)), Vector((0, 0, Ht))], [sp['trunkR'] * 1.4, sp['trunkR'], sp['trunkR'] * 0.65, 0.03], bark_col, sides=8)
    tint = sp['leaf']
    def nrm_fn(p): q = p - Vector((0, 0, p.z - 0.6 * Rb)); return Vector((q.x, q.y, q.z * 0.8)).normalized()
    def col_fn(p):
        h = max(0, min(1, (p.z - base) / (Ht - base))); rr = min(1, Vector((p.x, p.y)).length / (Rb * (1 - h) + 0.3))
        ao = 0.45 + 0.35 * h + 0.35 * rr; var = 1 + 0.1 * noise.noise(p * 0.9 + Vector((seed, 1, 1)))
        return clamp01(tuple(c * ao * var for c in tint))
    dark = lambda p: clamp01(tuple(c * 0.5 for c in col_fn(p)))
    if not pine:
        z = base; i = 0
        while z < Ht - 0.3:
            h = (z - base) / (Ht - base); r = Rb * (1 - h) ** 0.9 + 0.35; n = max(4, int(4 + 7 * (1 - h)))
            for k in range(n):
                az = k / n * 6.283 + R.uniform(-0.25, 0.25) + i * 0.6
                dv = Vector((math.cos(az), math.sin(az), -sp.get('droop', 0.25) + R.uniform(-0.1, 0.1))).normalized()
                L = r * R.uniform(0.9, 1.15); c = Vector((0, 0, z)) + dv * L * 0.5
                tube(wood, [Vector((0, 0, z)), Vector((0, 0, z)) + dv * L * 0.7], [0.05 * (1 - h) + 0.015, 0.01], bark_col, sides=4)
                side = dv.cross(Vector((0, 0, 1))).normalized()
                card(leaves, c, (Vector((0, 0, 1)) + dv * 0.35 + side * R.uniform(-0.3, 0.3)).normalized(), dv, L * 1.25, L * 0.95, UV['needle'], col_fn, nrm_fn, bend=-0.2)
                card(leaves, c - Vector((0, 0, 0.15)), (side + Vector((0, 0, 0.4))).normalized(), dv, L * 1.1, L * 0.7, UV['needle'], col_fn, nrm_fn)
            if R.random() < 0.6 or h < 0.7: blob(leaves, Vector((0, 0, z + 0.3)), max(0.3, r * 0.55), 0.9, R.random() * 30, dark, nrm_fn)
            z += sp.get('whorl', 0.62) * (1 - 0.35 * h); i += 1
        for d in (Vector((1, 0, 0.1)), Vector((0, 1, 0.1))): card(leaves, Vector((0, 0, Ht - 0.2)), d, Vector((0, 0, 1)), 0.8, 1.4, UV['needle'], col_fn, nrm_fn)
    else:
        branches, tips = [], []
        P = dict(wiggle=0.25, upward=0.04, kids=(2, 2, 1), spread=0.7, lift=0.05, decay=0.55)
        for k in range(sp.get('limbs', 6)):
            az = k / 6 * 6.283 + R.uniform(-0.4, 0.4); z = base + (Ht - base) * R.uniform(0.0, 0.8)
            grow(R, Vector((0, 0, z)), Vector((math.cos(az), math.sin(az), 0.35)), Rb * R.uniform(0.8, 1.2), 0.11, 0, 1, branches, tips, P)
        for pts, radii in branches: tube(wood, pts, radii, bark_col, sides=5)
        cc = Vector((0, 0, base + (Ht - base) * 0.55))
        def pnrm(p): return (p - cc + Vector((0, 0, -0.8))).normalized()
        for p, r in tips + [(Vector((0, 0, Ht - 0.3)), 0.1)]:
            for j in range(2 if r > 0.05 else 3):
                c = p + Vector((R.uniform(-.6, .6), R.uniform(-.6, .6), R.uniform(-0.2, 0.3)))
                blob(leaves, c, 0.55, 0.55, R.random() * 30, dark, pnrm)
                for k in range(3):
                    az = R.random() * 6.283; d = Vector((math.cos(az), math.sin(az), 0))
                    card(leaves, c + d * 0.4, (Vector((0, 0, 1)) + d * R.uniform(0.2, 0.9)).normalized(), d, 1.9, 1.3, UV['needle'], col_fn, pnrm, bend=-0.15)
    wood.obj('wood', bark_m); leaves.obj('leaves', leaf_m)
    print(fname, 'faces wood', len(wood.f), 'leaf faces', len(leaves.f))
    export(os.path.join(OUT, fname))

def shrub(fname, seed, sp):
    reset(); R = random.Random(seed); leaf_m = mat('Foliage', (1, 1, 1), 0.85); leaves = MB()
    W, H = sp['w'], sp['h']; cc = Vector((0, 0, H * 0.45)); tint = sp['leaf']
    def nrm_fn(p): q = p - cc + Vector((0, 0, -0.3)); return Vector((q.x / W, q.y / W, q.z / H)).normalized()
    def col_fn(p):
        h = max(0, min(1, p.z / H)); ao = 0.45 + 0.6 * h; var = 1 + 0.12 * noise.noise(p * 2 + Vector((seed, 0, 0)))
        return clamp01(tuple(c * ao * var for c in tint))
    pts = []
    while len(pts) < sp['n']:
        q = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0, 1)))
        if q.length <= 1: pts.append(Vector((q.x * W * 0.5, q.y * W * 0.5, q.z * H * 0.75 + 0.15)))
    for p in pts:
        blob(leaves, p, sp['cs'] * 0.35, 0.8, R.random() * 20, lambda q: clamp01(tuple(x * 0.6 for x in col_fn(q))), nrm_fn)
        for k in range(3):
            out = Vector((p.x, p.y, p.z * 0.5)); out = out.normalized() if out.length > 0.05 else Vector((0, 0, 1))
            nd = (out * 0.6 + Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-.5, 1))) * 0.7).normalized()
            up = (Vector((0, 0, 1)) + Vector((R.uniform(-1, 1), R.uniform(-1, 1), 0)) * 0.8).normalized()
            card(leaves, p, nd, up, sp['cs'] * R.uniform(0.8, 1.2), sp['cs'] * R.uniform(0.8, 1.2), UV[sp.get('cell', 'broad')], col_fn, nrm_fn, flip_u=R.random() < .5, bend=0.25)
    leaves.obj('leaves', leaf_m); print(fname, 'faces', len(leaves.f)); export(os.path.join(OUT, fname))

def flowers(fname, seed):
    reset(); R = random.Random(seed); m = mat('Flowers', (1, 1, 1), 0.8); mb = MB()
    up = lambda p: Vector((p.x * 0.3, p.y * 0.3, 1)).normalized()
    for cellname in ('fl_wy', 'fl_pr', 'fl_pb'):
        for k in range(3):
            c = Vector((R.uniform(-0.45, 0.45), R.uniform(-0.45, 0.45), 0.24)); az = R.random() * 3.14
            for j in range(2):
                card(mb, c, Vector((math.cos(az + j * 1.57), math.sin(az + j * 1.57), 0)), Vector((0, 0, 1)), 0.5, 0.5, UV[cellname], lambda p: (1, 1, 1), up)
    mb.obj('flowers', m); export(os.path.join(OUT, fname))

SPECIES = {
    'linden': dict(trunk=2.6, trunkR=0.24, crownR=3.3, crownH=6.0, bark=(0.3, 0.25, 0.2), leaf=(0.42, 0.66, 0.22), nclusters=58, cardSize=2.1, limbs=4, limbLen=0.55, leader=True),
    'maple': dict(trunk=2.2, trunkR=0.26, crownR=3.8, crownH=5.2, bark=(0.33, 0.28, 0.23), leaf=(0.36, 0.6, 0.2), nclusters=62, cardSize=2.2, limbs=5, limbLen=0.6, spread=0.7),
    'oak': dict(trunk=2.4, trunkR=0.34, crownR=4.4, crownH=5.0, bark=(0.27, 0.23, 0.19), leaf=(0.3, 0.5, 0.18), nclusters=70, cardSize=2.2, limbs=5, limbLen=0.75, wiggle=0.32, spread=0.8, lift=0.1, shell=0.65),
    'birch': dict(trunk=3.4, trunkR=0.16, crownR=2.4, crownH=6.6, bark=(0.9, 0.88, 0.84), leaf=(0.52, 0.72, 0.24), nclusters=44, cardSize=1.8, limbs=3, limbLen=0.55, leader=True, birch=True, cell='birch', spread=0.35, lift=0.6, coreChance=0.25),
    'maple_autumn': dict(trunk=2.2, trunkR=0.26, crownR=3.7, crownH=5.2, bark=(0.33, 0.28, 0.23), leaf=(0.4, 0.6, 0.2), autumn=(0.95, 0.45, 0.12), autumnMix=0.25, nclusters=62, cardSize=2.2, limbs=5, limbLen=0.6, spread=0.7),
    # Lombardy poplar (Populus nigra 'Italica'): tall narrow column, limbs hugging the leader (Borggarden gate)
    'poplar': dict(trunk=1.6, trunkR=0.27, crownR=1.75, crownH=19.5, bark=(0.33, 0.3, 0.26), leaf=(0.34, 0.55, 0.2), nclusters=300, cardSize=1.55, limbs=9, limbLen=0.7, limbOut=0.14,
                   leader=True, cell='birch', spread=0.1, lift=1.6, upward=0.3, wiggle=0.08, kids=(3, 2, 2), decay=0.5, shell=0.0, tipKeep=0.8, cardsPer=4, coreChance=0.75),
    'linden_gold': dict(trunk=2.6, trunkR=0.24, crownR=3.1, crownH=5.8, bark=(0.3, 0.25, 0.2), leaf=(0.5, 0.66, 0.2), autumn=(0.95, 0.75, 0.2), autumnMix=0.1, nclusters=54, cardSize=2.1, limbs=4, limbLen=0.55, leader=True),
}

def build_trees():
    broadleaf('t_linden.glb', 11, SPECIES['linden'])
    broadleaf('t_maple.glb', 23, SPECIES['maple'])
    broadleaf('t_oak.glb', 37, SPECIES['oak'])
    broadleaf('t_birch.glb', 51, SPECIES['birch'])
    broadleaf('t_maple_autumn.glb', 63, SPECIES['maple_autumn'])
    broadleaf('t_linden_gold.glb', 71, SPECIES['linden_gold'])
    conifer('t_spruce.glb', 7, dict(height=12, crownBase=1.2, radius=2.6, trunkR=0.22, bark=(0.3, 0.22, 0.17), leaf=(0.2, 0.42, 0.26)))
    conifer('t_pine.glb', 9, dict(height=13, crownBase=7.0, radius=2.6, trunkR=0.24, bark=(0.32, 0.25, 0.2), leaf=(0.28, 0.48, 0.24), pine=True))

def hedge(fname, seed):
    """1 m hedge module along X (0.8 wide, 1.2 tall): rounded core + outward leaf cards; instanced/stretched in JS."""
    reset(); R = random.Random(seed); leaf_m = mat('Foliage', (1, 1, 1), 0.85); mb = MB()
    W, H, D = 1.0, 1.2, 0.8; tint = (0.28, 0.52, 0.2)
    cc = Vector((0, 0, H * 0.45))
    def nrm_fn(p): q = p - cc; return Vector((q.x * 0.3, q.y / (D * 0.5), q.z / (H * 0.5) + 0.25)).normalized()
    def col_fn(p):
        h = max(0, min(1, p.z / H)); ao = 0.4 + 0.65 * h; var = 1 + 0.12 * noise.noise(p * 3 + Vector((seed, 0, 0)))
        return clamp01(tuple(c * ao * var for c in tint))
    dark = lambda p: clamp01(tuple(c * 0.55 for c in col_fn(p)))
    # core: a bevelled box made of quads (solid UV)
    uc = ((UV['solid'][0] + UV['solid'][2]) / 2, (UV['solid'][1] + UV['solid'][3]) / 2)
    hx, hy = W * 0.5 + 0.02, D * 0.5 - 0.06
    for (a, b, c, d, n) in [((-hx, -hy, 0), (hx, -hy, 0), (hx, -hy, H - .08), (-hx, -hy, H - .08), (0, -1, 0)), ((hx, hy, 0), (-hx, hy, 0), (-hx, hy, H - .08), (hx, hy, H - .08), (0, 1, 0)),
                            ((-hx, -hy, H - .08), (hx, -hy, H - .08), (hx, hy, H - .08), (-hx, hy, H - .08), (0, 0, 1))]:
        ps = [Vector(a), Vector(b), Vector(c), Vector(d)]; mb.face(ps, [uc] * 4, [dark(q) for q in ps], [nrm_fn(q) for q in ps])
    for i in range(16):
        side = R.choice((-1, 1, 0, 0)) if i > 3 else (i % 2) * 2 - 1
        if side == 0:  # top
            p = Vector((R.uniform(-0.5, 0.5), R.uniform(-0.25, 0.25), H - 0.08)); n = (Vector((0, 0, 1)) + Vector((R.uniform(-.5, .5), R.uniform(-.5, .5), 0))).normalized()
        else:
            p = Vector((R.uniform(-0.5, 0.5), side * (D * 0.5 - 0.06), R.uniform(0.2, H - 0.2))); n = (Vector((0, side, 0.2)) + Vector((R.uniform(-.6, .6), 0, R.uniform(-.3, .5)))).normalized()
        sz = R.uniform(0.55, 0.8)
        card(mb, p + n * 0.05, n, (Vector((0, 0, 1)) + Vector((R.uniform(-1, 1), R.uniform(-1, 1), 0)) * 0.9).normalized(), sz, sz, UV['broad'], col_fn, nrm_fn, flip_u=R.random() < .5, bend=0.2)
    mb.obj('hedge', leaf_m); print(fname, 'faces', len(mb.f)); export(os.path.join(OUT, fname))

def planter(fname, seed):
    """Round concrete planter (1.5 m) with a leafy shrub and a few flowers."""
    reset(); R = random.Random(seed); leaf_m = mat('Foliage', (1, 1, 1), 0.85); conc = mat('Concrete', (0.26, 0.25, 0.235), 0.9); soil = mat('Soil', (0.08, 0.05, 0.03), 1)
    import bmesh
    def lathe(name, prof, m, segs=24):
        me = bpy.data.meshes.new(name); ob = bpy.data.objects.new(name, me); bpy.context.collection.objects.link(ob)
        bm = bmesh.new(); rings = [[bm.verts.new((math.cos(k / segs * 6.2832) * r, math.sin(k / segs * 6.2832) * r, z)) for k in range(segs)] for r, z in prof]
        for i in range(len(rings) - 1):
            for k in range(segs): bm.faces.new([rings[i][k], rings[i][(k + 1) % segs], rings[i + 1][(k + 1) % segs], rings[i + 1][k]])
        if prof[-1][0] > 0: bm.faces.new(rings[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free(); me.materials.append(m)
        for p in me.polygons: p.use_smooth = True
        return ob
    lathe('pot', [(0.62, 0.0), (0.7, 0.08), (0.75, 0.62), (0.8, 0.66), (0.8, 0.72), (0.68, 0.72), (0.66, 0.6)], conc, 32)
    lathe('soil', [(0.66, 0.6), (0.0, 0.62)], soil, 24)
    mb = MB(); tint = (0.3, 0.55, 0.2); cc = Vector((0, 0, 1.1))
    def nrm_fn(p): return (p - cc + Vector((0, 0, 0.2))).normalized()
    def col_fn(p): h = max(0, min(1, (p.z - 0.6) / 1.0)); return clamp01(tuple(c * (0.5 + 0.55 * h) for c in tint))
    for i in range(20):
        q = Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(0, 1)))
        if q.length > 1: continue
        p = Vector((q.x * 0.62, q.y * 0.62, 0.8 + q.z * 0.85))
        for k in range(3):
            nd = ((p - cc) * 0.8 + Vector((R.uniform(-1, 1), R.uniform(-1, 1), R.uniform(-.3, 1)))).normalized()
            card(mb, p, nd, (Vector((0, 0, 1)) + Vector((R.uniform(-1, 1), R.uniform(-1, 1), 0)) * 0.8).normalized(), 0.75, 0.75, UV['broad'], col_fn, nrm_fn, flip_u=R.random() < .5, bend=0.25)
    mb.obj('leaves', leaf_m)
    fm = mat('Flowers', (1, 1, 1), 0.8); fb = MB()
    for k in range(4):
        a = k / 4 * 6.283 + 0.4; c = Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0.82))
        card(fb, c, Vector((math.cos(a), math.sin(a), 0)), Vector((0, 0, 1)), 0.45, 0.45, UV[('fl_wy', 'fl_pr', 'fl_pb')[k % 3]], lambda p: (1, 1, 1), lambda p: Vector((0, 0, 1)))
    fb.obj('flowers', fm)
    export(os.path.join(OUT, fname))

def build_shrubs():
    planter('planter.glb', 12)
    hedge('hedge.glb', 8)
    shrub('shrub0.glb', 3, dict(w=1.8, h=1.3, n=9, cs=1.0, leaf=(0.34, 0.58, 0.22)))
    shrub('shrub1.glb', 4, dict(w=1.3, h=1.0, n=7, cs=0.85, leaf=(0.26, 0.5, 0.24), cell='birch'))
    shrub('shrub2.glb', 5, dict(w=2.4, h=1.6, n=12, cs=1.1, leaf=(0.45, 0.6, 0.2)))
    flowers('flowers.glb', 6)

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else ['atlas', 'trees', 'shrubs']
    os.makedirs(OUT, exist_ok=True)
    if 'atlas' in args: build_atlas()
    if 'trees' in args: build_trees()
    if 'shrubs' in args: build_shrubs()
    if 'poplar' in args: broadleaf('t_poplar.glb', 83, SPECIES['poplar'])
