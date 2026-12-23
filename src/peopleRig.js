// Procedural, skinned, faceted low-poly people for KTH Walk (original art).
import { winterLook } from './winter.js';
// Every character is ONE SkinnedMesh (vertex colours, flat shading) on a 20-bone skeleton,
// animated procedurally (idle / walk / run / jump / land / bike / scooter / sit / phone / cup / talk / leash).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { rng } from './config.js';

const TAU = Math.PI * 2;
export const BONES = ['root', 'hips', 'spine', 'chest', 'neck', 'head', 'uArmL', 'fArmL', 'handL', 'uArmR', 'fArmR', 'handR', 'thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR', 'tail', 'bag'];
export const BI = Object.fromEntries(BONES.map((n, i) => [n, i]));
const NB = BONES.length;

// ------------------------------------------------------------------ rest skeleton (metres, faces +Z, +X = character's left)
function restTable(d) {
  const sh = d.sh, hw = 0.093;
  return {
    root: [null, 0, 0, 0], hips: ['root', 0, 0.95, 0], spine: ['hips', 0, 1.07, -0.005], chest: ['spine', 0, 1.27, -0.012],
    neck: ['chest', 0, 1.485, -0.012], head: ['neck', 0, 1.565, -0.002],
    uArmL: ['chest', sh, 1.435, -0.015], fArmL: ['uArmL', sh + 0.02, 1.155, -0.025], handL: ['fArmL', sh + 0.032, 0.905, -0.008],
    uArmR: ['chest', -sh, 1.435, -0.015], fArmR: ['uArmR', -sh - 0.02, 1.155, -0.025], handR: ['fArmR', -sh - 0.032, 0.905, -0.008],
    thighL: ['hips', hw, 0.92, 0], shinL: ['thighL', hw + 0.004, 0.5, 0.008], footL: ['shinL', hw + 0.006, 0.085, -0.02],
    thighR: ['hips', -hw, 0.92, 0], shinR: ['thighR', -hw - 0.004, 0.5, 0.008], footR: ['shinR', -hw - 0.006, 0.085, -0.02],
    tail: ['head', 0, 1.72, -0.1], bag: ['chest', 0.16, 1.46, 0],
  };
}

// ------------------------------------------------------------------ geometry builder
const V = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
  cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  len: (a) => Math.hypot(a[0], a[1], a[2]), norm: (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; },
  lerp: (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t],
};
const _c = new THREE.Color();
const lin = (hex) => new THREE.Color(hex); // sRGB hex -> linear working colour
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

class Builder {
  constructor(seed, jit = 0.07) { this.P = []; this.C = []; this.I = []; this.W = []; this.R = rng(seed); this.jit = jit; }
  vert(p, c, w) {
    this.P.push(p[0], p[1], p[2]); this.C.push(c.r, c.g, c.b);
    const s = w.filter(x => x[1] > 1e-4).sort((a, b) => b[1] - a[1]).slice(0, 4); let t = 0; for (const x of s) t += x[1];
    for (let k = 0; k < 4; k++) { const x = s[k]; this.I.push(x ? x[0] : 0); this.W.push(x ? x[1] / (t || 1) : (k === 0 ? 1 : 0)); }
  }
  tri(a, b, c, col, wa, wb, wc, ref) {
    if (ref) { const n = V.cross(V.sub(b, a), V.sub(c, a)), m = V.mul(V.add(V.add(a, b), c), 1 / 3); if (V.dot(n, V.sub(m, ref)) < 0) { [b, c] = [c, b]; [wb, wc] = [wc, wb]; } }
    const n = V.norm(V.cross(V.sub(b, a), V.sub(c, a))), cy = (a[1] + b[1] + c[1]) / 3;
    // baked ambient occlusion: darker towards the ground and on down-facing facets (under hems, chin, arms)
    const ao = (0.8 + 0.2 * smooth(0.02, 0.95, cy)) * (n[1] < -0.35 ? 0.78 + 0.22 * (1 + n[1]) : 1) * (this.aoK ?? 1);
    const j = (1 + (this.R() - 0.5) * this.jit) * ao; _c.copy(col).multiplyScalar(j);
    this.vert(a, _c, wa); this.vert(b, _c, wb); this.vert(c, _c, wc);
  }
  // rings: [{pts, w (array | fn(p,k)), col (Color | fn(center, k, i))}]
  loft(rings, { capA = true, capB = true } = {}) {
    const n = rings[0].pts.length, cen = rings.map(r => V.mul(r.pts.reduce((s, p) => V.add(s, p), [0, 0, 0]), 1 / r.pts.length));
    const W = (r, k) => typeof r.w === 'function' ? r.w(r.pts[k], k) : r.w;
    const C = (r, m, k, i) => typeof r.col === 'function' ? r.col(m, k, i) : r.col;
    for (let i = 0; i < rings.length - 1; i++) {
      const A = rings[i], Bn = rings[i + 1], ref = V.lerp(cen[i], cen[i + 1], 0.5);
      for (let k = 0; k < n; k++) {
        const k1 = (k + 1) % n, a = A.pts[k], b = A.pts[k1], c = Bn.pts[k1], dd = Bn.pts[k];
        const m = V.mul(V.add(V.add(a, b), V.add(c, dd)), 0.25), col = C(A, m, k, i);
        this.tri(a, c, b, col, W(A, k), W(Bn, k1), W(A, k1), ref);
        this.tri(a, dd, c, col, W(A, k), W(Bn, k), W(Bn, k1), ref);
      }
    }
    const cap = (ri, nb) => {
      const r = rings[ri], c = cen[ri], away = V.add(c, V.sub(c, cen[nb])), col = C(r, c, 0, ri);
      const wc = W(r, 0);
      for (let k = 0; k < n; k++) this.tri(c, r.pts[k], r.pts[(k + 1) % n], col, wc, W(r, k), W(r, (k + 1) % n), V.sub(V.mul(c, 2), away));
    };
    if (capA && rings.length > 1) cap(0, 1);
    if (capB && rings.length > 1) cap(rings.length - 1, rings.length - 2);
  }
  // append a three.js geometry, rigidly (or with given weights) attached
  geo(g, col, w, m) {
    g = g.index ? g.toNonIndexed() : g.clone(); if (m) g.applyMatrix4(m);
    const p = g.attributes.position.array; const ref = null;
    for (let i = 0; i < p.length; i += 9) this.tri([p[i], p[i + 1], p[i + 2]], [p[i + 3], p[i + 4], p[i + 5]], [p[i + 6], p[i + 7], p[i + 8]], col, w, w, w, ref);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.I, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.W, 4));
    g.computeVertexNormals(); g.computeBoundingSphere(); return g;
  }
}

// ring: centre c, half-axis vectors u (a=0) and v (a=90deg). opts: f/b scale +v/-v side, p superellipse, off(a,k) radial add, n sides
let _wr = null;
function ring(c, u, v, n, o = {}) {
  const pts = [];
  for (let k = 0; k < n; k++) {
    const a = TAU * k / n + (o.rot || 0); let cu = Math.cos(a), sv = Math.sin(a);
    if (o.p) { cu = Math.sign(cu) * Math.abs(cu) ** o.p; sv = Math.sign(sv) * Math.abs(sv) ** o.p; }
    const sc = sv > 0 ? (o.f ?? 1) : (o.b ?? 1);
    let pr = V.add(V.mul(u, cu), V.mul(v, sv * sc));
    if (o.off) { const add = o.off(a, k), l = V.len(pr) || 1; pr = V.mul(pr, 1 + add / l); }
    if (o.wr && _wr) { const l = V.len(pr) || 1; pr = V.mul(pr, 1 + (_wr() - 0.5) * o.wr / l); }
    if (o.dy) pr[1] += o.dy(a, k);
    pts.push(V.add(c, pr));
  }
  return pts;
}
const hring = (x, y, z, rx, rz, n, o) => ring([x, y, z], [rx, 0, 0], [0, 0, rz], n, o); // horizontal ring

// sweep a tube along a polyline. rad(s) -> [r1, r2] (r1 along the frame's side vector), s in 0..1
function sweepRings(path, rad, n, w, col) {
  const out = []; let up = [0, 1, 0];
  for (let i = 0; i < path.length; i++) {
    const t = V.norm(V.sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
    if (Math.abs(V.dot(t, up)) > 0.95) up = [1, 0, 0];
    const side = V.norm(V.cross(t, up)), nrm = V.cross(side, t), [r1, r2] = rad(i / (path.length - 1));
    out.push({ pts: ring(path[i], V.mul(side, r1), V.mul(nrm, r2), n), w: typeof w === 'function' ? w(i / (path.length - 1)) : w, col });
  }
  return out;
}
const catmull = (pts, seg = 4) => {
  const out = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    for (let s = 0; s < seg; s++) { const t = s / seg, t2 = t * t, t3 = t2 * t; out.push([0, 1, 2].map(k => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * t + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t3))); }
  }
  out.push(pts[pts.length - 1]); return out;
};

// weight helpers
const w1 = (b) => [[BI[b], 1]];
const w2 = (a, b, t) => [[BI[a], 1 - t], [BI[b], t]];

// ------------------------------------------------------------------ the head profile (relative to head centre)
const HEAD = [ // dy, rx, front, back
  [-0.1, 0.03, 0.05, 0.01], [-0.088, 0.052, 0.08, 0.035], [-0.062, 0.068, 0.093, 0.068], [-0.03, 0.078, 0.097, 0.088],
  [0.0, 0.082, 0.097, 0.097], [0.032, 0.083, 0.094, 0.1], [0.062, 0.077, 0.083, 0.093], [0.088, 0.061, 0.064, 0.074],
  [0.104, 0.036, 0.038, 0.046], [0.112, 0.004, 0.004, 0.006],
];
function headAt(dy) {
  if (dy <= HEAD[0][0]) return HEAD[0].slice(1);
  for (let i = 0; i < HEAD.length - 1; i++) { const a = HEAD[i], b = HEAD[i + 1]; if (dy <= b[0]) { const t = (dy - a[0]) / (b[0] - a[0]); return [1, 2, 3].map(k => a[k] + (b[k] - a[k]) * t); } }
  return HEAD[HEAD.length - 1].slice(1);
}

