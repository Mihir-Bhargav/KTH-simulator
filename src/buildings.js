// Procedural building generator: OSM footprints -> facades with real relief (recessed openings with reveals,
// sills, surrounds, hoods, arches, plinths, belt courses, cornices, pilasters, quoins, balconies, doors with steps),
// pitched / mansard / hipped roofs with overhangs and fascias via the straight skeleton, flat roofs with parapets.
// Geometry is merged per (160 m chunk, material) and small repeated parts are instanced boxes per chunk.
import * as THREE from 'three';
import { SkeletonBuilder } from 'straight-skeleton';
import { proj, hash, rng, polyArea } from './config.js';
import { heightAt } from './terrain.js';
import { wallMat, trimMat, roofMat, glassMat, metalMat } from './textures.js';
import { MB, Boxes } from './bgeom.js';
import { makeSpec } from './bstyle.js';
import { bespoke, customFacade, patchFootprints, CORE } from './landmarks.js';
import { POI_SKIP, poiClear } from './poi.js';

// ---------------------------------------------------------------- legacy helpers used by other modules
export class Bucket {
  constructor(mat, opts = {}) { this.mat = mat; this.p = []; this.n = []; this.uv = []; this.c = []; this.opts = opts; }
  tri(A, B, C, uA, uB, uC, col, expect) {
    let ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = C[0] - A[0], vy = C[1] - A[1], vz = C[2] - A[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (expect && nx * expect[0] + ny * expect[1] + nz * expect[2] < 0) { [B, C] = [C, B]; [uB, uC] = [uC, uB]; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    for (const [P, U, k] of [[A, uA, 0], [B, uB, 1], [C, uC, 2]]) {
      this.p.push(P[0], P[1], P[2]); this.n.push(nx, ny, nz); this.uv.push(U[0], U[1]);
      const cc = col && col.length === 9 ? col.slice(k * 3, k * 3 + 3) : (col || [1, 1, 1]); this.c.push(cc[0], cc[1], cc[2]);
    }
  }
  mesh(scene) {
    if (!this.p.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    const m = new THREE.Mesh(g, this.mat); m.castShadow = true; m.receiveShadow = true; scene.add(m);
  }
}
export function box(bucket, x, y, z, w, h, d, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw), hw = w / 2, hd = d / 2;
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const v = [P(-hw, 0, -hd), P(hw, 0, -hd), P(hw, 0, hd), P(-hw, 0, hd), P(-hw, h, -hd), P(hw, h, -hd), P(hw, h, hd), P(-hw, h, hd)];
  const faces = [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7]];
  for (const [a, b, c2, d2] of faces) {
    const ex = [(v[a][0] + v[c2][0]) / 2 - x, (v[a][1] + v[c2][1]) / 2 - (y + h / 2), (v[a][2] + v[c2][2]) / 2 - z];
    bucket.tri(v[a], v[b], v[c2], [0, 0], [1, 0], [1, 1], [1, 1, 1], ex); bucket.tri(v[a], v[c2], v[d2], [0, 0], [1, 1], [0, 1], [1, 1, 1], ex);
  }
}

// ---------------------------------------------------------------- small math
const CH = 160;
const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const mulc = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
const GLASS_EX = [['wuv', 2], ['aWin', 4], ['aWin2', 4]];

function pointIn(x, y, poly) { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, yi] = poly[i], [xj, yj] = poly[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }
function segDist(px, pz, ax, az, bx, bz) { const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; let t = ((px - ax) * dx + (pz - az) * dz) / l2; t = Math.max(0, Math.min(1, t)); return Math.hypot(px - ax - dx * t, pz - az - dz * t); }

// mitre vectors (world x,z) for a CCW ring in (x, north) coords; offset point = p + m*d (outward positive)
function mitres(ring) {
  const n = ring.length, out = [];
  for (let i = 0; i < n; i++) {
    const p = ring[(i - 1 + n) % n], c = ring[i], q = ring[(i + 1) % n];
    let ax = c[0] - p[0], an = c[1] - p[1], la = Math.hypot(ax, an) || 1; ax /= la; an /= la;
    let bx = q[0] - c[0], bn = q[1] - c[1], lb = Math.hypot(bx, bn) || 1; bx /= lb; bn /= lb;
    // outward normals in (x, north): (dn, -dx)
    const n1x = an, n1n = -ax, n2x = bn, n2n = -bx;
    let k = 1 + n1x * n2x + n1n * n2n; k = Math.max(k, 0.25);
    let mx = (n1x + n2x) / k, mn = (n1n + n2n) / k;
    const ml = Math.hypot(mx, mn); if (ml > 2.5) { mx *= 2.5 / ml; mn *= 2.5 / ml; }
    out.push([mx, -mn]); // world (x, z)
  }
  return out;
}

// ---------------------------------------------------------------- chunked output
class Out {
  constructor() { this.chunks = new Map(); }
  chunk(x, z) {
    const k = Math.floor(x / CH) + ',' + Math.floor(z / CH);
    let c = this.chunks.get(k); if (!c) { c = { mb: new Map(), bx: new Map(), cx: (Math.floor(x / CH) + 0.5) * CH, cz: (Math.floor(z / CH) + 0.5) * CH }; this.chunks.set(k, c); }
    return c;
  }
}

// ---------------------------------------------------------------- main
export async function buildBuildings(scene, osm) {
  try { await SkeletonBuilder.init(); } catch (e) { console.warn('skeleton init failed', e); }
  try { patchFootprints(osm); } catch (e) { console.warn('patchFootprints', e); }   // KTH main building: missing wings, gate range, pavilion split (landmarks.js)
  const t0 = performance.now();
  const colliders = [], named = [], walls = [];
  const out = new Out();

  // ---- gather footprints
  const blds = [];
  for (const el of osm.elements) {
    const t = el.tags; if (!t || !t.building || !el.geometry || el.geometry.length < 4) continue;
    let ring = el.geometry.map(p => proj(p.lat, p.lon)).map(([x, z]) => [x, -z]); // (x, north)
    ring.pop();
    ring = ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 0.05; });
    // drop collinear vertices (cleaner bays)
    for (let pass = 0; pass < 2; pass++) ring = ring.filter((c, i) => {
      if (ring.length <= 3) return true;
      const p = ring[(i - 1 + ring.length) % ring.length], q = ring[(i + 1) % ring.length];
      const cr = (c[0] - p[0]) * (q[1] - c[1]) - (c[1] - p[1]) * (q[0] - c[0]);
      return Math.abs(cr) / (Math.hypot(c[0] - p[0], c[1] - p[1]) * Math.hypot(q[0] - c[0], q[1] - c[1]) || 1) > 0.02;
    });
    if (ring.length < 3) continue;
    if (polyArea(ring) < 0) ring.reverse();
    const xs = ring.map(p => p[0]), ns = ring.map(p => p[1]);
    blds.push({ el, t, ring, minx: Math.min(...xs), maxx: Math.max(...xs), minn: Math.min(...ns), maxn: Math.max(...ns) });
  }
  // spatial grid over footprints for party-wall detection
  const G = 40, grid = new Map();
  blds.forEach((b, i) => { for (let gx = Math.floor(b.minx / G); gx <= Math.floor(b.maxx / G); gx++) for (let gn = Math.floor(b.minn / G); gn <= Math.floor(b.maxn / G); gn++) { const k = gx + ',' + gn; if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); } });
  const insideOther = (x, n, self) => { const l = grid.get(Math.floor(x / G) + ',' + Math.floor(n / G)); if (!l) return -1; for (const i of l) { if (i === self) continue; const b = blds[i]; if (x < b.minx || x > b.maxx || n < b.minn || n > b.maxn) continue; if (pointIn(x, n, b.ring)) return i; } return -1; };
  // roads, for street-facing detection
  const RG = 50, rgrid = new Map();
  for (const el of osm.elements) {
    const t = el.tags; if (!t || !t.highway || !el.geometry || !/primary|secondary|tertiary|residential|unclassified|living_street|pedestrian|trunk|service/.test(t.highway)) continue;
    const pts = el.geometry.map(p => proj(p.lat, p.lon));
    for (let i = 0; i + 1 < pts.length; i++) {
      const s = [pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], t.highway === 'service' ? 0.5 : 1];
      const gx0 = Math.floor(Math.min(s[0], s[2]) / RG), gx1 = Math.floor(Math.max(s[0], s[2]) / RG), gz0 = Math.floor(Math.min(s[1], s[3]) / RG), gz1 = Math.floor(Math.max(s[1], s[3]) / RG);
      for (let gx = gx0; gx <= gx1; gx++) for (let gz = gz0; gz <= gz1; gz++) { const k = gx + ',' + gz; if (!rgrid.has(k)) rgrid.set(k, []); rgrid.get(k).push(s); }
    }
  }
  const nearRoad = (x, z, r) => { const l = rgrid.get(Math.floor(x / RG) + ',' + Math.floor(z / RG)); if (!l) return false; for (const s of l) if (segDist(x, z, s[0], s[1], s[2], s[3]) < r * s[4]) return true; return false; };

  let nWin = 0, skelOk = 0, skelFail = 0; const STATS = {};
  blds.forEach((B, bi) => {
    MB.cur = B.el.id;
    try { nWin += emitBuilding(B, bi); }
    catch (e) { console.warn('building failed', B.el.id, e); }
  });

  function emitBuilding(B, bi) {
    const { t, el } = B; const id = el.id, name = t.name || '';
    if (POI_SKIP.has(id)) return 0;   // replaced by a bespoke pavilion in poi.js (metro entrances)
    let ring = B.ring;
    const area = Math.abs(polyArea(ring));
    const cx = ring.reduce((s, p) => s + p[0], 0) / ring.length, cn = ring.reduce((s, p) => s + p[1], 0) / ring.length;
    const R = rng(hash(id) ^ 0x9e3779b9);
    const S = makeSpec(t, name, id, cx, -cn, area, R);
    if (t['kth:part']) { S.recOps = true; if (t['kth:part'] === 'wing' && CORE.blank) S.blank = CORE.blank; }
    const sk = S.style + (S.era !== undefined ? S.era : '') + (S.stone ? 's' : ''); STATS[sk] = (STATS[sk] || 0) + 1;
    ring = resampleCurves(ring, S.bay);
    const n = ring.length;
    const ch = out.chunk(cx, -cn);
    const mb = (key, extra) => { let m = ch.mb.get(key); if (!m) { m = new MB(extra); ch.mb.set(key, m); } return m; };
    const bx0 = (key) => { let m = ch.bx.get(key); if (!m) { m = new Boxes(); ch.bx.set(key, m); } return m; };
    // small trim pieces (balusters, corbels, keystones, brackets) go to a separate instanced set with a shorter draw distance and no shadow
    const bx = (key) => (ch.routers ||= {})[key] ||= {
      add: (x, y, z, tx, tz, nx, nz, w, h, d, c) => bx0(smallBox(Math.abs(w), Math.abs(h), Math.abs(d)) ? key + 'S' : key).add(x, y, z, tx, tz, nx, nz, w, h, d, c),
      addBasis: (O, X, Y, Z, c) => bx0(smallBox(Math.hypot(...X), Math.hypot(...Y), Math.hypot(...Z)) ? key + 'S' : key).addBasis(O, X, Y, Z, c),
    };

    // ---- vertical layout
    const hs = ring.map(([x, nn]) => heightAt(x, -nn)); hs.push(heightAt(cx, -cn));
    const minY = Math.min(...hs), maxY = Math.max(...hs), baseY = minY + 0.18 * (maxY - minY) + 0.12;
    const bottom = minY - 0.5;
    const floors = []; let y = baseY + S.plinthLift;
    for (let f = 0; f < S.levels; f++) { const h = (S.fHs && S.fHs[f]) || (f === 0 ? S.gH : (f === 1 && S.pH && S.levels > 2) ? S.pH : S.fH); floors.push({ y0: y, y1: y + h, f }); y += h; }
    const eaveY = y + S.frieze;                 // top of wall
    const wallTop = S.roof === 'flat' ? eaveY + S.parapet : eaveY;
    const tint = S.tint;
    const wallCol = (yy, k = 1, kind) => mulc(kind && S.groundCol && kind === S.groundKind ? S.groundCol : S.wallCol, tint * k * (0.66 + 0.34 * sm(baseY - 0.6, baseY + 2.6, yy)));
    const mit = mitres(ring);

    // ---- per-edge classification
    const E = [];
    let s0 = 0;
    for (let i = 0; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n], dx = b[0] - a[0], dn = b[1] - a[1], L = Math.hypot(dx, dn);
      const e = { i, a, b, L, s0, ax: a[0], az: -a[1], tx: dx / L, tz: -dn / L, nx: dn / L, nz: dx / L };
      s0 += L;
      // party wall: outside samples land inside another footprint
      let hit = 0, cnt = 0;
      for (const f of [0.2, 0.5, 0.8]) { cnt++; const px = a[0] + dx * f + (dn / L) * 0.6, pn = a[1] + dn * f - (dx / L) * 0.6; if (insideOther(px, pn, bi) >= 0) hit++; }
      e.party = hit >= 2;
      const mx = a[0] + dx * 0.5, mz = -(a[1] + dn * 0.5);
      e.street = !e.party && L > 5 && nearRoad(mx + e.nx * 8, mz + e.nz * 8, 9);
      if (S.arcade && !e.party && L > 6) { const dx2 = S.arcade.x - mx, dz2 = S.arcade.z - mz, dd = Math.hypot(dx2, dz2); e.arcade = dd < S.arcade.r && (dx2 * e.nx + dz2 * e.nz) / dd > 0.75; }
      E.push(e);
      walls.push({ x0: a[0], z0: -a[1], x1: b[0], z1: -b[1], y: baseY, nx: e.nx, nz: e.nz, id });
    }
    // choose door locations: street edges first, else the longest free edge
    const doorEdges = E.filter(e => e.street && e.L > 7);
    if (!doorEdges.length && !S.noDoors) { const c = E.filter(e => !e.party && e.L > 5).sort((p, q) => q.L - p.L)[0]; if (c) doorEdges.push(c); }

    let wins = 0;
    const P = (e, u, yy, d) => [e.ax + e.tx * u + e.nx * d, yy, e.az + e.tz * u + e.nz * d];
    const wq = (e, kind, u0, u1, y0, y1, k = 1) => {
      if (u1 - u0 < 1e-3 || y1 - y0 < 1e-3) return;
      const m = mb('wall:' + kind), c0 = wallCol(y0, k, kind), c1 = wallCol(y1, k, kind);
      m.quad(P(e, u0, y0, 0), P(e, u1, y0, 0), P(e, u1, y1, 0), P(e, u0, y1, 0), [e.nx, 0, e.nz], [c0, c0, c1, c1],
        [[e.s0 + u0, y0], [e.s0 + u1, y0], [e.s0 + u1, y1], [e.s0 + u0, y1]]);
    };

    // textured protruding block in wall material (brick lisenes, piers)
    const wallBox = (e, kind, u, y0, w, h, d, k) => {
      const m = mb('wall:' + kind), u0 = u - w / 2, u1 = u + w / 2, y1 = y0 + h;
      const c0 = wallCol(y0, k), c1 = wallCol(y1, k);
      m.quad(P(e, u0, y0, d), P(e, u1, y0, d), P(e, u1, y1, d), P(e, u0, y1, d), [e.nx, 0, e.nz], [c0, c0, c1, c1], [[e.s0 + u0, y0], [e.s0 + u1, y0], [e.s0 + u1, y1], [e.s0 + u0, y1]]);
      m.quad(P(e, u0, y0, 0), P(e, u0, y0, d), P(e, u0, y1, d), P(e, u0, y1, 0), [-e.tx, 0, -e.tz], [mulc(c0, 0.9), mulc(c0, 0.9), mulc(c1, 0.9), mulc(c1, 0.9)], [[e.s0 + u0 - d, y0], [e.s0 + u0, y0], [e.s0 + u0, y1], [e.s0 + u0 - d, y1]]);
      m.quad(P(e, u1, y0, 0), P(e, u1, y0, d), P(e, u1, y1, d), P(e, u1, y1, 0), [e.tx, 0, e.tz], [mulc(c0, 0.9), mulc(c0, 0.9), mulc(c1, 0.9), mulc(c1, 0.9)], [[e.s0 + u1 + d, y0], [e.s0 + u1, y0], [e.s0 + u1, y1], [e.s0 + u1 + d, y1]]);
      m.quad(P(e, u0, y1, 0), P(e, u1, y1, 0), P(e, u1, y1, d), P(e, u0, y1, d), [0, 1, 0], c1, [[e.s0 + u0, y1], [e.s0 + u1, y1], [e.s0 + u1, y1 + d], [e.s0 + u0, y1 + d]]);
    };
    // ---- opening (recess + glazing + trims)
    const opening = (e, kind, o) => {
      const { u0, u1, ys, ye, r, D } = o, w = u1 - u0, yh = r ? ye - r : ye, uc = (u0 + u1) / 2;
      const wm = mb('wall:' + kind), tn = [e.tx, 0, e.tz], tm = [-e.tx, 0, -e.tz];
      const rc = (yy) => wallCol(yy, 0.62, kind), uvj = (u, d, yy) => [e.s0 + u - d, yy];
      // jambs
      wm.quad(P(e, u0, ys, 0), P(e, u0, ys, -D), P(e, u0, yh, -D), P(e, u0, yh, 0), tn, [rc(ys), rc(ys), rc(yh), rc(yh)], [uvj(u0, 0, ys), uvj(u0, D, ys), uvj(u0, D, yh), uvj(u0, 0, yh)]);
      wm.quad(P(e, u1, ys, 0), P(e, u1, ys, -D), P(e, u1, yh, -D), P(e, u1, yh, 0), tm, [rc(ys), rc(ys), rc(yh), rc(yh)], [uvj(u1, 0, ys), uvj(u1, D, ys), uvj(u1, D, yh), uvj(u1, 0, yh)]);
      const hc = wallCol(ye, 0.5, kind);
      if (!r) wm.quad(P(e, u0, ye, 0), P(e, u1, ye, 0), P(e, u1, ye, -D), P(e, u0, ye, -D), [0, -1, 0], hc, [[e.s0 + u0, ye], [e.s0 + u1, ye], [e.s0 + u1, ye + D], [e.s0 + u0, ye + D]]);
      else {
        const N = Math.max(6, Math.round(r * 7));
        for (let k = 0; k < N; k++) {
          const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N, am = (a0 + a1) / 2;
          const p0u = uc + r * Math.cos(a0), p0y = yh + r * Math.sin(a0), p1u = uc + r * Math.cos(a1), p1y = yh + r * Math.sin(a1);
          const nn = [-Math.cos(am) * e.tx, -Math.sin(am), -Math.cos(am) * e.tz];
          wm.quad(P(e, p0u, p0y, 0), P(e, p1u, p1y, 0), P(e, p1u, p1y, -D), P(e, p0u, p0y, -D), nn, hc, [[e.s0 + p0u, p0y], [e.s0 + p1u, p1y], [e.s0 + p1u, p1y + D], [e.s0 + p0u, p0y + D]]);
        }
      }
      // sill / threshold surface
      const tc = o.door ? mulc(S.plinthCol, 0.8) : S.trimCol;
      mb('trim').quad(P(e, u0, ys, 0), P(e, u1, ys, 0), P(e, u1, ys, -D), P(e, u0, ys, -D), [0, 1, 0], mulc(tc, 0.95));
      // glazing
      const g = mb('glass', GLASS_EX), gk = o.door ? (S.glassDoor ? 2 : 1) : o.shop ? 2 : 0;   // glassDoor: modern full-height glazed entrance (shopfront glazing)
      const lit = R() < (o.shop ? 0.75 : S.litP) ? 1 : 0, seed = R();
      const ex = (wu, wv) => [wu, wv, w, ye - ys, o.cols, o.rows, lit, seed, r, gk];
      const fc = o.door ? S.doorCol : S.frameCol, gn = [e.nx, 0, e.nz];
      if (!r) {
        const ids = [[u0, ys, 0, 0], [u1, ys, 1, 0], [u1, ye, 1, 1], [u0, ye, 0, 1]].map(([u, yy, a, b2]) => { const p = P(e, u, yy, -D); return g.vert(p[0], p[1], p[2], e.nx, 0, e.nz, fc, 0, 0, ex(a, b2)); });
        addQuadIdx(g, ids, P(e, u0, ys, -D), P(e, u1, ys, -D), P(e, u0, ye, -D), gn);
      } else {
        const N = Math.max(6, Math.round(r * 7)), pts = [[u0, ys], [u1, ys]];
        for (let k = 0; k <= N; k++) { const a = Math.PI * k / N; pts.push([uc + r * Math.cos(a), yh + r * Math.sin(a)]); }
        const ids = pts.map(([u, yy]) => { const p = P(e, u, yy, -D); return g.vert(p[0], p[1], p[2], e.nx, 0, e.nz, fc, 0, 0, ex((u - u0) / w, (yy - ys) / (ye - ys))); });
        const pA = P(e, u0, ys, -D), pB = P(e, u1, ys, -D), pC = P(e, u1, yh, -D);
        const flip = triFlip(pA, pB, pC, gn);
        for (let k = 1; k + 1 < ids.length; k++) flip ? g.tri(ids[0], ids[k + 1], ids[k]) : g.tri(ids[0], ids[k], ids[k + 1]);
      }
      // trims (instanced boxes)
      const T = bx('trim'), tx = e.tx, tz = e.tz, nx = e.nx, nz = e.nz;
      const at = (u, yy, d) => P(e, u, yy, d);
      const addB = (u, yy, ww, hh, dd, c, d0 = 0) => { const p = at(u, yy, d0); T.add(p[0], p[1], p[2], tx, tz, nx, nz, ww, hh, dd, c); };
      if (!o.door && !o.shop && o.sill) addB(uc, ys - 0.09, o.sillW || w + 0.2, 0.09, 0.13, S.trimCol);
      if (S.spandrel && !o.door && !o.shop && o.nextSill && o.nextSill - ye > 0.3) addB(uc, ye + 0.01, w + 0.02, o.nextSill - ye - 0.02, 0.03, S.spandrel); // coloured spandrel panel up to the next sill
      if (o.apron && ys - 0.75 > o.fy0) { addB(uc, ys - 0.7, w * 0.86, 0.5, 0.03, mulc(S.trimCol, 0.97)); addB(uc, ys - 0.62, w * 0.5, 0.34, 0.06, S.trimCol); } // raised apron panel
      if (o.shop && !poiClear(...(() => { const q = at(uc, ye, 0); return [q[0], q[2]]; })())) { // fascia sign board above the glass, (often) a fabric awning mounted right at the glass head
        const SH = [[0.03, 0.12, 0.06], [0.28, 0.035, 0.03], [0.025, 0.04, 0.12], [0.42, 0.25, 0.04], [0.04, 0.04, 0.045], [0.5, 0.48, 0.42]];
        const sc = SH[Math.floor(seed * SH.length)];
        addB(uc, ye + 0.06, w + 0.1, 0.46, 0.1, sc);
        addB(uc, ye + 0.22, w * 0.5, 0.1, 0.12, [0.75, 0.72, 0.62]); // lettering strip
        if (seed > 0.35) {
          const ac = SH[Math.floor(seed * 7.3) % 4], aw = w + 0.2, out = 1.1, drop = 0.5, y0 = ye + 0.04;
          const O = at(uc, y0, 0.1);
          T.addBasis(O, [tx * aw, 0, tz * aw], [0, 0.05, 0], [nx * out, -drop, nz * out], ac);
          const F = at(uc, y0 - drop - 0.22, out + 0.07);
          T.addBasis(F, [tx * aw, 0, tz * aw], [0, 0.24, 0], [nx * 0.04, 0, nz * 0.04], mulc(ac, 0.85));
        }
      }
      const sur = o.surround;
      // box whose bottom edge runs A->B (points in the wall plane), thickness th up (in plane), depth dd out of the wall
      const slab = (A, B, th, dd, c) => {
        const X = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], xl = Math.hypot(...X) || 1, xh = X.map(v => v / xl);
        let Y = [-xh[1] * xh[0], 1 - xh[1] * xh[1], -xh[1] * xh[2]]; const yl = Math.hypot(...Y) || 1; Y = Y.map(v => v / yl * th);
        const Z = [nx * dd, 0, nz * dd], O = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2, (A[2] + B[2]) / 2];
        const cx2 = X[1] * Y[2] - X[2] * Y[1], cy2 = X[2] * Y[0] - X[0] * Y[2], cz2 = X[0] * Y[1] - X[1] * Y[0];
        if (cx2 * Z[0] + cy2 * Z[1] + cz2 * Z[2] < 0) T.addBasis([O[0] + Z[0], O[1], O[2] + Z[2]], X, Y, Z.map(v => -v), c); else T.addBasis(O, X, Y, Z, c);
      };
      if (sur === 'tri' || sur === 'seg') { // classical aedicule: architrave frame, frieze, cornice + triangular or segmental pediment
        const sw = 0.15, sd = 0.07, W = w + 2 * sw + 0.3, yb = ye + sw + 0.3;
        addB(u0 - sw / 2, ys, sw, ye - ys + sw, sd, S.trimCol); addB(u1 + sw / 2, ys, sw, ye - ys + sw, sd, S.trimCol); addB(uc, ye, w, sw, sd, S.trimCol);
        addB(uc, ye + sw, w + 2 * sw, 0.3, 0.04, mulc(S.trimCol, 0.96));                     // frieze
        addB(uc, yb, W, 0.09, 0.24, S.trimCol);                                              // cornice
        if (sur === 'tri') {
          const rise = W * 0.2, Lp = at(uc - W / 2, yb + 0.09, 0), Ap = at(uc, yb + 0.09 + rise, 0), Rp = at(uc + W / 2, yb + 0.09, 0);
          slab(Lp, Ap, 0.12, 0.24, S.trimCol); slab(Ap, Rp, 0.12, 0.24, S.trimCol);
          addB(uc, yb + 0.09, W * 0.55, rise * 0.45, 0.05, mulc(S.trimCol, 0.93));          // tympanum fill
        } else {
          const N = 6, rise = 0.32, Rr = (W * W / 4 + rise * rise) / (2 * rise), a0 = Math.asin(W / 2 / Rr), cy = yb + 0.09 + rise - Rr;
          for (let q = 0; q < N; q++) {
            const t0 = -a0 + 2 * a0 * q / N, t1 = -a0 + 2 * a0 * (q + 1) / N;
            slab(at(uc + Rr * Math.sin(t0), cy + Rr * Math.cos(t0), 0), at(uc + Rr * Math.sin(t1), cy + Rr * Math.cos(t1), 0), 0.12, 0.22, S.trimCol);
          }
        }
      } else if (sur === 'frame' || sur === 'hood' || sur === 'ped') {
        const sw = o.door ? 0.2 : 0.14, sd = 0.06;
        addB(u0 - sw / 2, ys, sw, ye - ys + sw, sd, S.trimCol); addB(u1 + sw / 2, ys, sw, ye - ys + sw, sd, S.trimCol);
        if (!r) addB(uc, ye, w, sw, sd, S.trimCol);
        if ((sur === 'hood' || sur === 'ped') && !r) { addB(uc, ye + sw, w + 2 * sw + 0.16, 0.08, 0.2, S.trimCol); addB(uc, ye + sw + 0.08, w + 2 * sw + 0.24, 0.07, 0.26, mulc(S.trimCol, 1.02)); }
        if (sur === 'ped' && !r) { // stepped pediment: three diminishing courses
          for (let k = 0; k < 3; k++) addB(uc, ye + sw + 0.15 + k * 0.1, (w + 2 * sw) * (0.8 - k * 0.25), 0.1, 0.16 - k * 0.03, S.trimCol);
        }
      } else if (sur === 'band') {
        addB(uc, ye, w + 0.3, 0.12, 0.05, S.trimCol);
      } else if (sur === 'deep') { // modern projecting box frame
        const fw2 = 0.16, fd = 0.28, fc2 = S.boxCol || S.frameCol;
        addB(u0 - fw2 / 2, ys - fw2, fw2, ye - ys + 2 * fw2, fd, fc2); addB(u1 + fw2 / 2, ys - fw2, fw2, ye - ys + 2 * fw2, fd, fc2);
        addB(uc, ye, w, fw2, fd, fc2); addB(uc, ys - fw2, w, fw2, fd, fc2);
      }
      if (r && o.archTrim) { // voussoir ring + keystone (merged)
        const tm2 = mb('trim'), N = Math.max(8, Math.round(r * 8)), rw = 0.2 + r * 0.05, dd = 0.06;
        for (let k = 0; k < N; k++) {
          const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N;
          const q = (a, rr, d) => P(e, uc + rr * Math.cos(a), yh + rr * Math.sin(a), d);
          const ac = (S.groundCol && kind === S.groundKind) ? mulc(S.groundCol, 1.18) : (S.archCol || S.trimCol), cc = k % 2 ? ac : mulc(ac, 0.9);
          tm2.quad(q(a0, r, dd), q(a1, r, dd), q(a1, r + rw, dd), q(a0, r + rw, dd), [e.nx, 0, e.nz], cc);
          const am = (a0 + a1) / 2;
          tm2.quad(q(a0, r + rw, 0), q(a1, r + rw, 0), q(a1, r + rw, dd), q(a0, r + rw, dd), [Math.cos(am) * e.tx, Math.sin(am), Math.cos(am) * e.tz], mulc(cc, 0.9));
          tm2.quad(q(a0, r, 0), q(a1, r, 0), q(a1, r, dd), q(a0, r, dd), [-Math.cos(am) * e.tx, -Math.sin(am), -Math.cos(am) * e.tz], mulc(cc, 0.8));
        }
        addB(uc, yh + r - 0.06, 0.26, rw + 0.14, 0.11, mulc(S.trimCol, 1.03));
        // imposts
        addB(u0 - 0.12, yh - 0.1, 0.34, 0.1, 0.09, S.trimCol); addB(u1 + 0.12, yh - 0.1, 0.34, 0.1, 0.09, S.trimCol);
      }
      if (o.door) {
        // canopy / steps
        const gy = heightAt(...(() => { const p = P(e, uc, 0, 1.2); return [p[0], p[2]]; })());
        const drop = ys - gy;
        if (drop > 0.12) {
          const ns = Math.min(7, Math.ceil(drop / 0.17)), sh = drop / ns;
          for (let k = 0; k < ns; k++) addB(uc, gy - 0.3, w + 0.8, sh * (k + 1) + 0.3, 0.32 * (ns - k) + 0.05, mulc(S.plinthCol, 0.97 - k * 0.015));
        }
      }
      if (o.balcony) {
        const bw2 = w + 1.2, bd = S.balcDepth;
        addB(uc, ys - 0.18, bw2, 0.18, bd, S.balcSlab);
        const rail = S.balcSolid ? bx('trim') : bx('metal');
        const rp = (u, yy, ww, hh, dd, d0) => { const p = P(e, u, yy, d0); rail.add(p[0], p[1], p[2], tx, tz, nx, nz, ww, hh, dd, S.balcRail); };
        if (S.balcSolid) { rp(uc, ys, bw2, 1.0, 0.06, bd - 0.06); rp(uc - bw2 / 2 + 0.03, ys, 0.06, 1.0, bd - 0.06, 0); rp(uc + bw2 / 2 - 0.03, ys, 0.06, 1.0, bd - 0.06, 0); }
        else {
          for (const yy of [0.1, 0.5, 0.92]) { rp(uc, ys + yy, bw2, yy > 0.9 ? 0.07 : 0.035, 0.035, bd - 0.04); for (const s2 of [-1, 1]) rp(uc + s2 * (bw2 / 2 - 0.02), ys + yy, 0.035, yy > 0.9 ? 0.07 : 0.035, bd - 0.04, 0); }
          for (let q = 0; q <= Math.round(bw2 / 0.5); q++) rp(uc - bw2 / 2 + q * bw2 / Math.round(bw2 / 0.5), ys, 0.03, 0.97, 0.03, bd - 0.04);
          for (const s2 of [-1, 1]) rp(uc + s2 * (bw2 / 2 - 0.02), ys, 0.035, 0.97, 0.035, 0.05), rp(uc + s2 * (bw2 / 2 - 0.02), ys, 0.035, 0.97, 0.035, bd / 2);
        }
      }
      if (S.recOps) { const a = P(e, u0, 0, 0), b = P(e, u1, 0, 0); (CORE.ops ||= []).push({ x0: a[0], z0: a[2], x1: b[0], z1: b[2], ys, ye: ye + (o.archTrim ? 0.25 : 0.1) }); }
      wins++;
    };

    // ---- facades
    const FX = { S, wq, opening, wallBox, mb, bx, P, floors, baseY, bottom, wallTop, eaveY, wallCol, mulc, heightAt, disc, R, id };
    for (const e of E) {
      if (e.L < 0.3) continue;
      if (S.custom && customFacade(S.custom, e, FX)) continue;   // bespoke facade (Borggården gate range)
      const kindAt = (fl) => (fl.f === 0 && S.groundKind) ? S.groundKind : S.wallKind;
      if (e.party || e.L < 1.6) {
        wq(e, S.wallKind, 0, e.L, bottom, wallTop);
        continue;
      }
      // bays
      const cm = S.cornerMargin, usable = e.L - 2 * cm;
      let nb = Math.floor(usable / S.bay + 0.35);
      if (usable < S.win.w + 0.5) nb = 0;
      nb = Math.max(0, nb);
      const bw = nb ? usable / nb : 0, centres = []; for (let k = 0; k < nb; k++) centres.push(cm + (k + 0.5) * bw);
      // bays hidden behind an overlapping/adjoining footprint get no openings (up to that building's height)
      const cover = centres.map(u => { const x = e.ax + e.tx * u + e.nx * 0.6, z = e.az + e.tz * u + e.nz * 0.6; const oi = insideOther(x, -z, bi); if (oi < 0) return -1; const ot = blds[oi].t; return parseFloat(ot.height) || (parseFloat(ot['building:levels']) || 3) * 3.3 + 1; });
      // the library's glazed wall (landmarks.js libraryEntrance) stands in front of this stretch: no windows, doors or
      // pilasters behind it, or their sills and frames poke through the glass
      const glazed = (u) => { if (name !== 'KTH: Biblioteket') return false; const p = P(e, u, 0, 0), dx = 22.7, dz = -50, t = ((p[0] - 240.3) * dx + (p[2] + 37) * dz) / (dx * dx + dz * dz), m = (bw / 2 + 0.3) / Math.hypot(dx, dz); return t > -m && t < 1 + m && Math.abs((p[0] - 240.3) * dz - (p[2] + 37) * dx) / Math.hypot(dx, dz) < 2.5; };
      centres.forEach((u, k) => { if (glazed(u)) cover[k] = Math.max(cover[k], 12.6); });
      // doors
      const doorSet = new Set();
      if (doorEdges.includes(e) && nb) {
        const nd = Math.max(1, Math.round(e.L / S.doorEvery));
        for (let k = 0; k < nd; k++) { const kk = Math.min(nb - 1, Math.floor((k + 0.5) * nb / nd)); if (cover[kk] < 0) doorSet.add(kk); }
      }
      const balcCols = new Set(); if (S.balcP > 0 && !e.street) for (let k = 0; k < nb; k++) if (R() < S.balcP) balcCols.add(k);
      if (S.balcStreet && e.street) for (let k = 0; k < nb; k++) if (k % 3 === 1) balcCols.add(k);
      const doorGaps = [];
      // below ground floor (plinth zone, covered by the plinth sweep): door holes, and basement windows where the ground falls away
      {
        const holes = [];
        for (const k of doorSet) { const w = Math.min(S.doorW, bw - 0.4); holes.push({ u0: centres[k] - w / 2, u1: centres[k] + w / 2, ys: baseY + 0.02, door: true }); }
        if (e.arcade) for (let k = 0; k < nb; k++) if (!doorSet.has(k) && cover[k] < 0) { const w = bw - 0.75; holes.push({ u0: centres[k] - w / 2, u1: centres[k] + w / 2, ys: baseY + 0.02, door: true }); }
        const top = floors[0].y0 - 0.2;
        if (!S.noBasement) for (let k = 0; k < nb; k++) {
          if (doorSet.has(k) || cover[k] >= 0 || e.arcade) continue;
          const p = P(e, centres[k], 0, 0.5), gy = Math.max(heightAt(p[0], p[2]), heightAt(...(() => { const q = P(e, centres[k] - bw * 0.3, 0, 0.5); return [q[0], q[2]]; })()), heightAt(...(() => { const q = P(e, centres[k] + bw * 0.3, 0, 0.5); return [q[0], q[2]]; })()));
          if (top - gy < 1.05) continue;
          const ys = Math.max(gy + 0.25, top - 1.0), w = Math.min(S.win.w + 0.1, bw - 0.6);
          if (top - ys < 0.42 || w < 0.5) continue;
          holes.push({ u0: centres[k] - w / 2, u1: centres[k] + w / 2, ys, ye: top });
        }
        holes.sort((p, q) => p.u0 - q.u0);
        const pk = kindAt({ f: 0 }); let u = 0;
        for (const h of holes) {
          wq(e, pk, u, h.u0, bottom, floors[0].y0); wq(e, pk, h.u0, h.u1, bottom, h.ys);
          if (!h.door) {
            wq(e, pk, h.u0, h.u1, h.ye, floors[0].y0);
            opening(e, pk, { u0: h.u0, u1: h.u1, ys: h.ys, ye: h.ye, r: 0, D: 0.2, cols: 2, rows: 1, door: false, shop: false, sill: false, surround: 'none' });
            doorGaps.push([h.u0 - 0.06, h.u1 + 0.06]);
          }
          u = h.u1;
        }
        wq(e, pk, u, e.L, bottom, floors[0].y0);
      }
      for (const fl of floors) {
        const kind = kindAt(fl), Wf = (S.fwin && fl.f in S.fwin) ? S.fwin[fl.f] : fl.f === 0 ? S.gwin : (fl.f === 1 && S.pwin && floors.length > 2) ? S.pwin : (fl.f === floors.length - 1 && S.twin) ? S.twin : S.win;
        const triple = S.triple && S.triple.floor === fl.f && bw >= S.triple.minBay;
        const ops = [];
        for (let k = 0; k < nb && Wf; k++) {
          if (cover[k] >= 0 && fl.y0 - baseY < cover[k]) continue;
          if (S.blank && S.blank.some(b => { const p = P(e, centres[k], 0, 0); return Math.hypot(p[0] - b.x, p[2] - b.z) < b.r && fl.y1 > baseY + b.y0 && fl.y0 < baseY + b.y1; })) continue;   // blank wall behind a crest
          let u = centres[k];
          if (S.stagger && fl.f % 2 === 1) u += (k % 2 ? -1 : 1) * Math.min(S.staggerAmt || 0.5, bw * 0.3);
          if (S.ribbon && S.ribbonSkip && k % S.ribbonSkip === S.ribbonSkip - 1 && fl.f > 0) continue;
          const isDoor = fl.f === 0 && doorSet.has(k);
          if (fl.f === 0 && e.arcade && !isDoor) { // open loggia arch down to the pavement, windows on the back wall
            const w = bw - 0.75, ys = baseY + 0.02, ye = Math.min(fl.y1 - 0.45, ys + w / 2 + 2.6);
            ops.push({ u0: u - w / 2, u1: u + w / 2, ys, ye, r: w / 2, D: 2.6, cols: 2, rows: 4, door: false, shop: false, sill: false, surround: 'none', archTrim: true, balcony: false, arcade: true });
            doorGaps.push([u - w / 2 - 0.05, u + w / 2 + 0.05]);
            continue;
          }
          const shop = fl.f === 0 && !isDoor && S.shops && e.street;
          let w, h, ys, r = 0, cols = Wf.cols, rows = Wf.rows, sill = true, surround = Wf.surround || S.surround, archTrim = false;
          const fh = fl.y1 - fl.y0;
          if (isDoor) {
            w = Math.min(S.doorW, bw - 0.4); ys = baseY + 0.02; h = Math.min(S.doorH, fl.y1 - 0.35 - ys);
            if (S.doorArch) { r = w / 2; archTrim = true; }
            surround = S.doorSurround; cols = 2; rows = 1;
            doorGaps.push([u - w / 2 - 0.25, u + w / 2 + 0.25]);
          } else if (shop) {
            w = Math.min(bw - 0.5, 2.8); ys = fl.y0 + 0.4; h = Math.min(fh - 1.05, 2.8); cols = 2; rows = 1; surround = 'none'; sill = false;
          } else {
            w = Math.min(Wf.w, bw - (S.ribbon ? 0.1 : 0.45)); ys = fl.y0 + Wf.sill; h = Math.min(Wf.h, fl.y1 - 0.22 - ys);
            if (Wf.arch) { r = w / 2; archTrim = !!Wf.archTrim; }
            if (balcCols.has(k) && fl.f > 0) { ys = fl.y0 + 0.05; h = Math.min(fh - 0.45, Wf.h + Wf.sill - 0.05); }
          }
          if (h < 0.6 || w < 0.4) continue;
          if (triple && !isDoor && !shop && !balcCols.has(k)) { // three arched lights grouped in the bay, centre one taller
            const pier = 0.24, tw = Math.min(bw - 0.5, 3.4), lw = (tw - 2 * pier) / 3, th = Math.min(fh - 0.3 - (ys - fl.y0), h + 0.25);
            for (let q = -1; q <= 1; q++) {
              const cu = u + q * (lw + pier), hh = q === 0 ? th : th - 0.35, rr = lw / 2;
              ops.push({ u0: cu - lw / 2, u1: cu + lw / 2, ys, ye: ys + hh, r: rr, D: S.depth, cols: 1, rows: 3, door: false, shop: false, sill: q === 0, surround: 'none', archTrim: true, balcony: false, sillW: q === 0 ? tw + 0.2 : 0 });
            }
            continue;
          }
          if (r && h < r + 0.4) r = 0;
          ops.push({ u0: u - w / 2, u1: u + w / 2, ys, ye: ys + h, r, D: isDoor ? S.depth + 0.12 : S.depth, cols, rows, door: isDoor, shop, sill, surround, archTrim, balcony: balcCols.has(k) && fl.f > 0 && !isDoor, apron: S.aprons && fl.f > 0 && !balcCols.has(k) && !isDoor, fy0: fl.y0, nextSill: fl.f + 1 < floors.length ? floors[fl.f + 1].y0 + ((fl.f + 1 === floors.length - 1 && S.twin) ? S.twin : S.win).sill : null });
        }
        // wall band with holes
        let u = 0;
        for (const o of ops) {
          wq(e, kind, u, o.u0, fl.y0, fl.y1);
          wq(e, kind, o.u0, o.u1, fl.y0, o.ys);
          if (o.r) {
            const yh = o.ye - o.r, uc = (o.u0 + o.u1) / 2, N = Math.max(6, Math.round(o.r * 7)), m = mb('wall:' + kind);
            for (let k = 0; k < N; k++) {
              const a0 = Math.PI * k / N, a1 = Math.PI * (k + 1) / N;
              const pu0 = uc + o.r * Math.cos(a0), py0 = yh + o.r * Math.sin(a0), pu1 = uc + o.r * Math.cos(a1), py1 = yh + o.r * Math.sin(a1);
              const c0 = wallCol(py0, 1, kind), c1 = wallCol(py1, 1, kind), ct = wallCol(fl.y1, 1, kind);
              m.quad(P(e, pu0, py0, 0), P(e, pu1, py1, 0), P(e, pu1, fl.y1, 0), P(e, pu0, fl.y1, 0), [e.nx, 0, e.nz], [c0, c1, ct, ct],
                [[e.s0 + pu0, py0], [e.s0 + pu1, py1], [e.s0 + pu1, fl.y1], [e.s0 + pu0, fl.y1]]);
            }
          } else wq(e, kind, o.u0, o.u1, o.ye, fl.y1);
          opening(e, kind, o);
          u = o.u1;
        }
        wq(e, kind, u, e.L, fl.y0, fl.y1);
      }
      // frieze / parapet zone
      wq(e, S.wallKind, 0, e.L, floors[floors.length - 1].y1, wallTop);
      e.doorGaps = doorGaps;
      // pilasters between bays (giant order or brick lisenes)
      if (S.pilasters && nb > 1) {
        const T = bx('trim'), y0 = S.pilasters === 'giant' ? floors[0].y1 : floors[0].y0, h = floors[floors.length - 1].y1 - y0;
        for (let k = 0; k <= nb; k++) {
          if (S.pilasterEvery && k % S.pilasterEvery) continue;
          const u = k === 0 ? cm * 0.5 : k === nb ? e.L - cm * 0.5 : cm + k * bw;
          if (glazed(u)) continue;
          if (S.wallKind.startsWith('brick')) wallBox(e, S.wallKind, u, y0, S.pilW, h, S.pilD, 0.93);
          else { const p = P(e, u, y0, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, S.pilW, h, S.pilD, S.pilCol); }
        }
      }
      // quoins at both ends
      if (S.quoins) {
        const T = bx('trim'); let yq = floors[0].y0, k = 0;
        while (yq + 0.4 < floors[floors.length - 1].y1) {
          const wq2 = k % 2 ? 0.45 : 0.75;
          for (const [u, sgn] of [[0, 1], [e.L, -1]]) { const p = P(e, u + sgn * wq2 / 2, yq + 0.03, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, wq2, 0.4, 0.05, S.quoinCol); }
          yq += 0.46; k++;
        }
      }
    }

    // ---- corner turret (oriel tower with copper cupola) on a street corner of ornate blocks
    if (S.turret && floors.length >= 4) {
      let best = -1, bs = 0;
      for (let i = 0; i < n; i++) {
        const a = E[(i - 1 + n) % n], b = E[i]; if (a.party || b.party || a.L < 7 || b.L < 7) continue;
        const dot = a.tx * b.tx + a.tz * b.tz; if (dot > 0.55 || dot < -0.5) continue;
        const mm = mit[i], convex = !pointIn(ring[i][0] + mm[0] * 0.5, ring[i][1] - mm[1] * 0.5, ring);
        const sc = (a.street ? 2 : 0) + (b.street ? 2 : 0) + Math.min(a.L, b.L) / 30 + (convex ? 0 : -10);
        if (sc > bs) { bs = sc; best = i; }
      }
      if (best >= 0 && bs >= 2) {
        const m = mit[best], c0 = [ring[best][0], -ring[best][1]], ml = Math.hypot(m[0], m[1]) || 1;
        const r = 2.0, Nf = 8, C = [c0[0] + m[0] / ml * r * 0.55, c0[1] + m[1] / ml * r * 0.55], md = [m[0] / ml, m[1] / ml];
        const y0 = floors[1].y0 - 0.25, yT = eaveY + 2.6, Rv = r / Math.cos(Math.PI / Nf), kind = S.wallKind;
        const corb = mb('trim'), tc = S.trimCol;
        let s0 = 0;
        for (let q = 0; q < Nf; q++) {
          const a0 = (q / Nf) * Math.PI * 2 + Math.PI / Nf, a1 = ((q + 1) / Nf) * Math.PI * 2 + Math.PI / Nf;
          const A = [C[0] + Math.cos(a0) * Rv, C[1] + Math.sin(a0) * Rv], Bq = [C[0] + Math.cos(a1) * Rv, C[1] + Math.sin(a1) * Rv];
          const L2 = Math.hypot(Bq[0] - A[0], Bq[1] - A[1]), tx = (Bq[0] - A[0]) / L2, tz = (Bq[1] - A[1]) / L2;
          let nxq = tz, nzq = -tx; const am = (a0 + a1) / 2; if (nxq * Math.cos(am) + nzq * Math.sin(am) < 0) { nxq = -nxq; nzq = -nzq; }
          const f = { ax: A[0], az: A[1], tx, tz, nx: nxq, nz: nzq, s0, L: L2 }; s0 += L2;
          // faces turned into the building are hidden in the walls: skip their openings
          const out = nxq * md[0] + nzq * md[1] > -0.3;
          const levels = [...floors.slice(1).map(fl => [fl.y0, fl.y1]), [floors[floors.length - 1].y1, yT]];
          for (const [ya, yb] of levels) {
            const wW = 0.86, hh = Math.min(1.7, yb - ya - 1.0);
            if (out && hh > 0.6) {
              const ys = ya + 0.85, uu = L2 / 2;
              wq(f, kind, 0, uu - wW / 2, ya, yb); wq(f, kind, uu + wW / 2, L2, ya, yb); wq(f, kind, uu - wW / 2, uu + wW / 2, ya, ys); wq(f, kind, uu - wW / 2, uu + wW / 2, ys + hh, yb);
              opening(f, kind, { u0: uu - wW / 2, u1: uu + wW / 2, ys, ye: ys + hh, r: 0, D: 0.16, cols: 2, rows: 3, door: false, shop: false, sill: true, surround: 'none' });
            } else wq(f, kind, 0, L2, ya, yb);
          }
          // corbel (inverted pyramid) under the oriel, cornice band at the top
          const P3 = (x, z, y) => [x, y, z], ci = [C[0], C[1]];
          corb.quad(P3(A[0], A[1], y0), P3(Bq[0], Bq[1], y0), P3(ci[0] + (Bq[0] - ci[0]) * 0.15, ci[1] + (Bq[1] - ci[1]) * 0.15, y0 - 1.6), P3(ci[0] + (A[0] - ci[0]) * 0.15, ci[1] + (A[1] - ci[1]) * 0.15, y0 - 1.6), [nxq * 0.6, -0.8, nzq * 0.6], mulc(tc, 0.85));
          const k1 = 1.12, Ao = [C[0] + (A[0] - C[0]) * k1, C[1] + (A[1] - C[1]) * k1], Bo = [C[0] + (Bq[0] - C[0]) * k1, C[1] + (Bq[1] - C[1]) * k1];
          corb.quad(P3(Ao[0], Ao[1], yT), P3(Bo[0], Bo[1], yT), P3(Bo[0], Bo[1], yT + 0.35), P3(Ao[0], Ao[1], yT + 0.35), [nxq, 0, nzq], tc);
          corb.quad(P3(A[0], A[1], yT - 0.01), P3(Bq[0], Bq[1], yT - 0.01), P3(Bo[0], Bo[1], yT), P3(Ao[0], Ao[1], yT), [nxq * 0.5, -0.8, nzq * 0.5], mulc(tc, 0.8));
          corb.quad(P3(A[0], A[1], floors[1].y0 - 0.25), P3(Bq[0], Bq[1], floors[1].y0 - 0.25), P3(Bq[0], Bq[1], floors[1].y0 + 0.05), P3(A[0], A[1], floors[1].y0 + 0.05), [nxq, 0, nzq], tc);
          // bell-shaped copper cupola + lantern spike
          const rm2 = mb('roof:seam'), rc = S.turretCol || S.roofCol, prof = [[1.14, 0.35], [1.0, 0.9], [0.72, 1.9], [0.5, 2.6], [0.42, 2.95], [0.2, 3.6], [0.0, 5.4]];
          for (let j = 0; j + 1 < prof.length; j++) {
            const [ra, ha] = prof[j], [rb, hb] = prof[j + 1];
            const pa = [C[0] + (A[0] - C[0]) * ra, yT + ha, C[1] + (A[1] - C[1]) * ra], pb = [C[0] + (Bq[0] - C[0]) * ra, yT + ha, C[1] + (Bq[1] - C[1]) * ra];
            const pc = [C[0] + (Bq[0] - C[0]) * rb, yT + hb, C[1] + (Bq[1] - C[1]) * rb], pd = [C[0] + (A[0] - C[0]) * rb, yT + hb, C[1] + (A[1] - C[1]) * rb];
            const sl = (ra - rb) * r / Math.max(0.01, hb - ha), nl = Math.hypot(1, sl);
            const shade = j === 3 ? 0.75 : 1;
            if (rb > 0.001) rm2.quad(pa, pb, pc, pd, [nxq / nl * (sl > 0 ? 1 : 1), 1 / nl * Math.sign(sl || 1), nzq / nl], mulc(rc, shade), [[q * L2, ha * 2], [(q + 1) * L2, ha * 2], [(q + 1) * L2 * rb / ra, hb * 2], [q * L2 * rb / ra, hb * 2]]);
            else rm2.tri3(pa, pb, pc, [nxq / nl, 1 / nl, nzq / nl], rc, [[q * L2, ha], [(q + 1) * L2, ha], [(q + 0.5) * L2, hb]]);
          }
        }
        STATS.turret = (STATS.turret || 0) + 1;
        const Tm = bx('metal'); Tm.add(C[0], yT + 5.0, C[1], 1, 0, 0, 1, 0.08, 1.6, 0.08, [0.55, 0.45, 0.2]);
        Tm.add(C[0], yT + 5.5, C[1] - 0.09, 1, 0, 0, 1, 0.18, 0.18, 0.18, [0.6, 0.48, 0.18]);
      }
    }

    // ---- sweeps (plinth, belts, cornice)
    const sweep = (profile, colr, gapsOf, matKey) => {
      const tmm = mb(matKey || 'trim');
      for (let i = 0; i < n; i++) {
        const e = E[i]; if (e.party || e.L < 0.3) continue;
        const prevOk = !E[(i - 1 + n) % n].party, nextOk = !E[(i + 1) % n].party;
        const gaps = gapsOf ? (e.doorGaps || []) : [];
        let ivs = [[0, e.L]];
        for (const [g0, g1] of gaps) { const nv = []; for (const [a, b] of ivs) { if (g1 <= a || g0 >= b) nv.push([a, b]); else { if (g0 > a) nv.push([a, g0]); if (g1 < b) nv.push([g1, b]); } } ivs = nv; }
        for (const [u0, u1] of ivs) {
          const mS = u0 < 1e-6 && prevOk, mE = u1 > e.L - 1e-6 && nextOk;
          const pt = (u, o, yy, atStart) => {
            if (atStart && mS) { const m = mit[i]; return [e.ax + m[0] * o, yy, e.az + m[1] * o]; }
            if (!atStart && mE) { const m = mit[(i + 1) % n]; const bx2 = ring[(i + 1) % n][0], bz2 = -ring[(i + 1) % n][1]; return [bx2 + m[0] * o, yy, bz2 + m[1] * o]; }
            return P(e, u, yy, o);
          };
          for (let k = 0; k + 1 < profile.length; k++) {
            const [o0, y0] = profile[k], [o1, y1] = profile[k + 1];
            let no = (y1 - y0), ny = -(o1 - o0); const l = Math.hypot(no, ny) || 1; no /= l; ny /= l;
            const nrm = [no * e.nx, ny, no * e.nz];
            const c = mulc(colr, ny < -0.5 ? 0.78 : ny > 0.5 ? 1.0 : 0.95);
            const uvq = matKey ? [[e.s0 + u0, y0 + o0], [e.s0 + u1, y0 + o0], [e.s0 + u1, y1 + o1], [e.s0 + u0, y1 + o1]] : null;
            tmm.quad(pt(u0, o0, y0, true), pt(u1, o0, y0, false), pt(u1, o1, y1, false), pt(u0, o1, y1, true), nrm, c, uvq);
          }
          // end caps
          for (const [u, atStart, ok] of [[u0, true, mS], [u1, false, mE]]) {
            if (ok) continue;
            const nn = atStart ? [-e.tx, 0, -e.tz] : [e.tx, 0, e.tz];
            for (let k = 1; k + 1 < profile.length; k++) tmm.tri3(P(e, u, profile[0][1], profile[0][0]), P(e, u, profile[k][1], profile[k][0]), P(e, u, profile[k + 1][1], profile[k + 1][0]), nn, mulc(colr, 0.9));
          }
        }
      }
    };
    // plinth
    const ph = floors[0].y0 - baseY + S.plinthH;
    sweep([[0, bottom], [S.plinthOut, bottom], [S.plinthOut, baseY + ph], [0, baseY + ph + S.plinthOut]], S.plinthCol, true, 'wall:' + (S.plinthKind || 'ashlar'));
    // belt courses
    for (const bf of S.belts) {
      if (bf >= floors.length) continue; const yb = floors[bf].y0 - 0.05;
      sweep([[0, yb - 0.04], [0.11, yb], [0.11, yb + 0.22], [0, yb + 0.26]], S.beltCol || S.trimCol);
    }
    if (S.floorBands) for (let f = 1; f < floors.length; f++) { if (S.belts.includes(f)) continue; const yb = floors[f].y0 - 0.12; sweep([[0, yb], [0.05, yb], [0.05, yb + 0.14], [0, yb + 0.14]], S.beltCol || S.trimCol); }
    // cornice
    const cy = S.roof === 'flat' ? wallTop : eaveY;
    if (S.cornice) sweep(S.cornice.map(([o, d]) => [o, cy + d]), S.corniceCol || S.trimCol);
    // modillions / dentils under the cornice
    if (S.modillions && S.cornice) {
      const T = bx('trim'), md = S.modillions, mc = mulc(S.corniceCol || S.trimCol, 0.97);
      for (const e of E) {
        if (e.party || e.L < 2) continue;
        const cnt = Math.floor((e.L - 0.6) / md.step);
        for (let k = 0; k <= cnt; k++) { const u = 0.3 + k * (e.L - 0.6) / Math.max(1, cnt); const p = P(e, u, cy + md.y, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, md.w, md.h, md.d, mc); }
      }
    }

    // ---- frieze ornament: raised panels / medallions per bay in the frieze zone, brick dentils, balustrade
    if (S.friezePanels || S.balustrade) {
      const T = bx('trim'), tm3 = mb('trim'), fy0 = floors[floors.length - 1].y1, fy1 = cy - (S.cornice ? 0.62 : 0), fh2 = fy1 - fy0;
      for (const e of E) {
        if (e.party || e.L < 3) continue;
        const nb2 = Math.max(1, Math.round((e.L - 2 * S.cornerMargin) / S.bay)), bw2 = (e.L - 2 * S.cornerMargin) / nb2;
        if (S.friezePanels && fh2 > 0.3) for (let k = 0; k < nb2; k++) {
          const u = S.cornerMargin + (k + 0.5) * bw2, ym = fy0 + fh2 / 2;
          if (S.friezePanels === 'panel') { const p = P(e, u, ym - fh2 * 0.32, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, bw2 * 0.6, fh2 * 0.64, 0.035, mulc(S.trimCol, 0.97)); }
          else { // medallion: round boss in a wreath, garland drops either side
            const rr = Math.min(0.3, fh2 * 0.42);
            disc(tm3, e, u, ym, rr, 0.05, mulc(S.trimCol, 0.95)); disc(tm3, e, u, ym, rr * 0.62, 0.1, S.trimCol);
            for (const sg of [-1, 1]) { const p = P(e, u + sg * (rr + 0.35), ym - 0.02, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 0.5, 0.09, 0.04, mulc(S.trimCol, 0.95)); }
          }
          if (k < nb2 - 1 && S.friezePanels === 'medallion') { const p = P(e, S.cornerMargin + (k + 1) * bw2, fy0, 0); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 0.3, fh2, 0.06, mulc(S.trimCol, 0.9)); } // triglyph-like consoles
        }
        if (S.balustrade) { // pedestal, balusters, rail, posts on the cornice
          const yb = cy + 0.07, d0 = -0.05;
          const add = (u, y, w, h, d, c, dd = d0) => { const p = P(e, u, y, dd); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, w, h, d, c); };
          add(e.L / 2, yb, e.L, 0.16, 0.36, S.trimCol); add(e.L / 2, yb + 0.76, e.L, 0.12, 0.4, S.trimCol, -0.07);
          const nbal = Math.floor(e.L / 0.3);
          for (let q = 0; q < nbal; q++) { const u = (q + 0.5) * e.L / nbal; add(u, yb + 0.16, 0.13, 0.6, 0.13, mulc(S.trimCol, 0.96), d0 + 0.11); }
          for (let k = 0; k <= nb2; k++) add(Math.min(e.L - 0.25, Math.max(0.25, S.cornerMargin + k * bw2)), yb, 0.42, 0.95, 0.42, S.trimCol, -0.08);
        }
      }
    }
    // ---- roof
    roof(B, S, E, ring, mit, eaveY, wallTop, R, mb, bx);
    // ---- landmark-specific extras (towers, canopies, pavilions)
    if (S.bespoke) { try { bespoke(S.bespoke, { S, E, ring, mit, floors, eaveY, wallTop, baseY, bottom, mb, bx, P, wq, wallBox, opening, wallCol, R, n, cx, cz: -cn, area, disc, mulc, heightAt }); } catch (err) { console.warn('bespoke', name, err); } }

    // ---- bookkeeping
    const poly = ring.map(([x, nn]) => [x, -nn]), xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
    for (const pl of (S._colliders || [poly])) { const xs2 = pl.map(p => p[0]), zs2 = pl.map(p => p[1]); colliders.push({ id, poly: pl, minx: Math.min(...xs2), maxx: Math.max(...xs2), minz: Math.min(...zs2), maxz: Math.max(...zs2), y: baseY, top: wallTop, name, style: S.style + (S.era !== undefined ? S.era : '') }); }
    if (name) named.push({ name, x: cx, z: -cn, y: baseY });
    return wins;
  }

  // ---------------------------------------------------------------- roofs
  function roof(B, S, E, ring, mit, eaveY, wallTop, R, mb, bx) {
    const n = ring.length;
    if (S.roof === 'flat') {
      // coping on parapet + inner face, deck, rooftop plant
      const tm = mb('trim'), cc = S.copingCol;
      for (let i = 0; i < n; i++) {
        const e = E[i], a = i, b = (i + 1) % n;
        const pa = (o, yy) => [ring[a][0] + mit[a][0] * o, yy, -ring[a][1] + mit[a][1] * o], pb = (o, yy) => [ring[b][0] + mit[b][0] * o, yy, -ring[b][1] + mit[b][1] * o];
        const pr = [[-0.3, eaveY + 0.15], [-0.3, wallTop], [0.05, wallTop + 0.04], [0.05, wallTop - 0.08], [0, wallTop - 0.1]];
        for (let k = 0; k + 1 < pr.length; k++) {
          const [o0, y0] = pr[k], [o1, y1] = pr[k + 1]; let no = (y1 - y0), ny = -(o1 - o0); const l = Math.hypot(no, ny) || 1;
          // this profile runs from inside to outside, so its outward normal is the mirrored one
          no = -no / l; ny = -ny / l;
          const c = k === 0 ? mulc(S.wallCol, 0.75) : mulc(cc, ny > 0.5 ? 1 : 0.85);
          tm.quad(pa(o0, y0), pb(o0, y0), pb(o1, y1), pa(o1, y1), [no * e.nx, ny, no * e.nz], c);
        }
      }
      const rm = mb('roof:flat'), yy = eaveY + 0.15;
      const tris = THREE.ShapeUtils.triangulateShape(ring.map(p => new THREE.Vector2(p[0], p[1])), []);
      const ids = ring.map(p => rm.vert(p[0], yy, -p[1], 0, 1, 0, S.flatCol, p[0], p[1]));
      for (const [i0, i1, i2] of tris) {
        const a = ring[i0], b = ring[i1], c = ring[i2];
        if (triFlip([a[0], 0, -a[1]], [b[0], 0, -b[1]], [c[0], 0, -c[1]], [0, 1, 0])) rm.tri(ids[i0], ids[i2], ids[i1]); else rm.tri(ids[i0], ids[i1], ids[i2]);
      }
      const area = Math.abs(polyArea(ring));
      if (area > 150) {
        const T = bx('metal'), cx = ring.reduce((s, p) => s + p[0], 0) / n, cn = ring.reduce((s, p) => s + p[1], 0) / n;
        const k = Math.min(6, 1 + Math.floor(area / 350));
        for (let j = 0; j < k; j++) {
          const px = cx + (R() - 0.5) * Math.sqrt(area) * 0.6, pn = cn + (R() - 0.5) * Math.sqrt(area) * 0.6;
          if (!pointIn(px, pn, ring)) continue;
          let ok = true; for (let i = 0; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; if (segDist(px, pn, a[0], a[1], b[0], b[1]) < 2.5) { ok = false; break; } } if (!ok) continue;
          const yaw = R() * Math.PI, w = 1.4 + R() * 2.2, d = 1.2 + R() * 1.8, h = 0.8 + R() * 1.4;
          T.add(px, yy, -pn - d / 2 * 0, Math.cos(yaw), Math.sin(yaw), -Math.sin(yaw), Math.cos(yaw), w, h, d, [0.22, 0.23, 0.24]);
        }
      }
      return;
    }
    // ---- gabled rectangle
    if (S.gable && n === 4 && !S.stepGable) {
      const Ls = E.map(e => e.L), long = Ls[0] + Ls[2] >= Ls[1] + Ls[3] ? 0 : 1;
      const eA = E[long], eB = E[long + 2], sA = E[long + 1], sB = E[(long + 3) % 4];
      const half = (sA.L + sB.L) / 4, rise = Math.min(half * S.gableSlope, 7), ov = S.overhang;
      const yE = eaveY + 0.05, yR = yE + rise + ov * S.gableSlope * 0;
      const rm = mb('roof:' + S.roofKind), wmk = mb('wall:' + S.wallKind), tmm = mb('trim');
      // ridge endpoints: midpoints of the short edges, extended by ov
      const mid = (e) => [e.ax + e.tx * e.L / 2, e.az + e.tz * e.L / 2];
      const m1 = mid(sA), m2 = mid(sB); const rx = m2[0] - m1[0], rz = m2[1] - m1[1], rl = Math.hypot(rx, rz) || 1; const ux = rx / rl, uz = rz / rl;
      const R1 = [m1[0] - ux * ov, yR, m1[1] - uz * ov], R2 = [m2[0] + ux * ov, yR, m2[1] + uz * ov];
      for (const e of [eA, eB]) {
        // eave line: the long edge pushed out by ov and extended by ov at both ends
        const a = [e.ax + e.nx * ov, e.az + e.nz * ov], b = [e.ax + e.tx * e.L + e.nx * ov, e.az + e.tz * e.L + e.nz * ov];
        const da = (p) => (p[0] - R1[0]) * ux + (p[1] - R1[2]) * uz; // project on ridge
        const ea = [a[0] - e.tx * ov, yE - ov * S.gableSlope, a[1] - e.tz * ov], eb = [b[0] + e.tx * ov, yE - ov * S.gableSlope, b[1] + e.tz * ov];
        // match ridge ends to eave ends by projection order
        const r1 = da([ea[0], ea[2]]) < da([eb[0], eb[2]]) ? [R1, R2] : [R2, R1];
        const nrm = (() => { const X = [eb[0] - ea[0], eb[1] - ea[1], eb[2] - ea[2]], Y = [r1[0][0] - ea[0], r1[0][1] - ea[1], r1[0][2] - ea[2]]; let c = [X[1] * Y[2] - X[2] * Y[1], X[2] * Y[0] - X[0] * Y[2], X[0] * Y[1] - X[1] * Y[0]]; const l = Math.hypot(...c) || 1; c = c.map(v => v / l); if (c[1] < 0) c = c.map(v => -v); return c; })();
        const sl = Math.hypot(half + ov, rise + ov * S.gableSlope);
        rm.quad(ea, eb, r1[1], r1[0], nrm, S.roofCol, [[0, 0], [e.L + 2 * ov, 0], [e.L + 2 * ov, sl], [0, sl]]);
        // fascia along the eave
        tmm.quad(ea, eb, [eb[0], eb[1] - 0.2, eb[2]], [ea[0], ea[1] - 0.2, ea[2]], [e.nx, 0, e.nz], S.fasciaCol);
        // soffit
        tmm.quad([ea[0], ea[1] - 0.2, ea[2]], [eb[0], eb[1] - 0.2, eb[2]], [eb[0] - e.nx * ov, eaveY - 0.15, eb[2] - e.nz * ov], [ea[0] - e.nx * ov, eaveY - 0.15, ea[2] - e.nz * ov], [0, -1, 0], mulc(S.soffitCol, 0.8));
      }
      // gable triangles (wall material) with a small attic window
      for (const e of [sA, sB]) {
        const a = [e.ax, eaveY, e.az], b = [e.ax + e.tx * e.L, eaveY, e.az + e.tz * e.L], m = [e.ax + e.tx * e.L / 2, yE + rise, e.az + e.tz * e.L / 2];
        const c = mulc(S.wallCol, S.tint);
        wmk.tri3(a, b, m, [e.nx, 0, e.nz], c, [[e.s0, eaveY], [e.s0 + e.L, eaveY], [e.s0 + e.L / 2, yE + rise]]);
        // rake boards
        const T = bx('trim');
        for (const [p0, p1] of [[a, m], [m, b]]) {
          const X = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]]; const Z = [e.nx * 0.12, 0, e.nz * 0.12];
          let Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]]; const yl = Math.hypot(...Y) || 1; Y = Y.map(v => v / yl * 0.22); if (Y[1] < 0) Y = Y.map(v => -v);
          const O = [(p0[0] + p1[0]) / 2 - Y[0] * 0.2, (p0[1] + p1[1]) / 2 + 0.02, (p0[2] + p1[2]) / 2 - Y[2] * 0.2];
          const cx2 = X[1] * Y[2] - X[2] * Y[1], cy2 = X[2] * Y[0] - X[0] * Y[2], cz2 = X[0] * Y[1] - X[1] * Y[0];
          if (cx2 * Z[0] + cy2 * Z[1] + cz2 * Z[2] < 0) T.addBasis([O[0] + Z[0], O[1], O[2] + Z[2]], X, Y, Z.map(v => -v), S.fasciaCol); else T.addBasis(O, X, Y, Z, S.fasciaCol);
        }
      }
      // ridge cap
      if (S.ridgeCol) { const T = bx('trim'); const X = [R2[0] - R1[0], 0, R2[2] - R1[2]]; T.add((R1[0] + R2[0]) / 2 + uz * 0.15, yR - 0.05, (R1[2] + R2[2]) / 2 - ux * 0.15, ux, uz, -uz, ux, rl + 2 * ov, 0.16, 0.3, S.ridgeCol); }
      return;
    }
    // ---- pitched (hip / mansard / steep) via straight skeleton on an eave ring
    const ov = S.overhang, fh = 0.24;
    const off = ring.map((p, i) => [p[0] + mit[i][0] * ov, p[1] - mit[i][1] * ov]);
    const tm = mb('trim');
    for (let i = 0; i < n; i++) {
      const e = E[i], j = (i + 1) % n;
      const A0 = [ring[i][0], eaveY, -ring[i][1]], B0 = [ring[j][0], eaveY, -ring[j][1]], A1 = [off[i][0], eaveY, -off[i][1]], B1 = [off[j][0], eaveY, -off[j][1]];
      tm.quad(A0, B0, B1, A1, [0, -1, 0], mulc(S.soffitCol, 0.8));
      tm.quad(A1, B1, [B1[0], eaveY + fh, B1[2]], [A1[0], eaveY + fh, A1[2]], [e.nx, 0, e.nz], S.fasciaCol);
    }
    let res = null;
    try { res = SkeletonBuilder.buildFromPolygon([[...off, off[0]]]); } catch (err) { res = null; }
    if (!res || !res.polygons || !res.polygons.length) { skelFail++; S.roof = 'flat'; return roof(B, S, E, ring, mit, eaveY - 0.0, eaveY + 0.6, R, mb, bx); }
    skelOk++;
    const g = S.roofProfile; // {breaks:[z...], f(z)}
    const rm = mb('roof:' + S.roofKind), base = eaveY + fh;
    // gables on any footprint: hip-end triangles of narrow wing ends become vertical gables (apex pulled out to the eave line)
    const gables = new Map();
    if (S.gable) {
      const deg = new Map(); res.polygons.forEach(pl => pl.forEach(i => deg.set(i, (deg.get(i) || 0) + 1)));
      const nearest = (p) => { let bj = -1, bd = 1e9; off.forEach((q, j) => { const d = Math.hypot(q[0] - p[0], q[1] - p[1]); if (d < bd) { bd = d; bj = j; } }); return bd < 0.05 ? bj : -1; };
      res.polygons.forEach((pl, fi) => {
        if (pl.length !== 3) return;
        const low = pl.filter(i => res.vertices[i][2] < 1e-3), ap = pl.find(i => res.vertices[i][2] >= 1e-3);
        if (low.length !== 2 || ap === undefined || deg.get(ap) > 3) return;
        const A = res.vertices[low[0]], Bv = res.vertices[low[1]], V = res.vertices[ap], L2 = Math.hypot(Bv[0] - A[0], Bv[1] - A[1]);
        if (L2 < 3 || L2 > 18) return;
        const ja = nearest(A), jb = nearest(Bv); if (ja < 0 || jb < 0) return;
        const i = (ja + 1) % n === jb ? ja : (jb + 1) % n === ja ? jb : -1; if (i < 0 || E[i].party) return;
        const t = ((V[0] - A[0]) * (Bv[0] - A[0]) + (V[1] - A[1]) * (Bv[1] - A[1])) / (L2 * L2);
        res.vertices[ap] = [A[0] + (Bv[0] - A[0]) * t, A[1] + (Bv[1] - A[1]) * t, V[2]];
        gables.set(fi, { i, ap });
      });
    }
    let ridge = [], maxZ = 0; for (const v of res.vertices) maxZ = Math.max(maxZ, v[2]);
    for (const [fi, poly] of res.polygons.entries()) {
      if (gables.has(fi)) continue;
      let pts = poly.map(i => res.vertices[i]);
      // split at profile breakpoints so every piece is planar
      let pieces = [pts];
      for (const bz of g.breaks) {
        const np = [];
        for (const pc of pieces) { const lo = clipZ(pc, bz, true), hi = clipZ(pc, bz, false); if (lo.length >= 3) np.push(lo); if (hi.length >= 3) np.push(hi); }
        pieces = np;
      }
      for (const pc of pieces) {
        const P3 = pc.map(v => [v[0], base + g.f(v[2]), -v[1]]);
        if (P3.length < 3) continue;
        // plane normal
        let nx = 0, ny = 0, nz = 0;
        for (let k = 0; k < P3.length; k++) { const a = P3[k], b = P3[(k + 1) % P3.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); }
        let l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; if (ny < 0) { nx = -nx; ny = -ny; nz = -nz; }
        // uv basis: u along contour (horizontal), v up the slope
        let ux = -nz, uz = nx; const ul = Math.hypot(ux, uz); if (ul < 1e-4) { ux = 1; uz = 0; } else { ux /= ul; uz /= ul; }
        const vx = ny * uz - 0, vy = nz * ux - nx * uz, vz = 0 - ny * ux; // n x u
        const flat = ny > 0.98;
        const col = mulc(S.roofCol, flat ? 0.9 : (0.92 + 0.08 * Math.abs(nx)));
        const ids = P3.map(p => rm.vert(p[0], p[1], p[2], nx, ny, nz, col, p[0] * ux + p[2] * uz, p[0] * vx + p[1] * vy + p[2] * vz));
        const tris = THREE.ShapeUtils.triangulateShape(pc.map(v => new THREE.Vector2(v[0], v[1])), []);
        for (const [i0, i1, i2] of tris) {
          const a = P3[i0], b = P3[i1], c = P3[i2];
          const cy2 = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
          if (cy2 >= 0) rm.tri(ids[i0], ids[i1], ids[i2]); else rm.tri(ids[i0], ids[i2], ids[i1]);
        }
      }
      for (const v of pts) if (v[2] > 1.5) ridge.push(v);
    }
    for (const { i, ap } of gables.values()) {
      const e = E[i], V = res.vertices[ap], zA = V[2];
      const ua = (V[0] - e.ax) * e.tx + (-V[1] - e.az) * e.tz, yA = base + g.f(zA);
      const wk = mb('wall:' + S.wallKind), c = mulc(S.wallCol, S.tint), P = (u, y, d = 0) => [e.ax + e.tx * u + e.nx * d, y, e.az + e.tz * u + e.nz * d];
      // outline: corner -> (profile breaks) -> apex -> ... -> other corner, height from the roof profile
      const side = (u0) => { const pts = []; for (const bz of g.breaks) if (bz > 0 && bz < zA) { const t2 = bz / zA; pts.push([u0 + (ua - u0) * t2, base + g.f(bz)]); } return pts; };
      const outl = [[0, eaveY], ...side(0), [ua, yA], ...side(e.L).reverse(), [e.L, eaveY]];
      if (!S.stepGable) {
        for (let k = 1; k + 1 < outl.length; k++) wk.tri3(P(outl[0][0], outl[0][1]), P(outl[k][0], outl[k][1]), P(outl[k + 1][0], outl[k + 1][1]), [e.nx, 0, e.nz], c, [[e.s0 + outl[0][0], outl[0][1]], [e.s0 + outl[k][0], outl[k][1]], [e.s0 + outl[k + 1][0], outl[k + 1][1]]]);
        // small round attic window
        if (yA - eaveY > 3.2) { const tm4 = mb('trim'); disc(tm4, e, ua, eaveY + (yA - eaveY) * 0.42, 0.42, 0.06, S.trimCol); disc(tm4, e, ua, eaveY + (yA - eaveY) * 0.42, 0.3, 0.08, [0.05, 0.06, 0.08]); }
      } else { // crow-stepped gable: brick blocks rising above the roof planes, each step coped
        const T = bx('trim'), rise = yA - eaveY, N = Math.max(4, Math.min(9, Math.round(rise / 0.9))), hgt = rise / N;
        const halfAt = (y) => { const f = 1 - (y - eaveY) / rise; return Math.max(0.35, f * e.L / 2); };
        for (let k = 0; k < N + 1; k++) {
          const y0 = eaveY + k * hgt, y1 = k === N ? y0 + hgt * 0.8 : y0 + hgt + 0.35, hw = k === N ? 0.45 : halfAt(y0 + hgt) + 0.32, u0 = ua - hw, u1 = ua + hw, dIn = -0.55;
          const q = (a, b, cc, d, nn) => wk.quad(a, b, cc, d, nn, c, [[e.s0 + u0, y0], [e.s0 + u1, y0], [e.s0 + u1, y1], [e.s0 + u0, y1]]);
          q(P(Math.max(0, u0), y0), P(Math.min(e.L, u1), y0), P(Math.min(e.L, u1), y1), P(Math.max(0, u0), y1), [e.nx, 0, e.nz]);
          q(P(u0, y0, dIn), P(u0, y0), P(u0, y1), P(u0, y1, dIn), [-e.tx, 0, -e.tz]);
          q(P(u1, y0), P(u1, y0, dIn), P(u1, y1, dIn), P(u1, y1), [e.tx, 0, e.tz]);
          q(P(u1, y0, dIn), P(u0, y0, dIn), P(u0, y1, dIn), P(u1, y1, dIn), [-e.nx, 0, -e.nz]);
          const p = P(ua, y1, dIn - 0.04); T.add(p[0], p[1], p[2], e.tx, e.tz, e.nx, e.nz, 2 * hw + 0.1, 0.1, -dIn + 0.12, S.trimCol);
        }
      }
    }
    // ridge and hip caps along interior skeleton edges
    if (S.ridgeCol) {
      const T = bx('trim'), seen = new Set(), rw = S.roofKind === 'tile' ? 0.3 : 0.18, rh = S.roofKind === 'tile' ? 0.16 : 0.1;
      for (const poly of res.polygons) for (let q = 0; q < poly.length; q++) {
        const ia = poly[q], ib = poly[(q + 1) % poly.length], key = ia < ib ? ia + '_' + ib : ib + '_' + ia;
        if (seen.has(key)) continue; seen.add(key);
        const va = res.vertices[ia], vb = res.vertices[ib];
        if (va[2] < 1e-3 && vb[2] < 1e-3) continue;           // eave edge
        // split at profile breakpoints (bent hips on mansards)
        const ts = [0, 1]; for (const bz of g.breaks) { const t2 = (bz - va[2]) / ((vb[2] - va[2]) || 1e-9); if (t2 > 0.01 && t2 < 0.99) ts.push(t2); } ts.sort((p2, q2) => p2 - q2);
        for (let w2 = 0; w2 + 1 < ts.length; w2++) {
          const at = (t2) => { const x = va[0] + (vb[0] - va[0]) * t2, nn = va[1] + (vb[1] - va[1]) * t2, z = va[2] + (vb[2] - va[2]) * t2; return [x, base + g.f(z), -nn]; };
          const A = at(ts[w2]), Bp = at(ts[w2 + 1]);
          const X = [Bp[0] - A[0], Bp[1] - A[1], Bp[2] - A[2]], len = Math.hypot(...X); if (len < 0.3) continue;
          let Z = [-X[2], 0, X[0]]; const zl = Math.hypot(Z[0], Z[2]) || 1; Z = [Z[0] / zl * rw, 0, Z[2] / zl * rw];
          // Y = Z x X normalised (up-ish)
          let Y = [Z[1] * X[2] - Z[2] * X[1], Z[2] * X[0] - Z[0] * X[2], Z[0] * X[1] - Z[1] * X[0]]; const yl = Math.hypot(...Y) || 1; if (Y[1] < 0) Y = Y.map(v => -v);
          Y = Y.map(v => v / yl * rh);
          const O = [(A[0] + Bp[0]) / 2 - Z[0] / 2 - Y[0] * 0.4, (A[1] + Bp[1]) / 2 - Z[1] / 2 - Y[1] * 0.4, (A[2] + Bp[2]) / 2 - Z[2] / 2 - Y[2] * 0.4];
          // make the basis right-handed (X, Y, Z)
          const cx2 = X[1] * Y[2] - X[2] * Y[1], cy2 = X[2] * Y[0] - X[0] * Y[2], cz2 = X[0] * Y[1] - X[1] * Y[0];
          if (cx2 * Z[0] + cy2 * Z[1] + cz2 * Z[2] < 0) { const O2 = [O[0] + Z[0], O[1] + Z[1], O[2] + Z[2]]; T.addBasis(O2, X, Y, Z.map(v => -v), S.ridgeCol); }
          else T.addBasis(O, X, Y, Z, S.ridgeCol);
        }
      }
    }
    // chimneys near the ridge
    if (S.chimneys && ridge.length) {
      const T = bx('trim'), k = Math.min(S.chimneys, ridge.length);
      for (let j = 0; j < k; j++) {
        const v = ridge[Math.floor(R() * ridge.length)], yb = base + g.f(v[2]);
        const ox = (R() - 0.5) * 2, on = (R() - 0.5) * 2, w = 0.7 + R() * 0.5;
        T.add(v[0] + ox, yb - 1.2, -(v[1] + on), 1, 0, 0, 1, w, 2.4, 0.55, S.chimneyCol);
        T.add(v[0] + ox, yb + 1.2, -(v[1] + on) - 0.06, 1, 0, 0, 1, w + 0.12, 0.12, 0.67, mulc(S.chimneyCol, 0.7));
      }
    }
    // dormers on long slopes
    if (S.dormers && maxZ > S.dormerZ + 3.2) {
      for (let i = 0; i < n; i++) {
        const e = E[i]; if (e.L < 9 || e.party) continue;
        const nd = Math.floor((e.L - 4) / S.dormerEvery);
        const slopeAt = g.f(S.dormerZ) ;
        for (let k = 0; k < nd; k++) {
          const u = 2 + (k + 0.5) * (e.L - 4) / nd;
          dormer(e, u, base, g, ov, S, mb, bx, R);
        }
      }
    }
  }

  function dormer(e, u, base, g, ov, S, mb, bx, R) {
    // a small gabled box sitting on the slope, front flush-ish with the eave line moved in by z0
    const z0 = S.dormerZ, w = 1.5, h = 1.5, depth = 2.2;
    const P = (_e, uu, yy, d) => [e.ax + e.tx * uu + e.nx * d, yy, e.az + e.tz * uu + e.nz * d];
    const d0 = ov - z0;                 // offset of dormer front relative to wall plane (negative = inside)
    const yb = base + g.f(z0);          // roof height at the dormer front
    const wm = mb('wall:' + S.dormerKind), c = S.dormerCol;
    const nO = [e.nx, 0, e.nz];
    // front wall with window
    const yTop = yb + h;
    wm.quad(P(e, u - w / 2, yb - 0.3, d0), P(e, u + w / 2, yb - 0.3, d0), P(e, u + w / 2, yTop, d0), P(e, u - w / 2, yTop, d0), nO, mulc(c, 0.95), [[0, 0], [w, 0], [w, h], [0, h]]);
    // cheeks
    for (const s of [-1, 1]) {
      const uu = u + s * w / 2, nn = [s * e.tx, 0, s * e.tz];
      wm.quad(P(e, uu, yb - 0.3, d0), P(e, uu, yb - 0.3, d0 - depth), P(e, uu, yTop, d0 - depth), P(e, uu, yTop, d0), nn, mulc(c, 0.8), [[0, 0], [depth, 0], [depth, h], [0, h]]);
    }
    // little pitched roof
    const rm = mb('roof:' + S.roofKind), rc = mulc(S.roofCol, 0.95), ry = yTop + 0.55;
    for (const s of [-1, 1]) {
      const a = P(e, u + s * (w / 2 + 0.15), yTop - 0.05, d0 + 0.2), b = P(e, u, ry, d0 + 0.2), c2 = P(e, u, ry, d0 - depth), d = P(e, u + s * (w / 2 + 0.15), yTop - 0.05, d0 - depth);
      const nn = [s * e.tx * 0.6 + e.nx * 0, 0.8, s * e.tz * 0.6];
      rm.quad(a, b, c2, d, nn, rc, [[0, 0], [1, 0], [1, 1], [0, 1]]);
    }
    // gable triangle
    wm.tri3(P(e, u - w / 2, yTop, d0), P(e, u + w / 2, yTop, d0), P(e, u, ry - 0.05, d0), nO, mulc(c, 0.95), [[0, 0], [w, 0], [w / 2, 0.5]]);
    // window
    const gm = mb('glass', GLASS_EX), ww = 0.9, wh = 1.05, wy = yb + 0.2, D = 0.12;
    const lit = R() < S.litP ? 1 : 0, seed = R();
    const ex = (a, b) => [a, b, ww, wh, 2, 2, lit, seed, 0, 0];
    const pts = [[u - ww / 2, wy, 0, 0], [u + ww / 2, wy, 1, 0], [u + ww / 2, wy + wh, 1, 1], [u - ww / 2, wy + wh, 0, 1]];
    const ids = pts.map(([uu, yy, a, b]) => { const p = P(e, uu, yy, d0 + 0.02); return gm.vert(p[0], p[1], p[2], e.nx, 0, e.nz, S.frameCol, 0, 0, ex(a, b)); });
    addQuadIdx(gm, ids, P(e, u - ww / 2, wy, 0), P(e, u + ww / 2, wy, 0), P(e, u - ww / 2, wy + wh, 0), nO);
  }

  // ---------------------------------------------------------------- finalize meshes
  const mats = {}; const getMat = (key) => {
    if (mats[key]) return mats[key];
    const [a, b] = key.split(':');
    let m;
    if (a === 'wall') m = wallMat(b); else if (a === 'roof') m = roofMat(b); else if (a === 'glass') m = glassMat(); else if (a === 'trim') m = trimMat(false);
    return (mats[key] = m);
  };
  const detail = [];
  for (const ch of out.chunks.values()) {
    for (const [key, m] of ch.mb) {
      if (m.empty) continue;
      const mesh = new THREE.Mesh(m.geometry(), getMat(key));
      mesh.castShadow = key !== 'glass'; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'bld:' + key;
      scene.add(mesh);
      if (key === 'glass') detail.push({ obj: mesh, cx: ch.cx, cz: ch.cz, far: 1400 });
    }
    for (const [key, bxs] of ch.bx) {
      if (!bxs.n) continue;
      const small = key.endsWith('S'), mesh = bxs.mesh(key.startsWith('metal') ? metalMat() : trimMat(true));
      mesh.castShadow = !small; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; mesh.name = 'bld:i:' + key;
      scene.add(mesh); detail.push({ obj: mesh, cx: ch.cx, cz: ch.cz, far: small ? 95 : 230 }); // perf: was 520
    }
  }
  // distance culling for small detail (per chunk), driven from main's per-frame hook list when available
  const cull = () => {
    const cam = window.__kth && window.__kth.camera; if (!cam) return;
    for (const d of detail) { const dd = Math.hypot(cam.position.x - d.cx, cam.position.z - d.cz); d.obj.visible = dd < d.far + CH * 0.71; }
  };
  if (window.__hooks) window.__hooks.push(cull);
  console.log(`buildings: ${colliders.length} footprints, ${nWin} openings, chunks ${out.chunks.size}, skeleton ok ${skelOk} / failed ${skelFail}, ${(performance.now() - t0).toFixed(0)} ms`, JSON.stringify(STATS));
  window.__bldStats = STATS;
  return { colliders, named, walls };
}