// ------------------------------------------------------------------ character builder
// d: appearance description (see randomLook / HERO_LOOK)
export function buildCharacterGeometry(d) {
  const lo = !!d.lod, b = new Builder(d.seed || 1, d.jit ?? 0.07), n12 = lo ? 7 : 12, n10 = lo ? 6 : 10, n8 = lo ? 5 : 8; _wr = rng((d.seed || 1) * 3 + 11);
  const C = {}; for (const [k, src] of [['skin', 'skin'], ['hair', 'hair'], ['top', 'top'], ['top2', 'top2'], ['hood', 'hoodCol'], ['legs', 'legs'], ['shoe', 'shoe'], ['sole', 'sole'], ['hat', 'hatCol'], ['scarf', 'scarf'], ['bag', 'bagCol'], ['bag2', 'bag2'], ['glove', 'glove'], ['helmet', 'helmetCol']])
    if (d[src] !== undefined && d[src] !== null && d[src] !== false) C[k] = lin(d[src]);
  C.eye = C.eye || lin(0x1b1512); C.lip = lin(new THREE.Color(d.skin).multiplyScalar(0.8).getHex());
  if (d.cuff) C.cuff = lin(d.cuff);
  C.topDark = lin(new THREE.Color(d.top).multiplyScalar(0.78).getHex());
  C.brow = lin(new THREE.Color(d.hair).multiplyScalar(0.85).getHex());
  const G = d.girth || 1, sh = d.sh, fem = d.fem ? 1 : 0;
  const top = d.topType, bulk = { puffer: 0.034, parka: 0.026, coat: 0.016, jacket: 0.014, hoodie: 0.01, sweater: 0.008, shirt: 0.004, running: 0.003, denim: 0.012 }[top] ?? 0.01;
  const hem = d.hem ?? ({ puffer: 0.9, parka: 0.86, coat: 0.86, jacket: 0.93, hoodie: 0.94, sweater: 0.96, shirt: 0.96, running: 0.98, denim: 0.96 }[top] ?? 0.94);
  const longCoat = hem < 0.84;

  // ---------- torso
  const T = [
    [0.835, 0.095, 0.06, 0.07], [0.88, 0.15, 0.092, 0.108], [0.95, 0.168 + 0.014 * fem, 0.1, 0.122 + 0.01 * fem], [1.01, 0.164 + 0.01 * fem, 0.1, 0.11],
    [1.08, 0.15 - 0.01 * fem, 0.097, 0.092], [1.17, 0.157 - 0.006 * fem, 0.106, 0.094], [1.27, 0.17 - 0.008 * fem, 0.118 + 0.01 * fem, 0.1],
    [1.355, sh - 0.004, 0.112, 0.103], [1.405, sh - 0.002, 0.098, 0.096], [1.445, sh - 0.045, 0.08, 0.078], [1.48, 0.085, 0.06, 0.062], [1.5, 0.062, 0.05, 0.054],
  ];
  const tAt = (y) => { for (let i = 0; i < T.length - 1; i++) if (y <= T[i + 1][0]) { const a = T[i], c = T[i + 1], t = (y - a[0]) / (c[0] - a[0]); return [1, 2, 3].map(k => a[k] + (c[k] - a[k]) * t); } return T[T.length - 1].slice(1); };
  const tw = (y) => y < 0.98 ? w1('hips') : y < 1.12 ? w2('hips', 'spine', smooth(0.98, 1.12, y)) : y < 1.26 ? w2('spine', 'chest', smooth(1.12, 1.26, y)) : w1('chest');
  const belly = (y) => (G - 1) * (y < 1.32 ? 1 : Math.max(0, 1 - (y - 1.32) / 0.12));
  const ys = new Set(T.map(r => r[0]));
  if (hem > 0.86) ys.add(+(hem + 0.04).toFixed(3));
  if (top === 'puffer' || top === 'parka') for (let y = hem + 0.02; y < 1.44; y += 0.034) ys.add(+y.toFixed(3));
  const ysorted = [...ys].filter(y => !(y > hem - 0.012 && y < hem + 0.012)).sort((a, c) => a - c);
  const insert = []; for (const y of ysorted) { if (y > hem && !insert.includes(hem) && hem > 0.835) { insert.push(hem - 0.0005, hem); } insert.push(y); }
  const quiltIdx = new Map(); { let q = 0; for (const y of insert) if (y > hem + 0.01 && (top === 'puffer' || top === 'parka') && y < 1.44) quiltIdx.set(y, q++); }
  const frontPanel = d.twoTone;
  const torsoRings = insert.map(y => {
    let [rx, f, bk] = tAt(y); const isTop = y >= hem || longCoat, k = 1 + belly(y) * 0.6;
    if (isTop && y < 1.0) { const e = (1.0 - y); rx = Math.max(rx, 0.17 + e * 0.32 + 0.01 * fem); f = Math.max(f, 0.1 + e * 0.12); bk = Math.max(bk, 0.115 + e * 0.12); }
    let add = isTop ? bulk : 0.004; if (isTop && y === hem) add += 0.006;
    if (quiltIdx.has(y)) add += (quiltIdx.get(y) % 2 ? -0.01 : 0.006);
    if (y > 1.43 && isTop) add *= 0.6;
    const band = isTop && !longCoat && d.hemBand !== false && y >= hem && y < hem + 0.04 && (top === 'jacket' || top === 'hoodie' || top === 'puffer' || top === 'denim');
    const base = band ? (C.cuff || C.topDark) : isTop ? C.top : C.legs;
    const col = isTop && frontPanel && !band ? ((m) => (Math.abs(Math.atan2(m[2], m[0]) - Math.PI / 2) < 0.75 && m[1] > 1.02 && m[1] < 1.4 ? C.top2 : C.top)) : base;
    return { pts: hring(0, y, -0.005, rx * k + add, f * k + add, n12, { b: (bk * k + add) / (f * k + add), p: 0.9, wr: isTop ? 0.008 : 0.004 }), w: tw(y), col };
  });
  b.loft(torsoRings, { capA: true, capB: false });
  // front zip for jackets: thin strip hugging the front centre line
  if ((top === 'jacket' || top === 'puffer' || top === 'parka' || top === 'denim' || d.zip) && !d.noZip && !lo) {
    const zc = lin(d.zipCol ?? new THREE.Color(d.top).multiplyScalar(0.55).getHex()), y1 = 1.43, y0 = longCoat ? hem : hem;
    const zy = []; for (let y = y0; y < y1; y += 0.04) zy.push(y); zy.push(y1);
    const zp = zy.map(y => { let [rx, f] = tAt(y); const k = 1 + belly(y) * 0.6; let add = bulk; if (y < 1.0) f = Math.max(f, 0.1 + (1.0 - y) * 0.12); if (y > 1.43) add *= 0.6; return [0, y, -0.005 + f * k + add + 0.002]; });
    b.loft(sweepRings(zp, () => [0.006, 0.004], 4, (t) => tw(zp[Math.round(t * (zp.length - 1))][1]), zc), { capA: true, capB: true });
  }
  // waistband / belt hint
  if (!longCoat && hem > 1.0 && d.belt) b.loft([0.995, 1.015].map(y => { const [rx, f, bk] = tAt(y); return { pts: hring(0, y, -0.005, rx + 0.008, f + 0.008, n12, { b: (bk + 0.008) / (f + 0.008), p: 0.9 }), w: tw(y), col: lin(d.belt) }; }));

  // coat skirt / dress (per-vertex blend to thighs)
  if (longCoat || d.skirt) {
    const y0 = longCoat ? 0.9 : 1.0, y1 = longCoat ? hem : d.skirtHem, col = longCoat ? C.top : lin(d.skirt);
    const flare = longCoat ? 0.035 : 0.07, rows = 5, rs = [];
    for (let i = 0; i <= rows; i++) {
      const t = i / rows, y = y0 + (y1 - y0) * t, [rx, f, bk] = tAt(Math.max(0.95, y)), ex = (longCoat ? bulk : 0.012) + flare * t * t + 0.02 * t;
      rs.push({ pts: hring(0, y, -0.005, Math.max(rx, 0.17) + ex, f + ex, n12, { b: (bk + ex) / (f + ex), p: 0.95 }), col, w: (p) => { const s = p[0] > 0 ? 'thighL' : 'thighR', k = t * 0.75 * Math.min(1, Math.abs(p[0]) / 0.12) * (0.5 + 0.5 * Math.abs(p[2]) / 0.15); return [[BI.hips, 1 - k], [BI[s], k]]; } });
    }
    b.loft(rs, { capA: false, capB: false });
    // inner lining so the open bottom reads dark from below
    const inner = rs.map(r => ({ ...r, pts: r.pts.map(p => [p[0] * 0.97, p[1], p[2] * 0.97 - 0.0002]), col: lin(new THREE.Color(longCoat ? d.top : d.skirt).multiplyScalar(0.45).getHex()) })).reverse();
    b.loft(inner, { capA: false, capB: false });
  }

  // ---------- neck
  const neckCol = d.turtle ? C.top : C.skin;
  b.loft([[1.455, 0.058], [1.52, 0.054], [1.6, 0.05]].map(([y, r], i) => ({ pts: hring(0, y, -0.012, r + (d.turtle ? 0.012 : 0), r * 0.95 + (d.turtle ? 0.012 : 0), n8), w: i === 0 ? w2('chest', 'neck', 0.5) : i === 1 ? w1('neck') : w2('neck', 'head', 0.6), col: neckCol })), { capA: false, capB: false });

  // ---------- head
  const hs = (d.headS || 1) * 1.07, HC = [0, 1.665, 0.008];
  const headRings = HEAD.map(([dy, rx, f, bk], i) => ({ pts: hring(HC[0], HC[1] + dy * hs, HC[2], rx * hs * (dy < -0.04 ? (d.jaw || 1) : 1), f * hs, n12, { b: bk / f, p: 0.88 }), w: i === 0 ? w2('neck', 'head', 0.7) : w1('head'), col: C.skin }));
  b.loft(headRings, { capA: true, capB: true });
  const H = (x, y, z) => new THREE.Matrix4().makeTranslation(HC[0] + x, HC[1] + y * hs, HC[2] + z);
  const HW = w1('head');
  // nose, ears, eyes, brows, mouth
  { const g = new THREE.ConeGeometry(0.017 * hs, 0.05 * hs, 4); g.rotateY(Math.PI / 4); g.rotateX(Math.PI * 0.62); g.scale(1, 1, 0.8); b.geo(g, C.skin, HW, H(0, -0.012, 0.098 * hs)); }
  for (const s of [1, -1]) {
    const e = new THREE.CylinderGeometry(0.026 * hs, 0.022 * hs, 0.014, 6); e.rotateZ(Math.PI / 2); e.scale(1, 1.35, 0.85); b.geo(e, C.skin, HW, H(s * 0.082 * hs, -0.012, -0.004));
    if (!d.noFace && !lo) {
      b.geo(new THREE.BoxGeometry(0.017 * hs, 0.012 * hs, 0.01), C.eye, HW, H(s * 0.034 * hs, 0.004, 0.089 * hs));
      const br = new THREE.BoxGeometry(0.03 * hs, 0.008 * hs, 0.01); br.rotateZ(s * -0.12); b.geo(br, C.brow, HW, H(s * 0.035 * hs, 0.027, 0.09 * hs));
    }
  }
  if (!d.noFace && !lo) b.geo(new THREE.BoxGeometry(0.034 * hs, 0.007 * hs, 0.012), C.lip, HW, H(0, -0.052, 0.088 * hs));
  if (d.glasses && !lo) {
    const gc = lin(d.glasses);
    for (const s of [1, -1]) { const fr = new THREE.TorusGeometry(0.019 * hs, 0.004, 3, 8); fr.scale(1.15, 0.85, 1); b.geo(fr, gc, HW, H(s * 0.035 * hs, 0.004, 0.101 * hs)); b.geo(new THREE.BoxGeometry(0.004, 0.004, 0.09), gc, HW, H(s * 0.072 * hs, 0.008, 0.055)); }
    b.geo(new THREE.BoxGeometry(0.03, 0.004, 0.004), gc, HW, H(0, 0.01, 0.104 * hs));
  }

  // ---------- hair (shell over the head profile with a hairline)
  const hairStyle = d.hairStyle;
  const hidden = -0.018;
  const shell = (lo, line, thick, jitter, col, top = 0.112, maxDy = 1) => {
    const R = rng((d.seed || 1) * 7 + 3), rows = [];
    const dys = HEAD.map(h => h[0]).filter(y => y >= lo && y <= maxDy); if (dys[0] > lo) dys.unshift(lo);
    for (const dy of dys) {
      const [rx, f, bk] = headAt(dy), jit = []; for (let k = 0; k < n12; k++) jit.push(R() * jitter);
      const last = dy >= top - 0.001;
      rows.push({ pts: hring(HC[0], HC[1] + dy * hs + (last ? thick * 0.7 : 0), HC[2], rx * hs, f * hs, n12, { b: bk / f, p: 0.88, off: (a, k) => { const fr = Math.sin(a); return dy >= line(fr, Math.cos(a)) ? thick + jit[k] : hidden; } }), w: HW, col });
    }
    b.loft(rows, { capA: false, capB: maxDy > 0.11 });
  };
  const hl = { // hairline functions: fr = frontness (1 front, -1 back), sd = side (+1 left)
    short: (fr) => fr > 0 ? 0.022 + 0.038 * fr ** 1.4 : 0.022 + 0.1 * fr,
    messy: (fr) => fr > 0 ? 0.02 + 0.028 * fr ** 1.2 : 0.02 + 0.1 * fr,
    buzz: (fr) => fr > 0 ? 0.03 + 0.035 * fr ** 1.4 : 0.03 + 0.1 * fr,
    long: (fr) => fr > 0.55 ? 0.035 + 0.04 * (fr - 0.55) : fr > 0 ? -0.06 + 0.17 * fr : -0.1,
    bob: (fr) => fr > 0.55 ? 0.03 + 0.03 * (fr - 0.55) : fr > 0 ? -0.07 + 0.18 * fr : -0.1,
    bald: (fr) => fr > 0 ? 0.2 : -0.02 + 0.05 * fr,
  };
  if (d.hat === 'beanie' || d.hat === 'helmet') { if (hairStyle !== 'bald') shell(-0.075, hl.short, 0.006, 0, C.hair, 0.2, 0.035); }
  else {
    if (hairStyle === 'long' || hairStyle === 'ponytail' || hairStyle === 'bun') shell(-0.1, hairStyle === 'long' ? hl.long : hl.short, 0.012, 0.006, C.hair);
    else if (hairStyle === 'bob') shell(-0.1, hl.bob, 0.016, 0.008, C.hair);
    else if (hairStyle === 'messy' || hairStyle === 'curly') shell(-0.075, hl.messy, hairStyle === 'curly' ? 0.024 : 0.016, hairStyle === 'curly' ? 0.02 : 0.012, C.hair);
    else if (hairStyle === 'buzz') shell(-0.07, hl.buzz, 0.004, 0.002, C.hair);
    else if (hairStyle === 'bald') shell(-0.07, hl.bald, 0.003, 0, C.hair, 0.09);
    else shell(-0.075, hl.short, 0.012, 0.006, C.hair);
  }
  if (!d.hat && (hairStyle === 'messy' || hairStyle === 'curly' || hairStyle === 'short')) { // chunky tufts on top / fringe
    const R = rng((d.seed || 1) * 13 + 5), m = hairStyle === 'messy' ? 9 : hairStyle === 'curly' ? 12 : 4;
    for (let i = 0; i < m; i++) {
      const a = R() * TAU, up = 0.35 + R() * 0.6, fr = Math.sin(a);
      const [rx, f, bk] = headAt(0.05 + up * 0.05), r = (fr > 0 ? f : bk) * hs;
      const p = [Math.cos(a) * rx * hs * (1 - up * 0.4), 0.055 * hs + up * 0.05 * hs, Math.sin(a) * r * (1 - up * 0.35) + 0.008];
      const g = new THREE.ConeGeometry(0.032 + R() * 0.012, 0.04 + R() * 0.02, 4);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(p[0], p[1] + 0.06, p[2] + (fr > 0.3 ? 0.06 : -0.01)).normalize());
      g.applyQuaternion(q); b.geo(g, C.hair, HW, H(p[0], p[1] / hs, p[2]));
    }
    if (hairStyle !== 'curly' && !lo) { // fringe: a row of chunky locks falling forward over the hairline
      const sweep = (d.seed % 2 ? 1 : -1) * 0.35;
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.028 * hs, [rx, f] = headAt(0.07), z = f * hs * Math.sqrt(Math.max(0, 1 - (x / (rx * hs)) ** 2)) - 0.004;
        const g = new THREE.ConeGeometry(0.024, 0.075 + R() * 0.02, 4); g.translate(0, 0.035, 0);
        g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(x * 4 + sweep, -0.55, 0.75).normalize()));
        b.geo(g, C.hair, HW, H(x, 0.085 - Math.abs(i) * 0.006, z - 0.01));
      }
    }
  }
  if ((!d.hat || d.hat === 'beanie') && (hairStyle === 'long' || hairStyle === 'bob')) { // curtain down the back + side locks
    const lenY = hairStyle === 'long' ? 1.36 : 1.56, rows = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4, y = 1.69 - (1.69 - lenY) * t, w = (0.085 + 0.02 * t) * hs, z = -0.06 - 0.035 * Math.sin(t * 2.2) - 0.012 * t;
      rows.push({ pts: hring(0, y, HC[2] + z, w, 0.04 * (1 - t * 0.5), n10, { p: 0.7, f: 1.2, b: 0.9 }), w: y > 1.5 ? HW : w2('head', 'chest', smooth(1.55, 1.42, y)), col: C.hair });
    }
    b.loft(rows, { capA: false, capB: true });
    for (const s of [1, -1]) { const g = new THREE.BoxGeometry(0.03, hairStyle === 'long' ? 0.2 : 0.12, 0.07); b.geo(g, C.hair, HW, H(s * 0.082 * hs, hairStyle === 'long' ? -0.09 : -0.05, -0.005)); }
  }
  if (!d.hat && hairStyle === 'ponytail') {
    const path = catmull([[0, 1.73, -0.085], [0, 1.69, -0.14], [0, 1.6, -0.15], [0, 1.5, -0.13]], 3);
    b.loft(sweepRings(path, (s) => [0.035 * (1 - s * 0.6) + 0.01, 0.03 * (1 - s * 0.6) + 0.008], n8, (s) => s < 0.15 ? HW : w1('tail'), C.hair), { capA: true, capB: true });
    b.geo(new THREE.TorusGeometry(0.022, 0.008, 4, 8), lin(d.hairTie || 0x222222), HW, new THREE.Matrix4().makeTranslation(0, 1.715, -0.105).multiply(new THREE.Matrix4().makeRotationX(0.9)));
  }
  if (!d.hat && hairStyle === 'bun') b.geo(new THREE.IcosahedronGeometry(0.05, 0), C.hair, HW, H(0, 0.105, -0.06));
  if (d.beard) shell(-0.1, (fr, sd) => (fr > 0.2 ? (fr > 0.75 ? -0.035 : 0.002) : 0.3), 0.009, 0.004, C.hair, 0.0);
  // hats
  if (d.hat === 'beanie' || d.hat === 'helmet') {
    const isH = d.hat === 'helmet', col = isH ? C.helmet : C.hat, rows = [];
    const prof = isH ? [[-0.0, 1.2], [0.03, 1.22], [0.07, 1.2], [0.1, 1.16], [0.125, 0.95], [0.142, 0.5], [0.15, 0.0]] : [[0.0, 1.14], [0.035, 1.15], [0.04, 1.12], [0.08, 1.13], [0.1, 1.14], [0.118, 1.02], [0.132, 0.58], [0.14, 0]];
    for (const [dy, s] of prof) { const [rx, f, bk] = headAt(Math.min(dy, 0.1)); rows.push({ pts: hring(0, HC[1] + dy * hs, HC[2] - 0.005, Math.max(rx, 0.04) * s * hs + 0.004, Math.max(f, 0.04) * s * hs + 0.004, n12, { b: Math.max(bk, 0.04) / Math.max(f, 0.04), p: isH ? 0.8 : 0.9, dy: (a) => Math.max(0, Math.sin(a)) * (isH ? 0.018 : 0.022) * Math.max(0, 1 - Math.max(0, dy - 0.08) * 20) }), w: HW, col }); }
    b.loft(rows, { capA: false, capB: true });
    if (!isH && d.pompom) b.geo(new THREE.IcosahedronGeometry(0.04, 1), lin(d.pompom), HW, H(0, 0.16, -0.01));
    if (isH) b.geo(new THREE.BoxGeometry(0.16, 0.012, 0.05), col, HW, H(0, 0.06, 0.1));
    // hair peeking out under the hat at the back

  }
  if (d.hat === 'cap') {
    const rows = []; for (const [dy, s] of [[0.03, 1.1], [0.07, 1.08], [0.1, 0.92], [0.118, 0.5], [0.122, 0]]) { const [rx, f, bk] = headAt(dy); rows.push({ pts: hring(0, HC[1] + dy * hs, HC[2], rx * s * hs + 0.004, f * s * hs + 0.004, n12, { b: bk / f }), w: HW, col: C.hat }); }
    b.loft(rows, { capA: false, capB: true });
    const br = new THREE.BoxGeometry(0.15, 0.01, 0.09); br.rotateX(-0.12); b.geo(br, C.hat, HW, H(0, 0.04, 0.13 * hs));
  }

  // ---------- arms + hands
  const sleeveK = top === 'puffer' ? 1.42 : top === 'parka' ? 1.32 : top === 'coat' ? 1.2 : top === 'running' || top === 'shirt' ? 1.0 : 1.1;
  const short = d.shortSleeve;
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', ua = 'uArm' + L, fa = 'fArm' + L, hd = 'hand' + L;
    const sx = s * sh, ex = s * (sh + 0.02), wx = s * (sh + 0.032);
    const cx = (y) => y > 1.155 ? sx + (ex - sx) * (1.435 - y) / 0.28 : ex + (wx - ex) * (1.155 - y) / 0.25;
    const cz = (y) => y > 1.155 ? -0.015 - 0.01 * (1.435 - y) / 0.28 : -0.025 + 0.017 * (1.155 - y) / 0.25;
    const A = [ // y, r, weights
      [1.47, 0.042, w2('chest', ua, 0.25)], [1.445, 0.058, w2('chest', ua, 0.6)], [1.4, 0.063, w1(ua)], [1.3, 0.061, w1(ua)], [1.22, 0.056, w2(ua, fa, 0.15)],
      [1.17, 0.053, w2(ua, fa, 0.45)], [1.135, 0.051, w2(ua, fa, 0.8)], [1.08, 0.05, w1(fa)], [0.99, 0.045, w1(fa)], [0.93, 0.043, w1(fa)],
    ];
    const rows = [];
    for (const [y, r, w] of A) {
      const bare = short && y < 1.28, quilt = (top === 'puffer' || top === 'parka') && Math.round(y * 100) % 2 === 1 ? 0.95 : 1;
      const rr = bare ? r * 0.78 : r * sleeveK * quilt * (1 + (G - 1) * 0.5);
      rows.push({ pts: hring(cx(y), y, cz(y), rr, rr * 1.08, n8, { wr: bare ? 0 : 0.012, rot: 0.2 }), w, col: bare ? C.skin : C.top });
    }
    if (short) { const y = 1.28; rows.splice(4, 0, { pts: hring(cx(y), y, cz(y), 0.061 * sleeveK + 0.004, 0.066 * sleeveK, n8), w: w1(ua), col: C.top }, { pts: hring(cx(y - 0.001), y - 0.001, cz(y), 0.05, 0.053, n8), w: w1(ua), col: C.skin }); }
    else { const y = 0.905, r = 0.047 * sleeveK; rows.push({ pts: hring(cx(y), y, cz(y), r, r * 1.08, n8), w: w2(fa, hd, 0.15), col: C.cuff || C.top }); rows.push({ pts: hring(cx(y - 0.001), y - 0.001, cz(y), 0.03, 0.033, n8), w: w2(fa, hd, 0.3), col: C.skin }); }
    b.loft(rows, { capA: true, capB: false });
    // hand (mitten + thumb), palm faces the thigh
    const hc = C.glove || C.skin, hx = wx;
    const HR = [[0.905, 0.028, 0.032, w2(fa, hd, 0.5)], [0.88, 0.021, 0.037, w1(hd)], [0.845, 0.024, 0.046, w1(hd)], [0.805, 0.021, 0.044, w1(hd)], [0.775, 0.015, 0.035, w1(hd)], [0.758, 0.006, 0.018, w1(hd)]];
    b.loft(HR.map(([y, rx, rz, w]) => ({ pts: hring(hx, y, -0.006 + (0.905 - y) * 0.06, rx, rz, n8, { p: 0.85 }), w, col: hc })), { capA: false, capB: true });
    if (!lo) b.loft(sweepRings([[hx - s * 0.006, 0.874, 0.022], [hx - s * 0.009, 0.85, 0.036], [hx - s * 0.008, 0.83, 0.04]], (t) => [0.012 - t * 0.003, 0.013 - t * 0.003], 6, w1(hd), hc), { capA: false, capB: true });
  }

  // ---------- legs
  const lw = d.legW || 1, flareB = d.legFlare || 0;
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', th = 'thigh' + L, sn = 'shin' + L, ft = 'foot' + L, x0 = s * 0.093;
    const LR = [ // y, rx, rz, w
      [0.97, 0.07, 0.08, w1('hips')], [0.9, 0.09, 0.098, w2('hips', th, 0.6)], [0.8, 0.086, 0.092, w1(th)], [0.66, 0.072, 0.077, w1(th)],
      [0.56, 0.062, 0.066, w2(th, sn, 0.2)], [0.5, 0.059, 0.062, w2(th, sn, 0.5)], [0.44, 0.058, 0.062, w2(th, sn, 0.85)], [0.34, 0.058, 0.063, w1(sn)],
      [0.22, 0.05, 0.053, w1(sn)], [0.135, 0.048, 0.051, w1(sn)],
    ];
    const tights = d.skirt ? lin(d.tights ?? 0x1b1b1f) : null, rows = [];
    for (const [y, rx, rz, w] of LR) {
      const t = (1 - y) / 0.87, g = (1 + (G - 1) * (y > 0.6 ? 0.9 : 0.4)) * (fem && y > 0.75 ? 1.06 : 1);
      const k = d.skirt ? 0.82 : lw * (1 + flareB * t * t) * g, cuffK = d.jogger && y < 0.2 ? 0.86 : 1;
      rows.push({ pts: hring(x0 + s * 0.006 * t, y, 0.004 + (y < 0.45 && y > 0.2 ? -0.006 : 0), rx * k * cuffK, rz * k * cuffK, n8, { p: 0.95, wr: tights ? 0.002 : 0.01, rot: s * 0.15 }), w, col: tights || C.legs });
    }
    if (d.shorts) { for (let i = 4; i < rows.length; i++) rows[i].col = C.skin; }
    b.loft(rows, { capA: false, capB: true });
    if (!d.skirt && !d.shorts && !d.jogger && d.boots !== true) { const y = 0.13, r = 0.05 * lw * (1 + flareB); b.loft([y, 0.1].map((yy, i) => ({ pts: hring(x0 + s * 0.006, yy, 0.004, r * (1.04 + i * 0.02), r * (1.08 + i * 0.02), n8), w: w1(sn), col: C.legs })), { capA: true, capB: true }); }
    // shoe
    const shoe = d.shoeType, fx = x0 + s * 0.008, boot = shoe === 'boot';
    const SP = [[-0.09, 0.037, 0.07], [-0.07, 0.044, 0.088], [-0.01, 0.049, 0.092], [0.05, 0.051, 0.072], [0.11, 0.049, 0.058], [0.16, 0.042, 0.046], [0.185, 0.03, 0.036], [0.193, 0.012, 0.024]];
    const sole = (shoe === 'boot' ? 0.03 : 0.026), wF = (z) => z < -0.04 ? w2(sn, ft, 0.7) : w1(ft);
    b.loft(SP.map(([z, rx, h]) => ({ pts: ring([fx, sole + (h - sole) / 2 + 0.004, z - 0.01], [0, (h - sole) / 2 + 0.004, 0], [rx, 0, 0], n8, { p: 0.62 }), w: wF(z), col: C.shoe })), { capA: true, capB: true });
    b.loft(SP.map(([z, rx]) => ({ pts: ring([fx, sole / 2, z - 0.01], [0, sole / 2, 0], [rx + 0.005, 0, 0], n8, { p: 0.45 }), w: wF(z), col: C.sole })), { capA: true, capB: true });
    if (boot) b.loft([0.07, 0.17, 0.2].map((y, i) => ({ pts: hring(fx, y, -0.035, 0.056, 0.062, n8), w: i ? w1(sn) : w2(sn, ft, 0.5), col: C.shoe })), { capA: false, capB: false });
    if (shoe === 'sneaker' && d.stripe) { const g = new THREE.BoxGeometry(0.006, 0.022, 0.07); g.rotateX(0.35); b.geo(g, lin(d.stripe), w1(ft), new THREE.Matrix4().makeTranslation(fx + s * 0.05, 0.05, 0.03)); }
  }

  // ---------- hood (down, bunched behind the neck)
  if (d.hood) {
    const hc = C.hood || C.top, path = [];
    for (let i = 0; i <= 12; i++) { const a = 0.12 + (Math.PI - 0.24) * i / 12, ang = Math.PI + a; const back = Math.sin(a); path.push([Math.cos(ang) * -0.095 * (1 + 0.15 * back), 1.465 + 0.035 * back, -0.012 + Math.sin(ang) * 0.095 * (1 + 0.25 * back)]); }
    b.loft(sweepRings(path, (s) => { const k = Math.sin(s * Math.PI); return [0.026 + 0.034 * k, 0.03 + 0.02 * k]; }, n8, w2('chest', 'neck', 0.15), hc), { capA: true, capB: true });
    // the hood's body lying on the upper back
    const rows = [];
    const hk = d.bigHood ? 1.25 : 1; for (let i = 0; i <= 5; i++) { const t = i / 5, y = 1.52 - 0.2 * hk * t; rows.push({ pts: hring(0, y, -0.115 - 0.025 * hk * Math.sin(t * 3), (0.115 - 0.06 * t * t) * hk, 0.05 * hk * (1 - 0.6 * t), n8, { p: 0.8, wr: 0.01 }), w: w1('chest'), col: i === 0 && d.hoodLining ? lin(d.hoodLining) : hc }); }
    b.loft(rows, { capA: true, capB: true });
    if (d.strings && !lo) for (const s of [1, -1]) b.geo(new THREE.CylinderGeometry(0.004, 0.004, 0.13, 4), lin(d.strings), w1('chest'), new THREE.Matrix4().makeTranslation(s * 0.04, 1.36, 0.118));
  }
  // collar for coats / jackets
  if ((top === 'coat' || top === 'jacket' || top === 'denim' || top === 'parka') && !d.hood && !d.scarf) {
    const path = []; for (let i = 0; i <= 10; i++) { const a = -0.5 + (Math.PI + 1.0) * i / 10, ang = Math.PI + a; path.push([Math.cos(ang) * -0.085, 1.47 + 0.02 * Math.sin(a), -0.012 + Math.sin(ang) * 0.085]); }
    b.loft(sweepRings(path, () => [0.012, 0.035], 6, w2('chest', 'neck', 0.3), C.top2 || C.top), { capA: true, capB: true });
  }
  // scarf
  if (d.scarf) {
    const path = []; for (let i = 0; i <= 14; i++) { const ang = TAU * i / 14; path.push([Math.cos(ang) * 0.072, 1.48 + 0.01 * Math.sin(ang), -0.012 + Math.sin(ang) * 0.075]); }
    b.loft(sweepRings(path, () => [0.036, 0.03], 6, w2('chest', 'neck', 0.45), C.scarf), { capA: false, capB: false });
    const tail = catmull([[0.035, 1.46, 0.08], [0.05, 1.38, 0.125], [0.055, 1.22, 0.135]], 3);
    b.loft(sweepRings(tail, () => [0.032, 0.012], 6, w1('chest'), C.scarf), { capA: true, capB: true });
  }

  // ---------- bags
  const bodyBack = (y) => { const [rx, f, bk] = tAt(y); return -(bk + bulk) - 0.005; };
  if (d.bag === 'backpack' || d.bag === 'kanken') {
    const kk = d.bag === 'kanken', rows = [], wB = (y) => y > 1.22 ? w1('chest') : w2('spine', 'chest', 0.6);
    const bs = d.bagScale || 1, zc = bodyBack(1.26) - 0.065 * bs, H1 = (kk ? 1.44 : 1.46) - (1 - bs) * 0.12, H0 = H1 - (kk ? 0.38 : 0.38) * bs, wd = (kk ? 0.14 : 0.15) * (0.6 + 0.4 * bs), dp = (kk ? 0.055 : 0.07) * bs;
    for (const [t, sw, sd] of [[0, 0.93, 0.85], [0.06, 1, 1], [0.8, 1, 1], [0.92, 0.94, 0.9], [0.98, 0.75, 0.75], [1, 0.4, 0.5]]) { const y = H0 + (H1 - H0) * t; rows.push({ pts: hring(0, y, zc - 0.012 * t, wd * sw, dp * sd, n12, { p: 0.55 }), w: wB(y), col: C.bag }); }
    b.loft(rows, { capA: true, capB: true });
    // front pocket + logo patch
    b.loft([0, 0.5, 1].map((t) => { const y = H0 + 0.03 + 0.14 * t; return { pts: ring([0, y, zc - dp - 0.012], [wd * 0.78, 0, 0], [0, 0, 0.022], n8, { p: 0.5 }), w: wB(y), col: C.bag2 || C.bag }; }), { capA: true, capB: true });
    if (kk) { b.geo(new THREE.CylinderGeometry(0.018, 0.018, 0.006, 8).rotateX(Math.PI / 2), lin(0xd23a2a), wB(1.3), new THREE.Matrix4().makeTranslation(0, H0 + 0.2, zc - dp - 0.003)); }
    for (const s of [1, -1]) {
      const p = catmull([[s * 0.08, H1 - 0.015, zc + dp * 0.4], [s * 0.1, 1.5, -0.03], [s * 0.115, 1.44, 0.1], [s * 0.125, 1.3, 0.128], [s * 0.15, 1.18, 0.085], [s * 0.15, H0 + 0.03, zc + dp * 0.3]], 3);
      b.loft(sweepRings(p, () => [0.02, 0.007], 4, (t) => t < 0.2 ? w1('chest') : t > 0.85 ? w2('spine', 'chest', 0.6) : w1('chest'), C.bag2 || C.bag), { capA: true, capB: true });
    }
  }
  if (d.bag === 'tote') {
    const bw = w1('bag'), bx = 0.215 + bulk;
    b.loft([0, 1].map(t => { const y = 1.12 - 0.36 * t; return { pts: ring([bx, y, 0.0], [0.03, 0, 0], [0, 0, 0.16 + 0.01 * t], n8, { p: 0.35 }), w: bw, col: C.bag }; }), { capA: true, capB: true });
    for (const z of [0.1, -0.1]) b.loft(sweepRings(catmull([[bx - 0.005, 1.11, z], [0.19 + bulk, 1.3, z * 0.6], [0.13, 1.49, z * 0.15]], 3), () => [0.012, 0.004], 4, bw, C.bag2 || C.bag), { capA: true, capB: true });
  }
  if (d.bag === 'sling') {
    const p = catmull([[0.12, 1.49, -0.02], [0.02, 1.36, 0.125], [-0.1, 1.15, 0.12], [-0.16, 1.03, 0.03]], 4);
    b.loft(sweepRings(p, () => [0.016, 0.005], 4, (t) => t < 0.7 ? w1('chest') : w1('spine'), C.bag2 || C.bag), { capA: true, capB: true });
    b.loft([0, 1].map(t => ({ pts: ring([-0.15 - 0.02 * t, 1.08 - 0.13 * t, 0.06], [0, 0, 0.1], [0.04, 0, 0], n8, { p: 0.5 }), w: w1('spine'), col: C.bag })), { capA: true, capB: true });
  }

  // ---------- held props (attached to hands; animation decides when they are raised)
  if (d.phone) b.geo(new THREE.BoxGeometry(0.009, 0.075, 0.145), lin(0x15161a), w1('handR'), new THREE.Matrix4().makeTranslation(-(sh + 0.032) + 0.022, 0.82, 0.02));
  if (d.cup) { const g = new THREE.CylinderGeometry(0.036, 0.03, 0.11, 7); g.rotateX(Math.PI / 2); b.geo(g, lin(d.cup), w1('handL'), new THREE.Matrix4().makeTranslation(sh + 0.032 - 0.035, 0.83, 0.03)); const l = new THREE.CylinderGeometry(0.038, 0.038, 0.012, 7); l.rotateX(Math.PI / 2); b.geo(l, lin(0xf2efe8), w1('handL'), new THREE.Matrix4().makeTranslation(sh + 0.032 - 0.035, 0.83, 0.088)); }
  if (d.book) b.geo(new THREE.BoxGeometry(0.03, 0.2, 0.15), lin(d.book), w1('handR'), new THREE.Matrix4().makeTranslation(-(sh + 0.032) + 0.03, 0.82, 0.04));

  return b.build();
}

// ------------------------------------------------------------------ materials
let _skinMat = null, _propMat = null;
export function skinMaterial() { return _skinMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.86, metalness: 0.0 }); }
export function propMaterial() { return _propMat ||= new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.55, metalness: 0.25 }); }

// ------------------------------------------------------------------ rig
export function makeRig(d, opts = {}) {
  const geo = buildCharacterGeometry(d), rest = restTable(d), bones = [], restPos = [];
  const worldRest = {};
  for (const name of BONES) {
    const [par, x, y, z] = rest[name], bone = new THREE.Bone(); bone.name = name; worldRest[name] = [x, y, z];
    if (par) { const p = worldRest[par]; bone.position.set(x - p[0], y - p[1], z - p[2]); bones[BI[par]].add(bone); }
    else bone.position.set(x, y, z);
    bones.push(bone); restPos.push(bone.position.clone());
  }
  const mesh = new THREE.SkinnedMesh(geo, skinMaterial());
  const geoLo = opts.lod ? buildCharacterGeometry({ ...d, lod: true }) : null;
  mesh.add(bones[0]); bones[0].updateMatrixWorld(true);
  mesh.bind(new THREE.Skeleton(bones), new THREE.Matrix4());
  mesh.castShadow = true; mesh.receiveShadow = true;
  mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
  const group = new THREE.Group(); group.add(mesh);
  const s = d.height || 1; mesh.scale.setScalar(s);
  return { group, mesh, bones, restPos, d, scale: s, rot: new Float32Array(NB * 3), hip: new THREE.Vector3(), seed: (d.seed || 1) % 1000, geoHi: geo, geoLo, far: false };
}