// ---------------------------------------------------------------- helpers
// detail-only box: everything under ~0.7 x 0.95 m, or slender pieces (two dimensions under 0.3 m: jambs, glazing bars, rails) up to 3.2 m long
function smallBox(w, h, d) {
  const a = [w, h, d].sort((p, q) => p - q);
  return (w < 0.7 && h < 0.95 && d < 0.5) || (a[1] < 0.3 && a[2] < 3.2);
}
// round boss on a wall: front fan at depth d plus rim, into a merged (trim) builder
function disc(m, e, u, y, r, d, c) {
  const N = 12, P = (uu, yy, dd) => [e.ax + e.tx * uu + e.nx * dd, yy, e.az + e.tz * uu + e.nz * dd], n0 = [e.nx, 0, e.nz];
  for (let k = 0; k < N; k++) {
    const a0 = k / N * Math.PI * 2, a1 = (k + 1) / N * Math.PI * 2;
    const p0 = P(u + Math.cos(a0) * r, y + Math.sin(a0) * r, d), p1 = P(u + Math.cos(a1) * r, y + Math.sin(a1) * r, d);
    m.tri3(P(u, y, d), p0, p1, n0, c);
    const am = (a0 + a1) / 2;
    m.quad(P(u + Math.cos(a0) * r, y + Math.sin(a0) * r, 0), P(u + Math.cos(a1) * r, y + Math.sin(a1) * r, 0), p1, p0, [Math.cos(am) * e.tx, Math.sin(am), Math.cos(am) * e.tz], mulc(c, 0.85));
  }
}
function triFlip(a, b, c, n) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const gx = uy * vz - uz * vy, gy = uz * vx - ux * vz, gz = ux * vy - uy * vx;
  return gx * n[0] + gy * n[1] + gz * n[2] < 0;
}
// ids in order (u0,ys),(u1,ys),(u1,ye),(u0,ye)
function addQuadIdx(m, ids, p00, p10, p01, n) {
  const flip = triFlip(p00, p10, p01, n);
  if (flip) { m.tri(ids[0], ids[2], ids[1]); m.tri(ids[0], ids[3], ids[2]); }
  else { m.tri(ids[0], ids[1], ids[2]); m.tri(ids[0], ids[2], ids[3]); }
}
// clip polygon (array of [x,y,z]) keeping z <= b (lo) or z >= b (hi)
function clipZ(poly, b, lo) {
  const out = [], n = poly.length, inside = (v) => lo ? v[2] <= b + 1e-9 : v[2] >= b - 1e-9;
  for (let i = 0; i < n; i++) {
    const A = poly[i], Bv = poly[(i + 1) % n], ia = inside(A), ib = inside(Bv);
    if (ia) out.push(A);
    if (ia !== ib) { const t = (b - A[2]) / (Bv[2] - A[2]); out.push([A[0] + (Bv[0] - A[0]) * t, A[1] + (Bv[1] - A[1]) * t, b]); }
  }
  return out;
}