// swap to the low-poly geometry for distant people (same skeleton / skin indices)
export function setFar(rig, far) { if (!rig.geoLo || far === rig.far) return; rig.far = far; rig.mesh.geometry = far ? rig.geoLo : rig.geoHi; }

// ------------------------------------------------------------------ animation
const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _v = new THREE.Vector3(), _v2 = new THREE.Vector3(), _v3 = new THREE.Vector3(), _v4 = new THREE.Vector3(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const bump = (x, c, w) => { const d = wrap(x - c) / w; return Math.exp(-d * d); };
const L1 = 0.42, L2 = 0.415; // thigh, shin
// sagittal 2-bone IK: hip -> ankle vector (dz forward, dy up, in hip-parent space). returns [thigh, knee]
function legIK(dz, dy) {
  const D = Math.min(L1 + L2 - 0.002, Math.max(0.1, Math.hypot(dz, dy)));
  const a = Math.atan2(-dz, -dy), beta = Math.acos(Math.min(1, (L1 * L1 + D * D - L2 * L2) / (2 * L1 * D))), gam = Math.acos(Math.min(1, (L1 * L1 + L2 * L2 - D * D) / (2 * L1 * L2)));
  return [a - beta, Math.PI - gam];
}
const noise = (t, s) => Math.sin(t * 1.0 + s) * 0.5 + Math.sin(t * 2.3 + s * 1.7) * 0.3 + Math.sin(t * 4.1 + s * 3.1) * 0.2;

// P: { t, phase, move (0..1), run (0..1), stride, air, vy, land, lean, mode, pedal, phone, cup, talk, lookYaw, lookPitch, leash, armL/armR overrides }
export function poseRig(rig, P) {
  const r = rig.rot, d = rig.d; r.fill(0);
  const hp = rig.hip.set(0, 0.95, 0), set = (b, x, y, z) => { const i = BI[b] * 3; r[i] += x; r[i + 1] += y; r[i + 2] += z; };
  const t = P.t, sd = rig.seed, abd = 0.07 + (d.armAbd || 0);
  const mode = P.mode || 'loco';
  if (mode === 'loco') {
    const w = P.move, run = P.run, ph = P.phase, iw = 1 - w, st = P.stride ?? 1;
    // ---- idle
    if (iw > 0.001) {
      const br = Math.sin(t * 1.7 + sd), sway = noise(t * 0.25, sd), shift = Math.sin(t * 0.31 + sd * 2);
      hp.x += 0.016 * shift * iw; hp.y += (-0.006 - 0.004 * Math.max(0, shift)) * iw;
      set('hips', 0, 0.04 * sway * iw, -0.035 * shift * iw);
      set('spine', -0.01 * br * iw + (d.slouch || 0) * 0.5 * iw, 0, 0.02 * shift * iw); set('chest', -0.02 * br * iw + (d.slouch || 0) * iw, -0.03 * sway * iw, 0.015 * shift * iw);
      set('neck', 0, 0, -0.02 * shift * iw);
      for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
        const k = 0.06 + 0.1 * Math.max(0, -s * shift);
        set('thigh' + L, -k * 0.5 * iw, 0, (0.035 * shift + s * 0.02) * iw); set('shin' + L, k * iw, 0, 0); set('foot' + L, -k * 0.5 * iw, s * 0.12 * iw, -0.035 * shift * iw);
        set('uArm' + L, (0.03 + 0.02 * br) * iw, 0, s * (abd + 0.02 * br) * iw); set('fArm' + L, -0.16 * iw, s * 0.2 * iw, 0); set('hand' + L, 0, s * 0.15 * iw, s * 0.08 * iw);
      }
    }
    // ---- walk / run
    if (w > 0.001) {
      const s = Math.sin(ph), c2 = Math.cos(2 * ph), wr = 1 - run, lean = 0.05 * wr + 0.2 * run + (d.slouch || 0) * 0.5;
      hp.y += w * (wr * (0.022 * c2 - 0.012) + run * (-0.045 * c2 - 0.06));
      set('hips', -0.04 * run * w, -0.13 * s * w * (wr + 0.6 * run), 0.035 * Math.sin(2 * ph) * w * wr);
      set('spine', lean * 0.5 * w, 0.07 * s * w, 0); set('chest', lean * 0.5 * w + 0.03 * run * c2 * w, 0.13 * s * w, -0.02 * Math.sin(2 * ph) * w);
      set('neck', -lean * 0.35 * w, -0.06 * s * w, 0); set('head', -lean * 0.3 * w, -0.05 * s * w, 0);
      for (const [sg, L, off] of [[1, 'L', 0], [-1, 'R', Math.PI]]) {
        const p = ph + off, ss = Math.sin(p);
        const thW = -0.42 * st * ss - 0.03, knW = 0.07 + 1.0 * Math.max(0, Math.cos(p + 0.45)) ** 1.6 * Math.min(1.2, st), knS = 0.1 * bump(p, 2.1, 0.5);
        const thR = -0.8 * ss - 0.2, knR = 0.35 + 1.65 * Math.max(0, Math.cos(p + 0.55)) ** 1.2;
        const th = thW * wr + thR * run, kn = (knW + knS) * wr + knR * run;
        const push = 0.5 * bump(p, -1.45, 0.45), strike = -0.18 * bump(p, 1.45, 0.35);
        set('thigh' + L, th * w, 0, sg * 0.02 * w); set('shin' + L, kn * w, 0, 0); set('foot' + L, (-(th + kn) * 0.85 + push + strike) * w, 0, 0);
        const armAmp = (0.36 * st * wr + 0.75 * run) * (L === 'L' ? (d.armSwingL ?? 1) : (d.armSwingR ?? 1));
        set('uArm' + L, (armAmp * ss + 0.04) * w, -0.05 * sg * w, sg * (abd + 0.04 * run) * w);
        set('fArm' + L, (-(0.18 + 0.32 * Math.max(0, -ss) * st) * wr - (1.5 - 0.25 * ss) * run) * w, sg * 0.25 * w, 0);
        set('hand' + L, 0, sg * 0.2 * w, sg * 0.1 * w);
      }
    }
  } else if (mode === 'sit') {
    hp.set(0, 0.585, 0); const br = Math.sin(t * 1.6 + sd);
    set('spine', -0.1 + 0.01 * br, 0, 0); set('chest', 0.06 - 0.02 * br + (d.slouch || 0), 0, 0);
    const cross = P.cross || 0;
    for (const [s, L] of [[1, 'L'], [-1, 'R']]) {
      const cr = (L === 'L' ? cross : 0);
      set('thigh' + L, -1.5 - 0.12 * cr, s * 0.08 + -0.25 * cr, s * (0.12 - 0.3 * cr)); set('shin' + L, 1.5 - 0.35 * cr, 0, 0); set('foot' + L, -0.05 + 0.2 * cr, s * 0.1, 0);
      set('uArm' + L, -0.25, 0, s * (abd + 0.02)); set('fArm' + L, -0.95, s * 0.5, 0); set('hand' + L, 0, s * 0.2, 0);
    }
  }
  // ---- airborne / landing (hero)
  if (P.air > 0.001 && mode === 'loco') {
    const a = P.air, rise = Math.max(0, Math.min(1, (P.vy || 0) / 4 + 0.3)), fall = 1 - rise;
    const sc = (b, x, y, z) => { const i = BI[b] * 3; r[i] = r[i] * (1 - a) + x * a; r[i + 1] = r[i + 1] * (1 - a) + y * a; r[i + 2] = r[i + 2] * (1 - a) + z * a; };
    hp.y += 0.03 * a;
    sc('spine', 0.1 * rise - 0.05 * fall, 0, 0); sc('chest', -0.08 * rise + 0.05 * fall, 0, 0); sc('head', -0.1 * rise + 0.1 * fall, 0, 0);
    sc('thighL', -1.25 * rise - 0.55 * fall, 0, 0.06); sc('shinL', 1.7 * rise + 0.55 * fall, 0, 0); sc('footL', -0.3 * rise, 0, 0);
    sc('thighR', -0.25 * rise - 0.15 * fall, 0, -0.06); sc('shinR', 0.95 * rise + 0.25 * fall, 0, 0); sc('footR', 0.35 * rise + 0.1 * fall, 0, 0);
    sc('uArmL', 0.35 * rise - 0.3 * fall, 0, 0.35 * rise + 0.95 * fall); sc('uArmR', -1.25 * rise - 0.2 * fall, 0, -0.25 * rise - 0.95 * fall);
    sc('fArmL', -0.9 * rise - 0.3 * fall, 0, 0); sc('fArmR', -0.5 * rise - 0.3 * fall, 0, 0); sc('handL', 0, 0, 0.2 * fall); sc('handR', 0, 0, -0.2 * fall);
  }
  if (P.land > 0.001 && mode === 'loco') {
    const k = P.land, drop = 0.17 * k, [th, kn] = legIK(0.02, -(0.92 - drop - 0.085));
    hp.y -= drop; set('spine', 0.25 * k, 0, 0); set('chest', 0.12 * k, 0, 0); set('head', -0.3 * k, 0, 0);
    for (const L of ['L', 'R']) { set('thigh' + L, th * k, 0, 0); set('shin' + L, kn * k, 0, 0); set('foot' + L, -(th + kn) * k, 0, 0); set('uArm' + L, -0.35 * k, 0, (L === 'L' ? 1 : -1) * 0.3 * k); set('fArm' + L, -0.5 * k, 0, 0); }
  }
  // ---- upper-body overlays
  const ov = (b, v, x, y, z) => { const i = BI[b] * 3; r[i] = r[i] * (1 - v) + x * v; r[i + 1] = r[i + 1] * (1 - v) + y * v; r[i + 2] = r[i + 2] * (1 - v) + z * v; };
  if (P.phone > 0.001) {
    const v = P.phone; ov('uArmR', v, -0.22, 0.2, 0.42); ov('fArmR', v, -1.9, -0.25, 0); ov('handR', v, 0.25, -1.3, 0.1);
    if (P.phone2) { ov('uArmL', v, -0.22, -0.2, -0.42); ov('fArmL', v, -1.9, 0.25, 0); ov('handL', v, 0.25, 1.3, -0.1); }
    set('head', 0.38 * v, 0, 0); set('neck', 0.12 * v, 0, 0);
  }
  if (P.cup > 0.001) { const v = P.cup; ov('uArmL', v, -0.12 + 0.03 * Math.sin(P.phase || 0), -0.15, 0.12); ov('fArmL', v, -1.35, 0.25, 0); ov('handL', v, 0.1, 0.2, -0.1); }
  if (P.book > 0.001) { const v = P.book; ov('uArmR', v, -0.4, 0.2, 0.2); ov('fArmR', v, -1.3, -0.6, 0); ov('handR', v, -0.4, -1.2, 0.3); ov('uArmL', v, -0.4, -0.2, -0.15); ov('fArmL', v, -1.3, 0.6, 0); set('head', 0.45 * v, 0, 0); }
  if (P.leash > 0.001) { const v = P.leash; ov('uArmL', v, -0.42 + 0.05 * Math.sin(t * 2), 0, 0.12); ov('fArmL', v, -0.35, 0.2, 0); }
  if (P.talk > 0.001) {
    const v = P.talk, g1 = noise(t * 1.3, sd), g2 = noise(t * 1.1, sd + 4);
    ov('uArmR', v * Math.max(0, g1), -0.3, 0.1, -0.15); ov('fArmR', v * Math.max(0, g1), -1.2 - 0.3 * Math.sin(t * 5), -0.6, 0); ov('handR', v * Math.max(0, g1), 0, -0.8, 0);
    ov('uArmL', v * Math.max(0, g2) * 0.7, -0.25, -0.1, 0.12); ov('fArmL', v * Math.max(0, g2) * 0.7, -1.1 + 0.25 * Math.sin(t * 4), 0.6, 0);
    set('head', 0.08 * Math.sin(t * 3.1 + sd) * v, 0, 0);
  }
  if (P.lookYaw || P.lookPitch) { const y = P.lookYaw || 0, p = P.lookPitch || 0; set('neck', p * 0.4, y * 0.45, 0); set('head', p * 0.6, y * 0.55, 0); set('chest', 0, y * 0.12, 0); }
  if (P.lean) set('root', 0, 0, P.lean);
  // tail / bag secondary motion
  set('tail', 0.15 * Math.sin((P.phase || t) * 2) * (P.move || 0.2), 0.2 * Math.sin((P.phase || t)) * (P.move || 0.1), 0);
  set('bag', 0.12 * Math.sin((P.phase || 0) + 0.6) * (P.move || 0) - 0.05, 0, 0.06 + 0.04 * (P.run || 0));

  // ---- write bones
  const B = rig.bones;
  for (let i = 0; i < NB; i++) { _e.set(r[i * 3], r[i * 3 + 1], r[i * 3 + 2], 'XYZ'); B[i].quaternion.setFromEuler(_e); }
  B[BI.hips].position.copy(hp);
  if (mode === 'bike' || mode === 'scooter') rideIK(rig, P);
}