// Replace runs of short, gently turning edges (curved facades) by chords of about one bay each,
// so every chord carries exactly one window column.
function resampleCurves(ring, bay) {
  const n = ring.length; if (n < 6) return ring;
  const smooth = ring.map((c, i) => {
    const p = ring[(i - 1 + n) % n], q = ring[(i + 1) % n];
    const a1 = Math.atan2(c[1] - p[1], c[0] - p[0]), a2 = Math.atan2(q[1] - c[1], q[0] - c[0]);
    const d = Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
    return d < 0.45 && Math.hypot(c[0] - p[0], c[1] - p[1]) < 7 && Math.hypot(q[0] - c[0], q[1] - c[1]) < 7;
  });
  const resamplePath = (pts, m) => { // m segments, returns interior points only
    const cum = [0]; for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
    const L = cum[cum.length - 1], out = []; let seg = 0;
    for (let q = 1; q < m; q++) { const s = L * q / m; while (seg < pts.length - 2 && cum[seg + 1] < s) seg++; const t = (s - cum[seg]) / ((cum[seg + 1] - cum[seg]) || 1); out.push([pts[seg][0] + (pts[seg + 1][0] - pts[seg][0]) * t, pts[seg][1] + (pts[seg + 1][1] - pts[seg][1]) * t]); }
    return out;
  };
  if (smooth.every(Boolean)) {
    let L = 0; for (let i = 0; i < n; i++) L += Math.hypot(ring[(i + 1) % n][0] - ring[i][0], ring[(i + 1) % n][1] - ring[i][1]);
    const m = Math.max(8, Math.round(L / bay)); if (m >= n) return ring;
    return [ring[0], ...resamplePath([...ring, ring[0]], m)];
  }
  const s0 = smooth.findIndex(v => !v);
  const R = [...ring.slice(s0), ...ring.slice(0, s0)], Sm = [...smooth.slice(s0), ...smooth.slice(0, s0)];
  const out = []; let i = 0;
  while (i < n) {
    out.push(R[i]);
    let j = i + 1; while (j < n && Sm[j]) j++;
    if (j - i - 1 >= 2) {
      const pts = []; for (let k = i; k <= j; k++) pts.push(R[k % n]);
      let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
      const m = Math.max(1, Math.round(L / bay));
      if (m < j - i) out.push(...resamplePath(pts, m)); else for (let k = i + 1; k < j; k++) out.push(R[k]);
    } else for (let k = i + 1; k < j; k++) out.push(R[k]);
    i = j;
  }
  return out.length >= 3 ? out : ring;
}