// ------------------------------------------------------------------ riding (IK onto pedals / deck and handlebars)
function setWorldQuat(bone, qWorld) { bone.parent.getWorldQuaternion(_q2); bone.quaternion.copy(_q2.invert().multiply(qWorld)); bone.updateMatrixWorld(true); }
function ik2(A, Bn, Cn, target, pole) {
  const a = A.getWorldPosition(_v), b = Bn.getWorldPosition(_v2).clone(), c = Cn.getWorldPosition(_v3).clone(); a.copy(a);
  const l1 = a.distanceTo(b), l2 = b.distanceTo(c), dir = target.clone().sub(a), len = dir.length(), dd = Math.min(l1 + l2 - 1e-4, Math.max(1e-3, len)); dir.divideScalar(len || 1);
  const m = pole.clone().sub(a); m.addScaledVector(dir, -m.dot(dir)).normalize();
  const cosA = Math.min(1, Math.max(-1, (l1 * l1 + dd * dd - l2 * l2) / (2 * l1 * dd))), sinA = Math.sqrt(1 - cosA * cosA);
  const e = a.clone().addScaledVector(dir, l1 * cosA).addScaledVector(m, l1 * sinA);
  // rotate A so that (b-a) -> (e-a)
  _q3.setFromUnitVectors(b.clone().sub(a).normalize(), e.clone().sub(a).normalize());
  A.getWorldQuaternion(_q); setWorldQuat(A, _q3.multiply(_q));
  const b2 = Bn.getWorldPosition(new THREE.Vector3()), c2 = Cn.getWorldPosition(new THREE.Vector3());
  _q3.setFromUnitVectors(c2.sub(b2).normalize(), target.clone().sub(b2).normalize());
  Bn.getWorldQuaternion(_q); setWorldQuat(Bn, _q3.multiply(_q));
}
export const BIKE = { saddleY: 0.93, saddleZ: -0.25, bbY: 0.29, bbZ: 0.03, crank: 0.17, gripX: 0.25, gripY: 1.04, gripZ: 0.24 };
function rideIK(rig, P) {
  const B = rig.bones, m = rig.mesh, s = rig.scale, inv = 1 / s; // targets are in vehicle space (group space); mesh is scaled
  const local = (x, y, z) => m.localToWorld(new THREE.Vector3(x * inv, y * inv, z * inv));
  const t = P.t;
  if (P.mode === 'bike') {
    B[BI.hips].position.set(0, (BIKE.saddleY + 0.055) * inv, BIKE.saddleZ * inv);
    const ped = P.pedal || 0;
    _e.set(0.22, 0, 0.03 * Math.sin(ped)); B[BI.hips].quaternion.setFromEuler(_e);
    _e.set(0.12, 0.04 * Math.sin(ped), 0); B[BI.spine].quaternion.setFromEuler(_e);
    _e.set(0.12, 0, 0); B[BI.chest].quaternion.setFromEuler(_e);
    _e.set(-0.12 + (P.lookPitch || 0) * 0.4, (P.lookYaw || 0) * 0.45, 0); B[BI.neck].quaternion.setFromEuler(_e);
    _e.set(-0.2 + (P.lookPitch || 0) * 0.6, (P.lookYaw || 0) * 0.55, 0); B[BI.head].quaternion.setFromEuler(_e);
    m.updateMatrixWorld(true);
    for (const [sg, L, off] of [[1, 'L', 0], [-1, 'R', Math.PI]]) {
      const a = ped + off, px = sg * 0.115, py = BIKE.bbY + Math.sin(a) * BIKE.crank, pz = BIKE.bbZ + Math.cos(a) * BIKE.crank;
      let ax = px * 0.92, ay = py + 0.075, az = pz - 0.075;
      const st = (P.stop || 0) * (sg > 0 ? 1 : 0); // stopped: left foot down on the ground
      if (st > 0) { ax += (0.33 - ax) * st; ay += (0.09 - ay) * st; az += (0.05 - az) * st; }
      const ankle = local(ax, ay, az), pole = local(sg * 0.25, 0.7, 0.8);
      ik2(B[BI['thigh' + L]], B[BI['shin' + L]], B[BI['foot' + L]], ankle, pole);
      const fq = m.getWorldQuaternion(new THREE.Quaternion()).multiply(_q.setFromEuler(_e.set((0.15 + 0.25 * Math.cos(a)) * (1 - st), 0, 0)));
      setWorldQuat(B[BI['foot' + L]], fq);
      const grip = local(sg * BIKE.gripX, BIKE.gripY, BIKE.gripZ), ep = local(sg * 0.5, 1.0, -0.4);
      ik2(B[BI['uArm' + L]], B[BI['fArm' + L]], B[BI['hand' + L]], grip, ep);
      const hq = m.getWorldQuaternion(new THREE.Quaternion()).multiply(_q.setFromEuler(_e.set(-1.45, 0, sg * 0.3)));
      setWorldQuat(B[BI['hand' + L]], hq);
    }
  } else { // e-scooter: stand on the deck, left foot forward
    const bob = 0.01 * Math.sin(t * 2.3);
    B[BI.hips].position.set(0.0, (1.07 + bob) * inv, -0.05 * inv);
    _e.set(0.05, -0.35, 0); B[BI.hips].quaternion.setFromEuler(_e);
    _e.set(0.08, 0.2, 0); B[BI.spine].quaternion.setFromEuler(_e); _e.set(0.05, 0.12, 0); B[BI.chest].quaternion.setFromEuler(_e);
    _e.set(0, 0.03 + (P.lookYaw || 0) * 0.5, 0); B[BI.head].quaternion.setFromEuler(_e);
    m.updateMatrixWorld(true);
    for (const [sg, L, fz] of [[1, 'L', 0.12], [-1, 'R', -0.2]]) {
      ik2(B[BI['thigh' + L]], B[BI['shin' + L]], B[BI['foot' + L]], local(sg * 0.05, 0.2, fz), local(sg * 0.2, 0.6, 0.9));
      setWorldQuat(B[BI['foot' + L]], m.getWorldQuaternion(new THREE.Quaternion()).multiply(_q.setFromEuler(_e.set(0, sg * 0.35, 0))));
      ik2(B[BI['uArm' + L]], B[BI['fArm' + L]], B[BI['hand' + L]], local(sg * 0.24, 1.11, 0.32), local(sg * 0.6, 1.0, -0.3));
      setWorldQuat(B[BI['hand' + L]], m.getWorldQuaternion(new THREE.Quaternion()).multiply(_q.setFromEuler(_e.set(-1.5, 0, sg * 0.3))));
    }
  }
}

// ------------------------------------------------------------------ looks
const pick = (R, a) => a[Math.floor(R() * a.length)];
export const PAL = {
  skin: [0xf3d2b8, 0xefc6a6, 0xe8b996, 0xdba57f, 0xc98e66, 0xb07650, 0x8d5a3c, 0x6e4430, 0x553326],
  hairDark: [0x1a1512, 0x2a1d15, 0x3b2a1c, 0x4a3524], hairLight: [0x7a5532, 0xa5804f, 0xc9a86a, 0xd9be86, 0xe6d3a3], hairOld: [0xb9b6b0, 0x8e8b86, 0xdedbd5], hairRed: [0x8f3e22, 0xa8582e],
  puffer: [0x17181b, 0x1c2438, 0x3d4430, 0x2b2d31, 0xd8cdb6, 0xb79f7a, 0x6d4b3b, 0x2d4b3f, 0x9aa4ad, 0x0f2f4f],
  coat: [0xa67b50, 0x2a2a2d, 0x3a3c42, 0x8b8a86, 0x5b3a2c, 0x1d2639, 0xc9b79a, 0x6c2a2e],
  jacket: [0x2f3a2a, 0x1a1c20, 0x31435a, 0x8a5a36, 0x6a6e52, 0xa33b2b, 0x24403a, 0xd6cbb0, 0x434a55],
  hoodie: [0x8d9094, 0x232428, 0x1f2c4a, 0x1954a6, 0x2f5a43, 0x7b2333, 0xd9d4c8, 0xa3b6c9, 0xc26a3c, 0x5a4a6e],
  sweater: [0xe4dccb, 0x6e2b2b, 0x2c3d57, 0xb08d57, 0x4b5b45, 0x8a8f96, 0xc9a0a0, 0x3a2f2a],
  jeans: [0x3a5478, 0x2a3a55, 0x1e1f23, 0x5f7899, 0x253247, 0x40434a],
  trousers: [0xb5a382, 0x55585e, 0x1f2024, 0x3b3f36, 0x6b5a48, 0x2b3242, 0x8c8478],
  beanie: [0x1b1b1e, 0x6d6f73, 0xc69a2c, 0x9e2b25, 0x23304b, 0x2e4a3a, 0xe3dccb, 0xd9622b, 0x7a4f8a],
  scarf: [0x8a8d92, 0x6c2430, 0xb4915e, 0x2b3a56, 0xd8cfbc, 0x395c48, 0xb44a2f],
  kanken: [0x1d2b4f, 0x8a1c1c, 0xe0b22c, 0x2e5e4a, 0x1b1b1d, 0x8b9096, 0xa9c1d8, 0xd98aa0, 0xd9622b],
  tote: [0xd8cfb8, 0x1c1c1e, 0xe9e4d8, 0x2a3f6b],
};

export function randomLook(seed, opts = {}) {
  let x = (seed * 2654435761) >>> 0; x ^= x >>> 16; x = Math.imul(x, 0x7feb352d); x ^= x >>> 15; x = Math.imul(x, 0x846ca68b); x ^= x >>> 16;
  const R = rng((x >>> 0) || 7);
  for (let i = 0; i < 3; i++) R();
  const fem = opts.fem ?? R() < 0.5, age = opts.age ?? (R() < 0.82 ? 'student' : R() < 0.6 ? 'adult' : 'senior');
  const d = { seed, fem, sh: fem ? 0.165 + R() * 0.012 : 0.178 + R() * 0.016, girth: 0.94 + R() * 0.14 + (age !== 'student' ? 0.06 : 0) + (R() < 0.12 ? 0.12 : 0) };
  d.height = (fem ? 0.95 : 1.0) + (R() - 0.5) * 0.09 - (age === 'senior' ? 0.03 : 0);
  d.skin = R() < 0.62 ? pick(R, PAL.skin.slice(0, 4)) : pick(R, PAL.skin);
  const dark = PAL.skin.indexOf(d.skin) > 4;
  d.hair = age === 'senior' ? pick(R, PAL.hairOld) : dark ? pick(R, PAL.hairDark) : R() < 0.45 ? pick(R, PAL.hairLight) : R() < 0.08 ? pick(R, PAL.hairRed) : pick(R, PAL.hairDark);
  d.hairStyle = fem ? pick(R, ['long', 'long', 'ponytail', 'bob', 'bun', 'long', 'short', 'curly']) : pick(R, ['short', 'short', 'messy', 'buzz', 'curly', 'short', age === 'senior' ? 'bald' : 'messy']);
  if (dark && R() < 0.4) d.hairStyle = fem ? 'curly' : pick(R, ['buzz', 'curly']);
  d.beard = !fem && R() < (age === 'student' ? 0.2 : 0.4);
  d.glasses = R() < (age === 'student' ? 0.22 : 0.45) ? pick(R, [0x1a1a1a, 0x3a2a1e, 0x8a7350, 0x2a2a2a]) : null;
  d.slouch = R() * 0.06 + (age === 'senior' ? 0.08 : 0);
  // garment
  const r = R();
  d.topType = opts.topType ?? (r < 0.3 ? 'puffer' : r < 0.45 ? 'coat' : r < 0.62 ? 'jacket' : r < 0.78 ? 'hoodie' : r < 0.88 ? 'parka' : r < 0.95 ? 'sweater' : 'denim');
  if (age === 'senior' && R() < 0.6) d.topType = 'coat';
  const T = d.topType;
  d.top = pick(R, T === 'puffer' || T === 'parka' ? PAL.puffer : T === 'coat' ? PAL.coat : T === 'hoodie' ? PAL.hoodie : T === 'sweater' ? PAL.sweater : T === 'denim' ? [0x4d6b91, 0x3a5578, 0x6d86a8] : PAL.jacket);
  d.top2 = new THREE.Color(d.top).multiplyScalar(0.72).getHex();
  if (T === 'coat') d.hem = R() < 0.6 ? 0.58 + R() * 0.12 : 0.84;
  if (T === 'parka') d.hem = R() < 0.5 ? 0.72 : 0.84;
  d.hood = T === 'hoodie' || (T === 'parka' && R() < 0.7) || (T === 'jacket' && R() < 0.3) || (T === 'puffer' && R() < 0.35);
  if (d.hood) d.hood = true, d.strings = T === 'hoodie' ? 0xe8e4da : null;
  if (T === 'parka' && R() < 0.5) d.hoodFur = true;
  d.twoTone = T === 'jacket' && R() < 0.25; if (d.twoTone) d.top2 = pick(R, PAL.jacket);
  // legs
  if (fem && R() < 0.22 && T !== 'parka') { d.skirt = pick(R, [0x1c1c1f, 0x3b2a2a, 0x2d3346, 0x6b5a48, 0x5a2a33]); d.skirtHem = 0.6 + R() * 0.2; d.tights = R() < 0.8 ? 0x18181b : 0x3a3030; d.legs = d.tights; }
  else { const j = R() < 0.58; d.legs = pick(R, j ? PAL.jeans : PAL.trousers); d.legW = j ? (R() < 0.4 ? 0.88 : 1.0) : 1.0 + R() * 0.18; d.legFlare = !j && R() < 0.4 ? 0.25 : R() < 0.15 ? 0.3 : 0; d.jogger = !j && R() < 0.15; if (d.jogger) d.legs = pick(R, [0x2a2b2f, 0x6d7075, 0x1f2638]); }
  // shoes
  const sr = R(); d.shoeType = sr < 0.55 ? 'sneaker' : sr < 0.85 ? 'boot' : 'shoe';
  d.shoe = d.shoeType === 'sneaker' ? pick(R, [0xeeeeea, 0xeeeeea, 0xe8e4da, 0x1b1b1d, 0x8e9196, 0xd8cdb6]) : d.shoeType === 'boot' ? pick(R, [0x1a1714, 0x3d2a1c, 0x5b3d26, 0x8a6a45]) : pick(R, [0x2a1f18, 0x161617]);
  d.sole = d.shoeType === 'sneaker' ? (R() < 0.7 ? 0xf2f0ea : 0x2a2a2c) : d.shoeType === 'boot' ? pick(R, [0x1a1a1a, 0xd9c9a3]) : 0x1a1a1a;
  if (d.shoeType === 'sneaker' && R() < 0.5) d.stripe = pick(R, [0x1f2a44, 0x9a2a2a, 0xc0a060, 0x2a2a2a, 0x7a8a6a]);
  // winter accessories
  if (R() < 0.42) { d.hat = 'beanie'; d.hatCol = pick(R, PAL.beanie); d.pompom = R() < 0.18 ? d.hatCol : null; }
  else if (R() < 0.06) { d.hat = 'cap'; d.hatCol = pick(R, [0x1b1b1e, 0x2b3a56, 0xb5a382]); }
  d.scarf = !d.hood && R() < 0.38 ? pick(R, PAL.scarf) : null;
  d.turtle = !d.scarf && !d.hood && T === 'coat' && R() < 0.3;
  if (R() < 0.08) d.glove = pick(R, [0x1b1b1d, 0x3d2a1c, 0x6d6f73]);
  // bag
  const b = R(); d.bag = opts.bag !== undefined ? opts.bag : b < 0.36 ? 'kanken' : b < 0.52 ? 'backpack' : b < 0.68 ? 'tote' : b < 0.76 ? 'sling' : null;
  if (d.bag === 'kanken') { d.bagCol = pick(R, PAL.kanken); d.bag2 = new THREE.Color(d.bagCol).multiplyScalar(0.8).getHex(); }
  else if (d.bag === 'tote') { d.bagCol = pick(R, PAL.tote); d.bag2 = d.bagCol; d.armSwingL = 0.35; d.armAbd = 0.05; }
  else if (d.bag) { d.bagCol = pick(R, [0x1b1b1d, 0x2b2f36, 0x3a4a3a, 0x4a3a2a, 0x1d2b4f]); d.bag2 = 0x111113; }
  if (T === 'puffer' || T === 'parka') d.armAbd = (d.armAbd || 0) + 0.08;
  if (d.girth > 1.12) d.armAbd = (d.armAbd || 0) + 0.04;
  return finishLook(d);
}
export function finishLook(d) { return winterLook(d); }   // winter.js: puffers, beanies, scarves in December

// the player: maroon two-tone hooded jacket, dark jeans, white sneakers, messy dark hair, navy backpack
export const HERO_LOOK = {
  seed: 4711, fem: false, sh: 0.174, girth: 1.0, height: 1.0, skin: 0xe2ad88, hair: 0x1d1714, hairStyle: 'messy',
  topType: 'jacket', top: 0x8a2232, top2: 0xa92c3c, twoTone: true, hood: true, hoodCol: 0x5e1a27, strings: 0xd8d2c4, hem: 0.87, cuff: 0x5e1a27,
  legs: 0x2b4a73, legW: 1.02, shoeType: 'sneaker', shoe: 0xeeede8, sole: 0xd9d6cf, stripe: 0x9a2a3a,
  bag: null, bagCol: 0x1d2b4f, bag2: 0x17223e, slouch: 0.0, jit: 0.06, bigHood: true,
};

// ------------------------------------------------------------------ vehicles & dog (rigid, vertex-coloured, merged per moving part)
function paintGeo(g, hex, jit = 0) { g = g.index ? g.toNonIndexed() : g; const c = lin(hex), n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const j = 1 + ((i / 3 | 0) * 0.618 % 1 - 0.5) * jit; a[i * 3] = c.r * j; a[i * 3 + 1] = c.g * j; a[i * 3 + 2] = c.b * j; } g.setAttribute('color', new THREE.BufferAttribute(a, 3)); for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k); return g; }
function tube(a, b, r, hex, sides = 6) { const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]), L = d.length(), g = new THREE.CylinderGeometry(r, r, L, sides); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2); return paintGeo(g, hex); }
const boxAt = (w, h, dd, x, y, z, hex, rx = 0) => { const g = new THREE.BoxGeometry(w, h, dd); if (rx) g.rotateX(rx); g.translate(x, y, z); return paintGeo(g, hex, 0.06); };
const mesh = (parts, mat) => { const m = new THREE.Mesh(mergeGeometries(parts), mat || propMaterial()); m.castShadow = true; m.receiveShadow = true; return m; };
function wheelGeo(R, tireHex, rimHex, spokes = 10, tw = 0.028) {
  const parts = [];
  const tire = new THREE.TorusGeometry(R - tw * 0.6, tw, 5, 22); tire.rotateY(Math.PI / 2); parts.push(paintGeo(tire, tireHex, 0.1));
  const rim = new THREE.TorusGeometry(R - tw * 1.7, tw * 0.35, 3, 22); rim.rotateY(Math.PI / 2); parts.push(paintGeo(rim, rimHex));
  for (let i = 0; i < spokes; i++) { const a = i / spokes * TAU; parts.push(tube([0, 0, 0], [0, Math.sin(a) * (R - tw * 1.8), Math.cos(a) * (R - tw * 1.8)], 0.0035, 0xb8bcc2, 3)); }
  const hub = new THREE.CylinderGeometry(0.03, 0.03, 0.08, 8); hub.rotateZ(Math.PI / 2); parts.push(paintGeo(hub, 0x9aa0a6));
  return mergeGeometries(parts);
}
// shared light materials (front white / rear red); setLights(k) switches them on at dusk
export const LIGHTS = { front: new THREE.MeshStandardMaterial({ color: 0xfff4d6, emissive: 0xfff1c8, emissiveIntensity: 0, vertexColors: true, roughness: 0.3 }), rear: new THREE.MeshStandardMaterial({ color: 0xc8241c, emissive: 0xff2a18, emissiveIntensity: 0, vertexColors: true, roughness: 0.3 }) };
export function setLights(k) { LIGHTS.front.emissiveIntensity = 0.15 + 3.5 * k; LIGHTS.rear.emissiveIntensity = 0.1 + 2.5 * k; }
const BIKE_COLS = [0x1d2a44, 0x8a1c1c, 0x2d5a3d, 0x1e1e20, 0xe8e4da, 0x20528a, 0xc9a227, 0x6d8a9a, 0x5a3a5a, 0xb5b0a5];
export function makeBike({ seed = 1, color, step } = {}) {
  const R = rng(seed * 7919 + 1), col = color ?? BIKE_COLS[Math.floor(R() * BIKE_COLS.length)], stepThru = step ?? R() < 0.45;
  const basket = R() < 0.4, rack = R() < 0.7, fenders = R() < 0.85, dark = 0x26282c, chrome = 0xc4c8cc;
  const g = new THREE.Group(), RW = 0.34, back = [0, RW, -0.53], front = [0, RW, 0.56], bb = [0, BIKE.bbY, BIKE.bbZ];
  const seatTop = [0, 0.82, -0.2], headTop = [0, 0.93, 0.4], headBot = [0, 0.74, 0.44], parts = [];
  parts.push(tube(bb, seatTop, 0.019, col), tube(headBot, headTop, 0.022, col));
  if (stepThru) { const c = catmull([[0, 0.72, 0.43], [0, 0.52, 0.3], [0, 0.32, 0.12], bb], 4); for (let i = 0; i < c.length - 1; i++) parts.push(tube(c[i], c[i + 1], 0.021, col)); }
  else { parts.push(tube(bb, [0, 0.74, 0.43], 0.021, col), tube(seatTop, [0, 0.88, 0.41], 0.018, col)); }
  for (const s of [1, -1]) { parts.push(tube([s * 0.035, bb[1], bb[2]], [s * 0.05, back[1], back[2]], 0.011, col), tube([s * 0.03, seatTop[1] - 0.02, seatTop[2] - 0.01], [s * 0.05, back[1], back[2]], 0.01, col), tube([s * 0.03, headBot[1], headBot[2]], [s * 0.045, front[1], front[2]], 0.012, col)); }
  // seatpost, saddle, stem, swept-back bars
  parts.push(tube(seatTop, [0, BIKE.saddleY - 0.03, BIKE.saddleZ + 0.02], 0.013, chrome));
  { const sg = new THREE.BoxGeometry(0.15, 0.05, 0.25); sg.translate(0, BIKE.saddleY - 0.01, BIKE.saddleZ); const p = sg.attributes.position; for (let i = 0; i < p.count; i++) if (p.getZ(i) > BIKE.saddleZ) p.setX(i, p.getX(i) * 0.4); parts.push(paintGeo(sg, R() < 0.5 ? 0x3d2a1c : 0x161617, 0.1)); }
  parts.push(tube(headTop, [0, 1.0, 0.36], 0.014, chrome));
  for (const s of [1, -1]) { const c = catmull([[0, 1.0, 0.36], [s * 0.15, 1.02, 0.36], [s * 0.24, 1.035, 0.29], [s * BIKE.gripX, BIKE.gripY, BIKE.gripZ - 0.02]], 3); for (let i = 0; i < c.length - 1; i++) parts.push(tube(c[i], c[i + 1], 0.011, chrome, 5)); parts.push(tube([s * (BIKE.gripX - 0.005), BIKE.gripY, BIKE.gripZ + 0.03], [s * (BIKE.gripX + 0.005), BIKE.gripY - 0.005, BIKE.gripZ - 0.08], 0.017, 0x1a1a1a, 6)); }
  // fenders, chain guard, rack, basket, lamp, kickstand
  if (fenders) for (const [c, a0, a1] of [[back, 0.2, 2.2], [front, 0.6, 2.7]]) { const f = new THREE.TorusGeometry(RW + 0.02, 0.022, 3, 14, a1 - a0); f.scale(1, 1, 0.7); f.rotateZ(a0); f.rotateY(Math.PI / 2); f.translate(...c); const p = f.attributes.position; for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * 1.6); parts.push(paintGeo(f, c === back ? col : col, 0.05)); }
  parts.push(boxAt(0.012, 0.07, 0.5, 0.06, bb[1] + 0.02, -0.24, R() < 0.5 ? dark : col, -0.08));
  { const cr = new THREE.CylinderGeometry(0.1, 0.1, 0.012, 12); cr.rotateZ(Math.PI / 2); cr.translate(0.055, bb[1], bb[2]); parts.push(paintGeo(cr, 0x3a3c40)); }
  if (rack) { parts.push(boxAt(0.14, 0.015, 0.34, 0, 0.75, -0.47, dark)); for (const s of [1, -1]) parts.push(tube([s * 0.06, 0.75, -0.6], [s * 0.05, RW, -0.53], 0.008, dark, 4), tube([s * 0.06, 0.75, -0.32], [s * 0.03, 0.82, -0.22], 0.007, dark, 4)); }
  if (basket) { const bg = new THREE.BoxGeometry(0.34, 0.22, 0.26, 3, 2, 2); bg.translate(0, 0.98, 0.58); parts.push(paintGeo(bg, R() < 0.5 ? 0x2a2a2c : 0x8a6a42, 0.15)); }
  parts.push(boxAt(0.06, 0.05, 0.06, 0, 0.9, 0.5, 0x1e1e1e));
  { const l = new THREE.CylinderGeometry(0.024, 0.024, 0.014, 8); l.rotateX(Math.PI / 2); l.translate(0, 0.9, 0.535); const fl = new THREE.Mesh(paintGeo(l, 0xffffff), LIGHTS.front); g.add(fl);
    const r = new THREE.BoxGeometry(0.05, 0.03, 0.012); r.translate(0, rack ? 0.74 : 0.62, rack ? -0.65 : -0.6); g.add(new THREE.Mesh(paintGeo(r, 0xffffff), LIGHTS.rear)); }
  const frame = mesh(parts); g.add(frame);
  const wg = wheelGeo(RW, 0x161618, 0xb8bcc2, 12), wB = new THREE.Mesh(wg, propMaterial()), wF = new THREE.Mesh(wg, propMaterial());
  wB.position.set(...back); wF.position.set(...front); for (const w of [wB, wF]) { w.castShadow = true; g.add(w); }
  const crank = new THREE.Group(); crank.position.set(...bb); g.add(crank);
  const cp = []; for (const s of [1, -1]) cp.push(boxAt(0.012, 0.025, BIKE.crank + 0.02, s * 0.085, 0, s * BIKE.crank / 2, chrome));
  crank.add(mesh(cp));
  const pedals = [1, -1].map(s => { const p = mesh([boxAt(0.09, 0.02, 0.06, 0, 0, 0, 0x1a1a1a)]); g.add(p); return p; });
  const update = (pedal, wheelRot) => {
    wB.rotation.x = wF.rotation.x = wheelRot; crank.rotation.x = -pedal;
    pedals.forEach((p, i) => { const a = pedal + (i ? Math.PI : 0); p.position.set((i ? -1 : 1) * 0.125, bb[1] + Math.sin(a) * BIKE.crank, bb[2] + Math.cos(a) * BIKE.crank); });
  };
  update(0, 0);
  return { group: g, update, color: col };
}
export function makeScooter(seed = 1) {
  const R = rng(seed * 31 + 7), col = [0xf26a5e, 0x3fc58a, 0x1db954, 0x15a7c4][Math.floor(R() * 4)], dark = 0x222427, parts = [];
  parts.push(boxAt(0.16, 0.05, 0.72, 0, 0.12, 0, dark));
  parts.push(boxAt(0.15, 0.012, 0.62, 0, 0.152, -0.02, 0x2f3135));
  parts.push(tube([0, 0.14, 0.36], [0, 1.04, 0.34], 0.025, col, 7), tube([-0.25, 1.1, 0.34], [0.25, 1.1, 0.34], 0.014, dark, 5), tube([0, 1.04, 0.34], [0, 1.1, 0.34], 0.02, col));
  parts.push(boxAt(0.1, 0.12, 0.06, 0, 0.92, 0.37, col), boxAt(0.08, 0.03, 0.2, 0, 0.17, -0.42, col, 0.25));
  for (const s of [1, -1]) parts.push(tube([s * 0.21, 1.1, 0.34], [s * 0.27, 1.1, 0.34], 0.02, 0x111111));
  const g = new THREE.Group(); g.add(mesh(parts));
  const wg = wheelGeo(0.1, 0x161618, 0x8a8e93, 5, 0.03), wF = new THREE.Mesh(wg, propMaterial()), wB = new THREE.Mesh(wg, propMaterial());
  wF.position.set(0, 0.1, 0.42); wB.position.set(0, 0.1, -0.38); g.add(wF, wB);
  return { group: g, update: (rot) => { wF.rotation.x = wB.rotation.x = rot; } };
}
export function makeDog(seed = 1) {
  const R = rng(seed * 97 + 3), coats = [[0xc99a52, 0xe0c08a], [0x1e1b19, 0x3a332e], [0x6b4a30, 0xe8ddcc], [0xe8e2d6, 0xcfc5b5], [0x8a8a86, 0xd8d8d4]], [c1, c2] = coats[Math.floor(R() * coats.length)];
  const s = 0.75 + R() * 0.45, g = new THREE.Group(), body = new THREE.Group(); g.add(body); body.scale.setScalar(s);
  const torso = new THREE.IcosahedronGeometry(0.16, 0); torso.scale(0.85, 0.8, 1.9); torso.translate(0, 0.42, 0);
  const chest = new THREE.IcosahedronGeometry(0.13, 0); chest.scale(0.9, 1, 1); chest.translate(0, 0.44, 0.17);
  body.add(mesh([paintGeo(torso, c1, 0.12), paintGeo(chest, c2, 0.1)]));
  const head = new THREE.Group(); head.position.set(0, 0.56, 0.3); body.add(head);
  const hg = new THREE.IcosahedronGeometry(0.095, 0); hg.scale(0.9, 0.9, 1.05);
  const sn = new THREE.BoxGeometry(0.075, 0.06, 0.11); sn.translate(0, -0.025, 0.1);
  const nose = new THREE.BoxGeometry(0.03, 0.025, 0.02); nose.translate(0, -0.012, 0.16);
  const ears = [1, -1].map(k => { const e = new THREE.ConeGeometry(0.035, 0.08, 4); if (R() < 0.5) e.rotateZ(k * 2.6), e.translate(k * 0.07, 0.0, -0.01); else e.translate(k * 0.055, 0.08, -0.02); return paintGeo(e, c1, 0.1); });
  head.add(mesh([paintGeo(hg, c1, 0.1), paintGeo(sn, c2, 0.1), paintGeo(nose, 0x111111), ...ears]));
  const tail = new THREE.Group(); tail.position.set(0, 0.48, -0.28); body.add(tail);
  const tg = new THREE.CylinderGeometry(0.018, 0.03, 0.22, 5); tg.translate(0, 0.11, 0); tg.rotateX(-0.6); tail.add(mesh([paintGeo(tg, c1)]));
  const legs = [[0.07, 0.2], [-0.07, 0.2], [0.07, -0.2], [-0.07, -0.2]].map(([x, z]) => { const p = new THREE.Group(); p.position.set(x, 0.4, z); body.add(p); const lg = new THREE.CylinderGeometry(0.03, 0.025, 0.4, 5); lg.translate(0, -0.2, 0); p.add(mesh([paintGeo(lg, z > 0 ? c2 : c1, 0.1)])); return p; });
  const collar = new THREE.TorusGeometry(0.07, 0.012, 3, 8); collar.rotateX(Math.PI / 2 - 0.4); collar.translate(0, 0.5, 0.25); body.add(mesh([paintGeo(collar, [0xc23a2a, 0x2a5ac2, 0x2aa05a][Math.floor(R() * 3)])]));
  const update = (phase, move, t) => {
    const sw = Math.sin(phase) * 0.55 * move; legs[0].rotation.x = legs[3].rotation.x = sw; legs[1].rotation.x = legs[2].rotation.x = -sw;
    body.position.y = Math.abs(Math.cos(phase)) * 0.02 * move; tail.rotation.z = Math.sin(t * (move > 0.1 ? 9 : 4)) * 0.5; head.rotation.x = Math.sin(phase * 2) * 0.05 * move + (1 - move) * 0.15 * Math.sin(t * 0.7); head.rotation.y = (1 - move) * 0.4 * Math.sin(t * 0.4);
  };
  return { group: g, update, collar: new THREE.Vector3(0, 0.5 * s, 0.27 * s) };
}
