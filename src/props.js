import * as THREE from 'three';
import { lampNight } from './winter.js';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { proj, hash, rng, pointInPoly } from './config.js';
import { heightAt, underClass, AREA, ground as GROUND } from './terrain.js';
import { Bucket } from './buildings.js';
import { instancedGLB, updateCulling } from './models.js';
import { CORE } from './landmarks.js';
import { translucentMaterial } from './textures.js';

const wind = { value: 0 };
export const windU = wind;
const std = (o) => new THREE.MeshStandardMaterial(o);
function paint(geo, color) { if (geo.attributes.uv) geo.deleteAttribute('uv'); const c = new THREE.Color(color), n = geo.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3); geo.setAttribute('color', new THREE.BufferAttribute(a, 3)); return geo; }
const ng = (g) => g.index ? g.toNonIndexed() : g;
const idx = (g) => { if (g.index) return g; g.deleteAttribute('uv'); return mergeVertices(g); };

// ---------- tree models ----------
function leafyTree(seed, palette, tall) {
  const R = rng(seed), parts = [];
  const trunk = ng(new THREE.CylinderGeometry(0.16, 0.28, 3.2 * tall, 7).translate(0, 1.6 * tall, 0)); parts.push(paint(trunk, 0x5a4332));
  const n = 16; const rad = 2.5 * tall;
  for (let i = 0; i < n; i++) {
    const u = R() * 2 - 1, a = R() * 6.283, r = Math.sqrt(1 - u * u) * (0.5 + 0.5 * R());
    let g = new THREE.IcosahedronGeometry((0.9 + R() * 0.8) * tall, 2); g.deleteAttribute('uv'); g.deleteAttribute('normal'); g = mergeVertices(g);
    const p = g.attributes.position; for (let k = 0; k < p.count; k++) { const x = p.getX(k), y = p.getY(k), z = p.getZ(k), nn = 1 + 0.16 * Math.sin(x * 5.1 + i) * Math.cos(z * 4.3 + y * 3.1 + i * 2); p.setXYZ(k, x * nn, y * nn * 0.85, z * nn); }
    g.translate(Math.cos(a) * r * rad * 0.8, 3.6 * tall + u * rad * 0.7 + 0.8 * tall, Math.sin(a) * r * rad * 0.8); g.computeVertexNormals();
    const col = new THREE.Color(palette[Math.floor(R() * palette.length)]); col.multiplyScalar(0.8 + 0.4 * (0.5 + u * 0.5)); parts.push(paint(g.toNonIndexed(), col));
  }
  return mergeGeometries(parts);
}
function spruce(seed) {
  const R = rng(seed), parts = [paint(ng(new THREE.CylinderGeometry(0.14, 0.22, 2, 6).translate(0, 1, 0)), 0x4d3a2b)];
  for (let i = 0; i < 6; i++) { const r = 2.0 - i * 0.28, g = ng(new THREE.ConeGeometry(r, 2.6, 8, 1).translate(0, 2.6 + i * 1.25, 0)); parts.push(paint(g, new THREE.Color(0x24502f).multiplyScalar(0.85 + R() * 0.3))); }
  return mergeGeometries(parts);
}
function windify(mat) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uWind = wind;
    sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      float hh = max(position.y - 2.4, 0.0);
      #ifdef USE_INSTANCING
        float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
      #else
        float ph = 0.0;
      #endif
      transformed.x += sin(uWind * 1.4 + ph + position.y * 0.6) * 0.045 * hh;
      transformed.z += cos(uWind * 1.1 + ph * 1.3 + position.x * 0.5) * 0.035 * hh;`);
  };
  return mat;
}

export function foliageMat(m, atlas) {
  const n = new THREE.MeshStandardMaterial({ vertexColors: true, map: atlas, alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9, metalness: 0 });
  n.name = m.name;
  n.onBeforeCompile = (sh) => {
    windShader(sh, 1.0);
    // canopy normals are baked spherically; keep them on back faces too (no flip) so cards light like one soft volume
    sh.fragmentShader = sh.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n if (vViewPosition.z < 3.2) discard;')   // never look through twigs at point-blank range
      .replace('normal *= faceDirection;', '')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += diffuseColor.rgb * 0.06;');
  };
  n.customProgramCacheKey = () => 'foliage';
  return translucentMaterial(n, 0.27);
}
function barkMat(m) { const n = std({ vertexColors: true, roughness: 0.95, metalness: 0 }); n.name = m.name; n.onBeforeCompile = (sh) => windShader(sh, 0.35); n.customProgramCacheKey = () => 'bark'; return n; }
function windShader(sh, amt) {
  sh.uniforms.uWind = wind;
  sh.vertexShader = 'uniform float uWind;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    float hh = max(position.y - 2.0, 0.0) * ${amt.toFixed(2)};
    #ifdef USE_INSTANCING
      float ph = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
    #else
      float ph = 0.0;
    #endif
    transformed.x += sin(uWind * 1.3 + ph + position.y * 0.5) * 0.035 * hh + sin(uWind * 4.1 + position.x * 2.0 + position.z) * 0.02 * hh;
    transformed.z += cos(uWind * 1.05 + ph * 1.3 + position.x * 0.4) * 0.028 * hh;`);
}

// ---------- small prop models ----------
function bikeGeo() {
  const parts = [], tubeCol = 0x2b2f36;
  for (const z of [-0.52, 0.52]) { const w = ng(new THREE.TorusGeometry(0.34, 0.025, 6, 20)); w.rotateY(Math.PI / 2); w.translate(0, 0.36, z); parts.push(paint(w, 0x15161a)); }
  const cyl = (x0, y0, z0, x1, y1, z1, r = 0.018, c = tubeCol) => { const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), d = b.clone().sub(a), g = ng(new THREE.CylinderGeometry(r, r, d.length(), 5)); g.rotateX(Math.PI / 2); g.lookAt(d); const m = new THREE.Matrix4().lookAt(new THREE.Vector3(), d, new THREE.Vector3(0, 1, 0)); g.applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()))); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return paint(g, c); };
  const cylY = (x0, y0, z0, x1, y1, z1, r, c) => { const a = new THREE.Vector3(x0, y0, z0), b = new THREE.Vector3(x1, y1, z1), d = b.clone().sub(a); const g = ng(new THREE.CylinderGeometry(r, r, d.length(), 5)); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize())); g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2); return paint(g, c); };
  parts.push(cylY(0, 0.36, -0.52, 0, 0.62, -0.1, 0.02, tubeCol), cylY(0, 0.36, 0.52, 0, 0.62, -0.1, 0.02, tubeCol), cylY(0, 0.62, -0.1, 0, 0.98, -0.42, 0.02, tubeCol), cylY(0, 0.36, 0.52, 0, 0.9, 0.52, 0.02, tubeCol));
  parts.push(paint(ng(new THREE.BoxGeometry(0.08, 0.05, 0.26).translate(0, 0.98, -0.08)), 0x111111), paint(ng(new THREE.BoxGeometry(0.5, 0.03, 0.03).translate(0, 1.02, 0.5)), 0x222222));
  return mergeGeometries(parts);
}
function lampGeo() {
  const parts = [paint(ng(new THREE.CylinderGeometry(0.06, 0.1, 6.2, 8).translate(0, 3.1, 0)), 0x3b3f45), paint(ng(new THREE.BoxGeometry(1.4, 0.07, 0.07).translate(0.6, 6.15, 0)), 0x3b3f45)];
  return mergeGeometries(parts);
}
const lampHeadGeo = () => ng(new THREE.BoxGeometry(0.55, 0.12, 0.25).translate(1.2, 6.08, 0));
function benchGeo() {
  const parts = [paint(ng(new THREE.BoxGeometry(1.7, 0.05, 0.45).translate(0, 0.45, 0)), 0x8a6a45), paint(ng(new THREE.BoxGeometry(1.7, 0.4, 0.04).translate(0, 0.75, -0.22).rotateX(-0.15)), 0x8a6a45)];
  for (const x of [-0.75, 0.75]) parts.push(paint(ng(new THREE.BoxGeometry(0.05, 0.45, 0.45).translate(x, 0.22, 0)), 0x2f3338));
  return mergeGeometries(parts);
}
const binGeo = () => mergeGeometries([paint(ng(new THREE.CylinderGeometry(0.22, 0.2, 0.8, 10).translate(0, 0.5, 0)), 0x2f4a3a), paint(ng(new THREE.CylinderGeometry(0.24, 0.24, 0.05, 10).translate(0, 0.92, 0)), 0x222222), paint(ng(new THREE.CylinderGeometry(0.03, 0.03, 0.2, 5).translate(0, 0.1, 0)), 0x222222)]);
const bollardGeo = () => mergeGeometries([paint(ng(new THREE.CylinderGeometry(0.09, 0.09, 0.9, 8).translate(0, 0.45, 0)), 0x6d7075), paint(ng(new THREE.CylinderGeometry(0.095, 0.095, 0.08, 8).translate(0, 0.78, 0)), 0xf0d030)]);
const rackGeo = () => { const p = []; for (let i = -2; i <= 2; i++) { const t = ng(new THREE.TorusGeometry(0.28, 0.02, 5, 10, Math.PI)); t.translate(i * 0.7, 0, 0); p.push(paint(t, 0x6b7076)); } return mergeGeometries(p); };

const TREE_PTS = [];
const nearTree = (x, z, r) => TREE_PTS.some(t => (t[0] - x) ** 2 + (t[1] - z) ** 2 < r * r);
function instanced(scene, geo, mat, list, opts = {}) {
  if (!list.length) return null;
  const root = new THREE.Group(), m = mat; m.name = m.name || 'Inst'; root.add(new THREE.Mesh(geo, m));
  return instancedGLB(scene, root, list.map(it => ({ ...it, tint: it.color })), { cast: opts.cast !== false, mapMat: () => m, tint: [m.name], maxDist: opts.maxDist ?? 600, chunk: opts.chunk ?? 60 });
}

export async function buildProps(scene, osm, osm2, world, hooks, models) {
  const ways = osm.elements.filter(e => e.geometry && e.tags).map(e => ({ t: e.tags, pts: e.geometry.map(p => proj(p.lat, p.lon)), id: e.id }));
  const ways2 = osm2.elements.filter(e => e.type === 'way' && e.geometry && e.tags).map(e => ({ t: e.tags, pts: e.geometry.map(p => proj(p.lat, p.lon)), id: e.id }));
  const nodes = osm2.elements.filter(e => e.type === 'node').map(e => ({ t: e.tags || {}, p: proj(e.lat, e.lon) }));

  // ----- segment index for roads/paths (clearance + orientation)
  const segs = [];
  for (const w of ways) if (w.t.highway) {
    const path = /footway|path|steps|pedestrian|cycleway|track/.test(w.t.highway), hw = path ? 1.2 : ({ service: 2.5, residential: 3.5, living_street: 3 }[w.t.highway] || 5.5);
    for (let i = 0; i < w.pts.length - 1; i++) segs.push({ a: w.pts[i], b: w.pts[i + 1], hw, path, type: w.t.highway });
  }
  const G = 24, grid = new Map(), gk = (i, j) => i * 100003 + j;
  for (const sg of segs) {
    const r = sg.hw + 6, i0 = Math.floor((Math.min(sg.a[0], sg.b[0]) - r) / G), i1 = Math.floor((Math.max(sg.a[0], sg.b[0]) + r) / G), j0 = Math.floor((Math.min(sg.a[1], sg.b[1]) - r) / G), j1 = Math.floor((Math.max(sg.a[1], sg.b[1]) + r) / G);
    if ((i1 - i0) * (j1 - j0) > 400) continue;
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = gk(i, j); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(sg); }
  }
  const nearestSeg = (x, z, pathOnly = false) => {
    let best = null, bd = 1e9; const cell = grid.get(gk(Math.floor(x / G), Math.floor(z / G))); if (!cell) return null;
    for (const s of cell) { if (pathOnly && !s.path) continue; const dx = s.b[0] - s.a[0], dz = s.b[1] - s.a[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - s.a[0]) * dx + (z - s.a[1]) * dz) / l2)), px = s.a[0] + dx * t, pz = s.a[1] + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = { s, d, ang: Math.atan2(dx, dz), px, pz }; } }
    return best;
  };
  const onRoad = (x, z, margin = 1) => { const n = nearestSeg(x, z); return n && n.d < n.s.hw + margin; };
  const blocked = (x, z, r) => world.colliders.some(c => !(x < c.minx - r || x > c.maxx + r || z < c.minz - r || z > c.maxz + r) && pointInPoly(x, z, c.poly));
  const ground = (x, z) => heightAt(x, z);

  // ======================= trees =======================
  const trees = [];
  for (const n of nodes) if (n.t.natural === 'tree') trees.push({ x: n.p[0], z: n.p[1], tags: n.t, leaf_type: n.t.leaf_type, kind: (hash(n.p[0] + ':' + n.p[1]) % 9 === 0) ? 'spruce' : 'leaf' });
  for (const w of ways2) if (w.t.natural === 'tree_row') for (let i = 0; i < w.pts.length - 1; i++) {
    const [a, b] = [w.pts[i], w.pts[i + 1]], L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.round(L / 7));
    for (let j = 0; j <= k; j++) trees.push({ x: a[0] + (b[0] - a[0]) * j / k, z: a[1] + (b[1] - a[1]) * j / k, kind: 'leaf' });
  }
  const regions = [...ways, ...ways2].filter(w => w.pts.length > 3 && (w.t.leisure === 'park' || w.t.leisure === 'garden' || w.t.landuse === 'grass' || w.t.natural === 'wood' || w.t.natural === 'scrub'));
  for (const w of regions) {
    const xs = w.pts.map(p => p[0]), zs = w.pts.map(p => p[1]), R = rng(w.id % 100003), wood = w.t.natural === 'wood' || w.t.natural === 'scrub';
    const area = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...zs) - Math.min(...zs)), want = Math.min(80, Math.floor(area / (wood ? 45 : 260)));
    let placed = 0;
    for (let tr = 0; tr < want * 6 && placed < want; tr++) {
      const x = Math.min(...xs) + R() * (Math.max(...xs) - Math.min(...xs)), z = Math.min(...zs) + R() * (Math.max(...zs) - Math.min(...zs));
      if (!pointInPoly(x, z, w.pts) || blocked(x, z, 3) || onRoad(x, z, 2.2)) continue;
      trees.push({ x, z, kind: (wood && R() < 0.45) ? 'spruce' : 'leaf' }); placed++;
    }
  }
  // forest / park landcover that only the city map knows (Lill-Jansskogen edge, Gärdet ...): jittered grid
  const forestPts = [];
  {
    const R = rng(4242); let nf = 0, np = 0;
    for (let z = AREA.z0 + 4; z < AREA.z1 - 4; z += 7.5) for (let x = AREA.x0 + 4; x < AREA.x1 - 4; x += 7.5) {
      const k = underClass(x, z); if (!k) continue;
      const jx = x + (R() - 0.5) * 6.5, jz = z + (R() - 0.5) * 6.5;
      if (underClass(jx, jz) !== k) continue;
      if (k === 1) forestPts.push([jx, jz]);
      if (k === 2 && R() > 0.1) continue;
      if (k === 1 && R() > 0.62) continue;
      if (blocked(jx, jz, 3) || onRoad(jx, jz, 2.4)) continue;
      trees.push({ x: jx, z: jz, kind: k === 1 && R() < 0.5 ? 'spruce' : 'leaf', wild: k === 1 }); k === 1 ? nf++ : np++;
    }
    console.log('underlay trees: forest', nf, 'park', np);
  }
  // avenue trees: lindens/maples on the verge of the bigger streets, both sides, ~13 m pitch
  {
    const have = (x, z, r) => trees.some(t => (t.x - x) ** 2 + (t.z - z) ** 2 < r * r);
    let added = 0;
    for (const w of ways) {
      if (!/^(primary|secondary|tertiary|residential)$/.test(w.t.highway || '') || w.t.tunnel || w.t.bridge) continue;
      const hw = ({ residential: 3.5 }[w.t.highway] || 5.5) + 3.2, R = rng(w.id % 99991 + 3);
      let acc = R() * 13;
      for (let i = 0; i < w.pts.length - 1; i++) {
        const a = w.pts[i], b = w.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        for (let d = 0; d < L; d += 1) {
          if ((acc += 1) < 13) continue; acc = 0;
          const cx = a[0] + dx * d / L, cz = a[1] + dz * d / L;
          if (Math.hypot(cx - 250, cz) > 600) continue;
          for (const sg of [1, -1]) for (const off of [hw - 1.2, hw, hw + 1.5, hw + 3]) {
            const x = cx + nx * off * sg, z = cz + nz * off * sg;
            const ns = nearestSeg(x, z); if (ns && ns.d < ns.s.hw + (ns.s.path ? 0.5 : 1.8)) continue;
            if (blocked(x, z, 2.5) || have(x, z, 7)) continue;
            trees.push({ x, z, kind: 'leaf', tags: { genus: R() < 0.65 ? 'Tilia' : 'Acer' }, avenue: true }); added++; window.__avenue = (window.__avenue || 0) + 1; break;
          }
        }
      }
    }
    console.log('avenue trees', added);
  }
  // species mix (Stockholm street/park trees); OSM genus/leaf_type tags win when present
  const BROAD = [['t_linden', 26], ['t_maple', 18], ['t_oak', 12], ['t_birch', 18], ['t_maple_autumn', 9], ['t_linden_gold', 8]];
  const pickBroad = (R, t) => {
    const g = (t.genus || t.species || '').toLowerCase();
    if (/tilia/.test(g)) return R() < 0.8 ? 't_linden' : 't_linden_gold'; if (/acer/.test(g)) return R() < 0.7 ? 't_maple' : 't_maple_autumn';
    if (/quercus/.test(g)) return 't_oak'; if (/betula/.test(g)) return 't_birch';
    let r = R() * 91; for (const [n, w] of BROAD) { if ((r -= w) < 0) return n; } return 't_linden';
  };
  // Borggården forecourt: only the two Lombardy poplars (OSM trees) stand there, the gate dressing owns the rest
  if (CORE.inForecourt) {
    for (let i = trees.length - 1; i >= 0; i--) if (CORE.inForecourt(trees[i].x, trees[i].z, 1.5)) trees.splice(i, 1);
    for (const [x, z] of CORE.poplars) trees.push({ x, z, kind: 'leaf', poplar: true });
  }
  const byModel = {}; TREE_PTS.length = 0;
  for (const t of trees) {
    const y = ground(t.x, t.z), R = rng(hash(t.x + ',' + t.z)), s = 0.78 + R() * 0.5, yaw = R() * 6.28;
    if (t.poplar && models.t_poplar) { (byModel.t_poplar ||= []).push({ x: t.x, y: y - 0.05, z: t.z, s: 1.12 + R() * 0.08, sy: 1.18 + R() * 0.08, yaw, tint: new THREE.Color(0.95, 1, 0.95) }); TREE_PTS.push([t.x, t.z]); continue; }
    const name = t.kind === 'spruce' ? (R() < 0.6 ? 't_spruce' : 't_pine') : (t.leaf_type === 'needleleaved' ? 't_spruce' : pickBroad(R, t.tags || {}));
    const v = 0.86 + R() * 0.24, tint = new THREE.Color(v * (0.96 + R() * 0.08), v, v * (0.94 + R() * 0.08));
    TREE_PTS.push([t.x, t.z]); (byModel[name] ||= []).push({ x: t.x, y: y - 0.05, z: t.z, s, sy: s * (0.9 + R() * 0.22), yaw, tint });
  }
  // tree pits: a square of dark mulch in a granite frame under every avenue tree (painted into the ground canvases)
  if (GROUND.canvases) {
    const { m, c, p } = GROUND.canvases; let np = 0;
    for (const t of trees) {
      if (!t.avenue || underClass(t.x, t.z) || regions.some(r => pointInPoly(t.x, t.z, r.pts))) continue;
      const ns = nearestSeg(t.x, t.z), a = ns ? -ns.ang + Math.PI / 2 : 0, h = 0.8;
      for (const [ctx, fillC, frame] of [[m, '#00f', '#000'], [c, '#3f3226', '#9d978d'], [p, 'rgb(0,0,0)', 'rgb(0,0,0)']]) {
        ctx.save(); ctx.translate(t.x, t.z); ctx.rotate(a);
        ctx.fillStyle = frame; ctx.fillRect(-h - 0.14, -h - 0.14, 2 * h + 0.28, 2 * h + 0.28);
        ctx.fillStyle = fillC; ctx.fillRect(-h, -h, 2 * h, 2 * h); ctx.restore();
      }
      np++; if (np % 50 === 1) (window.__pitPts ||= []).push([+t.x.toFixed(1), +t.z.toFixed(1)]);
    }
    console.log('tree pits', np);
  }
  const atlas = models.leafAtlas;
  const treeMat = (m) => m.name === 'Foliage' ? foliageMat(m, atlas) : barkMat(m);
  for (const [name, list] of Object.entries(byModel)) instancedGLB(scene, models[name] || models.spruce, list, { mapMat: treeMat, tint: ['Foliage'] });
  { // fallen leaves: flat cards on the ground under autumn-turning crowns
    const lv = [];
    for (const name of ['t_maple_autumn', 't_linden_gold', 't_birch']) for (const t of byModel[name] || []) {
      const R = rng(hash(t.x + 'lv')), n = name === 't_birch' ? 1 : 4;
      for (let k = 0; k < n; k++) { const a = R() * 6.28, d = Math.sqrt(R()) * 3.8 * t.s, x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d; if (onRoad(x, z, 0.4)) continue; lv.push({ x, y: ground(x, z) + 0.03, z, yaw: R() * 6.28, s: 0.32 + R() * 0.3, color: new THREE.Color().setHSL(0.06 + R() * 0.07, 0.6, 0.3 + R() * 0.12) }); }
    }
    const g = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2); const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.004 + uv.getX(i) * 0.49, 1 - (0.004 + (1 - uv.getY(i)) * 0.49));
    const m = new THREE.MeshStandardMaterial({ map: models.leafAtlas, alphaTest: 0.5, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 });
    instanced(scene, g, m, lv, { cast: false, maxDist: 120, chunk: 50 });
  }
  window.__treeCounts = Object.fromEntries(Object.entries(byModel).map(([k, v]) => [k, v.length]));

  // ---- lush grass clumps (crossed alpha cards from the leaf atlas) + wild-flower tufts across lawns ----
  {
    const tuft = grassTuftGeo(), gm = grassMat(models.leafAtlas);
    const gl = [], fl = [];
    for (const w of regions) {
      if (w.t.natural === 'wood' || w.t.natural === 'scrub') continue; const xs = w.pts.map(p => p[0]), zs = w.pts.map(p => p[1]), R = rng((w.id % 99991) + 7);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs), area = (x1 - x0) * (z1 - z0), want = Math.min(2600, Math.floor(area * 0.16));
      for (let t = 0, placed = 0; t < want * 2 && placed < want; t++) {
        const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0); if (!pointInPoly(x, z, w.pts) || blocked(x, z, 0.5) || onRoad(x, z, 0.9)) continue;
        const v = 0.8 + R() * 0.35; placed++;
        if (R() < 0.022) fl.push({ x, y: ground(x, z) - 0.02, z, s: 0.55 + R() * 0.4, yaw: R() * 6.28 });
        else gl.push({ x, y: ground(x, z) - 0.02, z, s: 0.55 + R() * 0.6, sy: 0.45 + R() * 0.5, yaw: R() * 6.28, color: new THREE.Color(v * (0.92 + R() * 0.14), v, v * 0.9) });
      }
    }
    instanced(scene, tuft, gm, gl, { cast: false, maxDist: 110, chunk: 40 });
    instancedGLB(scene, models.flowers, fl, { cast: false, maxDist: 140, chunk: 50, mapMat: (m) => flowerMat(m, models.leafAtlas) });
    console.log('grass tufts', gl.length, 'flower tufts', fl.length);
  }
  // ---- forest floor: ferns, bushes, fallen logs and stones under the woods (OSM woods + city-map forest)
  {
    const pts = [...forestPts];
    for (const w of regions) if (w.t.natural === 'wood' || w.t.natural === 'scrub') {
      const xs = w.pts.map(p => p[0]), zs = w.pts.map(p => p[1]), R = rng(w.id % 77777 + 11), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      const want = Math.min(900, ((x1 - x0) * (z1 - z0)) / 56);
      for (let t = 0; t < want; t++) { const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0); if (pointInPoly(x, z, w.pts)) pts.push([x, z]); }
    }
    const R = rng(909), ferns = [], bushes = [[], [], []], logs = [];
    // forest undergrowth does not belong on the paved streets between buildings (dead shrubs outside the library)
    const nearHouse = (x, z) => [[0, 0], [7, 0], [-7, 0], [0, 7], [0, -7], [5, 5], [-5, 5], [5, -5], [-5, -5]].some(([dx, dz]) => blocked(x + dx, z + dz, 0));
    for (const [px, pz] of pts) {
      if (nearHouse(px, pz)) continue;
      const nf = 1 + Math.floor(R() * 4);
      for (let k = 0; k < nf; k++) {
        const x = px + (R() - 0.5) * 7, z = pz + (R() - 0.5) * 7; if (blocked(x, z, 0.6) || onRoad(x, z, 1.0)) continue;
        const v = 0.8 + R() * 0.4; ferns.push({ x, y: ground(x, z) - 0.03, z, s: 0.6 + R() * 0.7, yaw: R() * 6.28, color: new THREE.Color(v * (0.85 + R() * 0.2), v, v * 0.8) });
      }
      if (R() < 0.3) { const x = px + (R() - 0.5) * 6, z = pz + (R() - 0.5) * 6; if (!blocked(x, z, 1.2) && !onRoad(x, z, 1.6)) bushes[Math.floor(R() * 3)].push({ x, y: ground(x, z) - 0.05, z, s: 0.7 + R() * 0.7, yaw: R() * 6.28 }); }
      if (R() < 0.045) { const x = px + (R() - 0.5) * 5, z = pz + (R() - 0.5) * 5; if (!blocked(x, z, 3) && !onRoad(x, z, 3)) logs.push({ x, y: ground(x, z) + 0.12, z, s: 0.8 + R() * 0.6, yaw: R() * 6.28 }); }
    }
    const fm = std({ vertexColors: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide }); fm.onBeforeCompile = (sh) => windShader(sh, 0.6); fm.customProgramCacheKey = () => 'fern';
    instanced(scene, fernGeo(), fm, ferns, { cast: false, maxDist: 120, chunk: 40 });
    bushes.forEach((l, i) => l.length && instancedGLB(scene, models['shrub' + i], l, { maxDist: 200, chunk: 50, mapMat: (m) => foliageMat(m, models.leafAtlas), tint: ['Foliage'] }));
    instanced(scene, logGeo(), std({ vertexColors: true, roughness: 0.95, metalness: 0 }), logs, { maxDist: 180, chunk: 60 });
    console.log('forest floor: ferns', ferns.length, 'bushes', bushes.reduce((a, l) => a + l.length, 0), 'logs', logs.length);
  }
  let cullT = 0; hooks.push((dt, t, st) => { wind.value = t; cullT -= dt; if (cullT <= 0) { cullT = 0.25; updateCulling(window.__kth?.camera?.position || { x: st.x, z: st.z }); } });

  buildFurniture(scene, { ways, ways2, nodes, nearestSeg, onRoad, blocked, ground, world, hooks, models, regions });

  // ======================= fences, hedges, walls =======================
  const hedgeList = [];
  const hb = new Bucket(std({ vertexColors: true, roughness: 0.95 })), wb = new Bucket(std({ vertexColors: true, roughness: 0.9 })), fb = new Bucket(fenceMat());
  for (const w of ways2) {
    const b = w.t.barrier; if (!b) continue; if (CORE.skipBarrier.has(w.id)) continue;
    if (b === 'hedge') { hedgeLine(w.pts, ground, hedgeList); continue; }
    const spec = b === 'wall' ? { bucket: wb, h: 1.1, th: 0.3, col: [0.62, 0.6, 0.55] } : b === 'retaining_wall' ? { bucket: wb, h: 1.6, th: 0.4, col: [0.5, 0.48, 0.44] } : { bucket: fb, h: 1.3, th: 0.03, col: [1, 1, 1], fence: true };
    ribbon(spec, w.pts, ground);
  }
  hb.mesh(scene); wb.mesh(scene); fb.mesh(scene);
  // building-base planting: shrubs, low hedges and flower beds along facades that face lawns
  plantBases(world, { nearestSeg, blocked, ground, regions, hedgeList, models, scene });
  instancedGLB(scene, models.hedge, hedgeList, { maxDist: 320, chunk: 50, mapMat: (m) => foliageMat(m, models.leafAtlas), tint: ['Foliage'] });

  // ======================= entrances (doors) =======================
  const doors = [], frames = [];
  const wallsAll = world.walls;
  for (const n of nodes) if (n.t.entrance && n.t.entrance !== 'emergency') {
    const [x, z] = n.p; let best = null, bd = 2.2;
    for (const w of wallsAll) { if (Math.abs(x - w.x0) > 40 && Math.abs(x - w.x1) > 40) continue; const dx = w.x1 - w.x0, dz = w.z1 - w.z0, l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - w.x0) * dx + (z - w.z0) * dz) / l2)), px = w.x0 + dx * t, pz = w.z0 + dz * t, d = Math.hypot(x - px, z - pz); if (d < bd) { bd = d; best = { w, px, pz }; } }
    if (!best) continue;
    const L = Math.hypot(best.w.x1 - best.w.x0, best.w.z1 - best.w.z0); if (L < 3) continue;
    const yaw = Math.atan2(best.w.nx, best.w.nz), y = ground(best.px, best.pz);
    doors.push({ x: best.px + best.w.nx * 0.07, y, z: best.pz + best.w.nz * 0.07, yaw, main: n.t.entrance === 'main' });
  }
  // (door meshes are drawn by buildings.js now; OSM entrances only anchor the signs below)

  // ======================= signage =======================
  const signs = [];
  for (const c of world.colliders) {
    if (!c.name || !c.name.startsWith('KTH')) continue;
    const letter = c.name.replace('KTH:', '').trim(); if (letter.length > 14 || /Biblio/.test(letter)) continue;
    const mine = doors.filter(d => d.main && d.x > c.minx - 3 && d.x < c.maxx + 3 && d.z > c.minz - 3 && d.z < c.maxz + 3 && pointInPoly(d.x - Math.sin(d.yaw) * 1.5, d.z - Math.cos(d.yaw) * 1.5, c.poly));
    for (const d of mine.slice(0, 2)) signs.push({ d, text: letter, big: letter === 'Entré' || /Entré/.test(c.name) });
  }
  for (const s of signs) addSign(scene, s);
  console.log('props: trees', trees.length, 'doors', doors.length, 'signs', signs.length);
}

function fenceMat() {
  const c = document.createElement('canvas'); c.width = 64; c.height = 64; const x = c.getContext('2d'); x.clearRect(0, 0, 64, 64);
  x.fillStyle = '#26292e'; for (let i = 0; i < 8; i++) x.fillRect(i * 8 + 3, 4, 2.4, 56); x.fillRect(0, 8, 64, 3); x.fillRect(0, 50, 64, 3);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map: t, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, metalness: 0.5, vertexColors: true });
}

function ribbon(spec, pts, ground) {
  const { bucket, h, th, col, fence } = spec;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.2) continue;
    const nx = -dz / L, nz = dx / L, ya = ground(a[0], a[1]), yb = ground(b[0], b[1]), hw = th / 2, ex = (c) => c;
    const P = (p, y, s) => [p[0] + nx * hw * s, y, p[1] + nz * hw * s];
    const u1 = fence ? L / 2.4 : L / 2, c1 = col.map(v => v * (0.9 + 0.2 * ((i * 7) % 5) / 5));
    for (const s of [1, -1]) {
      const A0 = P(a, ya - 0.1, s), B0 = P(b, yb - 0.1, s), A1 = P(a, ya + h, s), B1 = P(b, yb + h, s), ex = [nx * s, 0, nz * s];
      bucket.tri(A0, B0, B1, [0, 0], [u1, 0], [u1, 1], c1, fence ? null : ex); bucket.tri(A0, B1, A1, [0, 0], [u1, 1], [0, 1], c1, fence ? null : ex);
    }
    if (!fence) { const A1 = P(a, ya + h, 1), B1 = P(b, yb + h, 1), A2 = P(a, ya + h, -1), B2 = P(b, yb + h, -1); bucket.tri(A1, B1, B2, [0, 0], [1, 0], [1, 1], c1.map(v => v * 1.1), [0, 1, 0]); bucket.tri(A1, B2, A2, [0, 0], [1, 1], [0, 1], c1.map(v => v * 1.1), [0, 1, 0]); }
  }
}

function addSign(scene, { d, text, big }) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const x = c.getContext('2d');
  x.fillStyle = '#0f2b57'; x.fillRect(0, 0, 512, 256); x.strokeStyle = '#ffffff'; x.lineWidth = 6; x.strokeRect(10, 10, 492, 236);
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle';
  if (big) { x.font = '700 110px Inter, Helvetica, Arial, sans-serif'; x.fillText('KTH', 256, 92); x.font = '600 66px Inter, Helvetica, Arial, sans-serif'; x.fillText(text.toUpperCase(), 256, 188); }
  else { x.font = '700 150px Inter, Helvetica, Arial, sans-serif'; x.fillText(text.toUpperCase().slice(0, 3), 256, 135); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  const w = big ? 1.9 : 0.7, h = big ? 0.95 : 0.35;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, metalness: 0.2 }));
  m.position.set(d.x + Math.sin(d.yaw) * 0.04, d.y + (big ? 3.4 : 2.75), d.z + Math.cos(d.yaw) * 0.04); m.rotation.y = d.yaw; m.castShadow = false; scene.add(m);
}

// ======================= street furniture (Blender models) =======================
const nightOf = (st) => lampNight(st.hour) ?? 1 - Math.min(1, Math.max(0, (Math.sin((st.hour - 6) / 12 * Math.PI) * 52 + 3) / 9));   // winter.js schedule in December
const INSIDE = (x, z) => Math.abs(x) < 560 && Math.abs(z) < 460;
// spawn plaza (spawn.js): generic furniture inside this zone is handed to spawn.js (world.spawnRepl), which draws modern
// equivalents at the same spots (LED columns, stainless bollards, oak benches, sorting bins, corten planters, new grates)
const SPAWN_ZONE = (x, z) => Math.hypot(x - 221, z - 52) < 48;
const spawnSplit = (world, key, list) => { const R = (world.spawnRepl ||= {}), keep = []; (R[key] ||= []); for (const it of list) (SPAWN_ZONE(it.x, it.z) ? R[key] : keep).push(it); return keep; };

function buildFurniture(scene, ctx) {
  const { ways, nodes, nearestSeg, blocked, ground, world, hooks, models, regions } = ctx;
  const facePath = (x, z) => { const n = nearestSeg(x, z, true) || nearestSeg(x, z); return n ? Math.atan2(n.px - x, n.pz - z) : 0; };
  const alongPath = (x, z) => { const n = nearestSeg(x, z, true) || nearestSeg(x, z); return n ? n.ang : 0; };
  const signSpots = []; const taken = []; const free = (x, z, r) => !taken.some(t => (t[0] - x) ** 2 + (t[1] - z) ** 2 < (r + t[2]) ** 2);
  const take = (x, z, r) => taken.push([x, z, r]);

  // ---------- lamps: street lamps along roads (arm over the carriageway), lanterns along footpaths ----------
  const street = [], lantern = [];
  for (const n of nodes) if (n.t.highway === 'street_lamp') {
    const ns = nearestSeg(n.p[0], n.p[1]); const y = ground(...n.p);
    if (!ns || ns.s.path) lantern.push({ x: n.p[0], y, z: n.p[1], yaw: 0 }); else street.push({ x: n.p[0], y, z: n.p[1], yaw: Math.atan2(ns.px - n.p[0], ns.pz - n.p[1]) });
    take(n.p[0], n.p[1], 8);
  }
  for (const w of ways) {
    const hwy = w.t.highway; if (!hwy) continue;
    const road = /residential|tertiary|secondary|primary|service|living_street|unclassified/.test(hwy), path = /footway|pedestrian|path|cycleway/.test(hwy);
    if (!road && !path) continue;
    const hw = road ? ({ service: 2.5, residential: 3.5, living_street: 3 }[hwy] || 5.5) + 1.4 : 1.6, gap = road ? 32 : 24;
    let acc = gap * 0.6, side = 1;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], b = w.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      for (let d = 0; d < L; d += 1) {
        if (++acc < gap) continue; acc = 0;
        const x = a[0] + dx * d / L + nx * hw * side, z = a[1] + dz * d / L + nz * hw * side;
        if (!INSIDE(x, z) || blocked(x, z, 0.8) || !free(x, z, gap * 0.45)) continue;
        const ns = nearestSeg(x, z); if (ns && ns.d < ns.s.hw + 0.3) continue;
        take(x, z, gap * 0.45);
        if (road) street.push({ x, y: ground(x, z), z, yaw: Math.atan2(-nx * side, -nz * side) }); else lantern.push({ x, y: ground(x, z), z, yaw: 0 });
        if (road) side = -side;
      }
    }
  }
  const glowMats = [];
  for (const [mdl, list] of [[models.lamp_street, street], [models.lamp_lantern, spawnSplit(world, 'lanterns', lantern)]]) {
    const r = instancedGLB(scene, mdl, list); if (r.materials.LampGlow) { r.materials.LampGlow.emissive.set(0xffd9a0); glowMats.push(r.materials.LampGlow); }
  }
  const lampPts = [...street.map(l => ({ x: l.x + Math.sin(l.yaw) * 1.5, y: l.y + 7.2, z: l.z + Math.cos(l.yaw) * 1.5, r: 30 })), ...lantern.map(l => ({ x: l.x, y: l.y + 3.5, z: l.z, r: 16 }))];
  const pool = Array.from({ length: 10 }, () => { const l = new THREE.PointLight(0xffc88a, 0, 24, 1.6); l.position.set(0, -50, 0); scene.add(l); return l; });
  let acc = 0;
  hooks.push((dt, t, st) => {
    const night = nightOf(st); for (const m of glowMats) m.emissiveIntensity = night * 3.4; acc += dt; if (acc < 0.4) return; acc = 0;
    const near = lampPts.map(l => ({ l, d: (l.x - st.x) ** 2 + (l.z - st.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, pool.length);
    pool.forEach((pl, i) => { const n = near[i]; if (n) { pl.position.set(n.l.x, n.l.y, n.l.z); pl.distance = n.l.r; pl.intensity = night * (n.l.r > 20 ? 60 : 26); } });
  });

  // ---------- benches, bins, bollards ----------
  const pick = (key, val) => nodes.filter(n => n.t[key] && new RegExp(val).test(n.t[key]));
  const benches = pick('amenity', 'bench').map(n => ({ x: n.p[0], y: ground(...n.p), z: n.p[1], yaw: facePath(...n.p) }));
  const bins = pick('amenity', 'waste_basket').map(n => ({ x: n.p[0], y: ground(...n.p), z: n.p[1], yaw: facePath(...n.p) }));
  // extra benches + bins along park paths (pairs: bench with a bin beside it)
  for (const w of ways) if (/footway|path|pedestrian/.test(w.t.highway || '')) {
    let acc2 = 0;
    for (let i = 0; i < w.pts.length - 1; i++) {
      const a = w.pts[i], b = w.pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
      for (let d = 2; d < L - 2; d += 2) {
        acc2 += 2; if (acc2 < 38) continue;
        const side = (hash(a[0] + d) & 1) ? 1 : -1, x = a[0] + dx * d / L + nx * 2.3 * side, z = a[1] + dz * d / L + nz * 2.3 * side;
        if (!INSIDE(x, z) || !regions.some(r => pointInPoly(x, z, r.pts)) || blocked(x, z, 1.5) || !free(x, z, 3)) continue;
        const ns = nearestSeg(x, z); if (!ns || ns.d < ns.s.hw + 0.6) continue;
        acc2 = 0; take(x, z, 3); const yaw = Math.atan2(-nx * side, -nz * side);
        benches.push({ x, y: ground(x, z), z, yaw });
        const bx = x + Math.cos(yaw) * 1.4, bz = z - Math.sin(yaw) * 1.4; if (hash(x + 'bin') % 3 === 0) bins.push({ x: bx, y: ground(bx, bz), z: bz, yaw });
      }
    }
  }
  world.benches = benches.filter(b => [b.x, b.y, b.z, b.yaw].every(Number.isFinite)).map(b => ({ x: b.x, y: b.y, z: b.z, yaw: b.yaw }));
  instancedGLB(scene, models.bench, spawnSplit(world, 'benches', benches), { maxDist: 220 });
  instancedGLB(scene, models.bin, spawnSplit(world, 'bins', bins), { maxDist: 160 });
  instancedGLB(scene, models.bollard, spawnSplit(world, 'bollards', pick('barrier', 'bollard').map(n => ({ x: n.p[0], y: ground(...n.p), z: n.p[1], yaw: hash(n.p[0]) % 6 }))), { maxDist: 200 });

  // ---------- bike racks with parked bikes ----------
  const racks = [], bikes = []; const bcols = [0x1d2a44, 0x8a1c1c, 0x2d5a3d, 0x222222, 0xd8d8d2, 0x20528a, 0xc9a227, 0x6d2f5e, 0x3b8f8a, 0xe46a2b];
  for (const n of pick('amenity', 'bicycle_parking')) {
    const yaw = alongPath(...n.p), y = ground(...n.p), R = rng(hash(n.p[0] + 'b'));
    const nr = 1 + (R() < 0.4 ? 1 : 0);
    for (let r = 0; r < nr; r++) {
      const ox = Math.sin(yaw) * r * 3.6, oz = Math.cos(yaw) * r * 3.6, rx = n.p[0] + ox, rz = n.p[1] + oz;
      if (r && blocked(rx, rz, 1)) continue;
      racks.push({ x: rx, y, z: rz, yaw: yaw - Math.PI / 2 });   // rack runs along the path
      for (let i = -2; i <= 2; i++) if (R() < 0.68) {
        const tx = Math.sin(yaw) * i * 0.7, tz = Math.cos(yaw) * i * 0.7;
        bikes.push({ x: rx + tx, y: y + 0.01, z: rz + tz, yaw: yaw - Math.PI / 2 + (R() < 0.5 ? 0 : Math.PI) + (R() - 0.5) * 0.12, roll: (R() - 0.5) * 0.06, color: bcols[Math.floor(R() * bcols.length)] });
      }
    }
  }
  instancedGLB(scene, models.rack, racks, { maxDist: 160 });
  instancedGLB(scene, models.bike, bikes, { maxDist: 140 });
  window.__bikes = bikes;

  // ---------- signposts at path junctions on campus ----------
  const deg = new Map(); for (const w of ways) if (/footway|pedestrian|path/.test(w.t.highway || '')) for (const p of w.pts) { const k = Math.round(p[0]) + ',' + Math.round(p[1]); deg.set(k, (deg.get(k) || 0) + 1); }
  const signs = [];
  for (const [k, c] of deg) {
    if (c < 2) continue; const [x0, z0] = k.split(',').map(Number); if (Math.hypot(x0 - 250, z0 - 0) > 300 || signSpots.some(p => Math.hypot(p[0] - x0, p[1] - z0) < 40)) continue;
    const x = x0 + 2.2, z = z0 + 2.2; if (blocked(x, z, 0.5)) continue; const ns = nearestSeg(x, z); if (ns && ns.d < ns.s.hw + 0.4) continue;
    signSpots.push([x0, z0]); take(x, z, 1.5); signs.push({ x, y: ground(x, z), z, yaw: alongPath(x, z) + Math.PI / 2 });
  }
  instancedGLB(scene, models.signpost, signs, { maxDist: 250 });

  // ---------- pedestrian plazas: planters along the edges, street trees in the interior ----------
  {
    const planters = [], ptrees = [];
    for (const w of ways) {
      if (w.t.highway !== 'pedestrian' || w.t.area !== 'yes' || w.pts.length < 4) continue;
      const poly = w.pts, R = rng(w.id % 9973 + 11);
      let acc3 = 5;
      for (let i = 0; i < poly.length - 1; i++) {
        const a = poly[i], b = poly[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
        for (let d = 0; d < L; d += 1) {
          if (++acc3 < 11) continue; acc3 = 0;
          for (const sgn of [1, -1]) {
            const x = a[0] + dx * d / L - dz / L * 2.4 * sgn, z = a[1] + dz * d / L + dx / L * 2.4 * sgn;
            if (!pointInPoly(x, z, poly) || blocked(x, z, 1.2) || !free(x, z, 2.5)) continue;
            const ns = nearestSeg(x, z); if (ns && !ns.s.path && ns.d < ns.s.hw + 1.5) continue;
            take(x, z, 2.5); planters.push({ x, y: ground(x, z), z, yaw: R() * 6.28, s: 0.9 + R() * 0.25 }); break;
          }
        }
      }
      const xs = poly.map(p => p[0]), zs = poly.map(p => p[1]);
      for (let x = Math.min(...xs) + 9; x < Math.max(...xs) - 6; x += 17) for (let z = Math.min(...zs) + 9; z < Math.max(...zs) - 6; z += 17) {
        const jx = x + (R() - 0.5) * 4, jz = z + (R() - 0.5) * 4;
        if (!pointInPoly(jx, jz, poly) || blocked(jx, jz, 4) || !free(jx, jz, 5) || Math.hypot(jx - 221, jz - 56) < 8) continue;
        take(jx, jz, 5); ptrees.push({ x: jx, y: ground(jx, jz) - 0.05, z: jz, yaw: R() * 6.28, s: 0.75 + R() * 0.2, tint: new THREE.Color(1, 1, 1) });
      }
    }
    // open paved space in the campus core (not lawn, not road, well clear of buildings): trees in grates + planters
    const R2 = rng(77);
    for (let x = -60; x < 520; x += 16) for (let z = -260; z < 260; z += 16) {
      const jx = x + (R2() - 0.5) * 6, jz = z + (R2() - 0.5) * 6;
      if (Math.hypot(jx - 250, jz) > 330 || Math.hypot(jx - 221, jz - 56) < 9) continue;
      if (regions.some(r => pointInPoly(jx, jz, r.pts)) || blocked(jx, jz, 6.5) || !free(jx, jz, 2.5) || nearTree(jx, jz, 9)) continue;
      const ns = nearestSeg(jx, jz); if (!ns || (ns.s.path ? ns.d < ns.s.hw + 1.6 : ns.d < ns.s.hw + 3.5)) continue;
      take(jx, jz, 2.5); TREE_PTS.push([jx, jz]);
      if (R2() < 0.65) ptrees.push({ x: jx, y: ground(jx, jz) - 0.05, z: jz, yaw: R2() * 6.28, s: 0.7 + R2() * 0.25, tint: new THREE.Color(1, 1, 1), grate: true });
      else planters.push({ x: jx, y: ground(jx, jz), z: jz, yaw: R2() * 6.28, s: 0.9 + R2() * 0.3 });
    }
    const pm = (m) => m.name === 'Foliage' ? foliageMat(m, models.leafAtlas) : m.name === 'Flowers' ? flowerMat(m, models.leafAtlas) : m;
    instancedGLB(scene, models.planter, spawnSplit(world, 'planters', planters), { mapMat: pm, maxDist: 260 });
    { // square cast-iron tree grates under plaza trees
      const g = new THREE.BoxGeometry(2.2, 0.06, 2.2); const gm = std({ color: 0x23272b, roughness: 0.6, metalness: 0.6 });
      instanced(scene, g, gm, spawnSplit(world, 'grates', ptrees.map(t => ({ x: t.x, y: t.y + 0.06, z: t.z, yaw: t.yaw }))), { cast: false, maxDist: 200 });
    }
    instancedGLB(scene, models.t_linden, ptrees, { mapMat: (m) => m.name === 'Foliage' ? foliageMat(m, models.leafAtlas) : barkMat(m), tint: ['Foliage'] });
    console.log('plazas: planters', planters.length, 'trees', ptrees.length); window.__plaza = { planters, ptrees, why: (x, z) => ({ region: regions.some(r => pointInPoly(x, z, r.pts)), blocked: blocked(x, z, 6.5), free: free(x, z, 7), seg: nearestSeg(x, z) }) };
  }

  // ---------- scattered rocks in parks ----------
  const rocks = [];
  for (const w of regions) {
    const R = rng(w.id % 7919 + 3), xs = w.pts.map(p => p[0]), zs = w.pts.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
    const want = Math.min(12, Math.floor((x1 - x0) * (z1 - z0) / 900));
    for (let t = 0; t < want * 4 && rocks.length < 400; t++) { const x = x0 + R() * (x1 - x0), z = z0 + R() * (z1 - z0); if (!pointInPoly(x, z, w.pts) || blocked(x, z, 1)) continue; const ns = nearestSeg(x, z); if (ns && ns.d < ns.s.hw + 1) continue; rocks.push({ x, y: ground(x, z) - 0.05, z, yaw: R() * 6.28, s: 0.35 + R() * 0.6 }); if (R() < 0.3) break; }
  }
  instancedGLB(scene, models.rocks, rocks, { maxDist: 160, cast: false });
  console.log('furniture: street lamps', street.length, 'lanterns', lantern.length, 'benches', benches.length, 'bins', bins.length, 'bikes', bikes.length, 'racks', racks.length, 'signs', signs.length, 'rocks', rocks.length);
}

// ---------- vegetation helpers ----------
function grassTuftGeo() {
  // three crossed cards using the atlas grass cell (u .75-.9375, v .75-1 in Blender UV -> glTF/three flipY=false: v' = 1-v)
  const parts = [], u0 = 0.753, u1 = 0.934, v0 = 1 - 0.754, v1 = 1 - 0.996;
  for (let k = 0; k < 3; k++) {
    const a = k / 3 * Math.PI + 0.3, c = Math.cos(a) * 0.32, s = Math.sin(a) * 0.32, h = 0.5;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-c, 0, -s, c, 0, s, c, h, s, -c, h, -s], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([u0, v0, u1, v0, u1, v1, u0, v1], 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0.2, 1, 0, -0.2, 1, 0], 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute([0.16, 0.34, 0.1, 0.16, 0.34, 0.1, 0.5, 0.78, 0.26, 0.5, 0.78, 0.26], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]); parts.push(g);
  }
  return mergeGeometries(parts);
}
function grassMat(atlas) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, map: atlas, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 1 });
  m.onBeforeCompile = (sh) => { windShader(sh, 0.0); sh.vertexShader = sh.vertexShader.replace('float hh = max(position.y - 2.0, 0.0) * 0.00;', 'float hh = position.y * 1.6;'); sh.fragmentShader = sh.fragmentShader.replace('normal *= faceDirection;', ''); };
  m.customProgramCacheKey = () => 'grasscards'; return m;
}
function flowerMat(m, atlas) {
  const n = new THREE.MeshStandardMaterial({ map: atlas, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide, roughness: 0.9 }); n.name = m.name;
  n.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('normal *= faceDirection;', ''); }; n.customProgramCacheKey = () => 'flowercards'; return n;
}
function hedgeLine(pts, ground, out) {
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i], b = pts[i + 1], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz); if (L < 0.3) continue;
    const n = Math.max(1, Math.round(L / 1.0)), step = L / n, yaw = Math.atan2(dx, dz) - Math.PI / 2;   // module length runs along local X
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, x = a[0] + dx * t, z = a[1] + dz * t, hh = hash(x.toFixed(1) + z.toFixed(1));
      out.push({ x, y: ground(x, z) - 0.05, z, yaw, sx: step * 1.08, sy: 0.92 + (hh % 13) / 60, sz: 1, tint: new THREE.Color(0.85 + (hh % 7) / 40, 0.9 + (hh % 11) / 100, 0.85 + (hh % 5) / 40) });
    }
  }
}
function plantBases(world, { nearestSeg, blocked, ground, regions, hedgeList, models, scene }) {
  const shrubs = [[], [], []], beds = [];
  const inLawn = (x, z) => regions.some(r => r.t.natural !== 'wood' && pointInPoly(x, z, r.pts));
  for (const w of world.walls) {
    const L = Math.hypot(w.x1 - w.x0, w.z1 - w.z0); if (L < 4) continue;
    const mx = (w.x0 + w.x1) / 2, mz = (w.z0 + w.z1) / 2; if (!INSIDE(mx, mz)) continue;
    const hh = hash(w.id + ':' + Math.round(mx)), mode = hh % 5;   // 0,1 shrubs; 2 hedge; 3 flower bed; 4 bare
    if (mode === 4) continue;
    const dx = (w.x1 - w.x0) / L, dz = (w.z1 - w.z0) / L, R = rng(hh);
    for (let d = 1.2; d < L - 1.2; d += (mode === 2 ? 1.0 : 1.7 + R() * 1.6)) {
      const off = mode === 2 ? 0.75 : 1.0 + R() * 0.4, x = w.x0 + dx * d + w.nx * off, z = w.z0 + dz * d + w.nz * off;
      const ns = nearestSeg(x, z); if (ns && ns.d < ns.s.hw + (ns.s.path ? 0.5 : 1.5)) continue;
      if (blocked(x, z, 0.25)) continue;
      if (!inLawn(x, z) && !(ns && ns.d > ns.s.hw + 4)) continue;   // only on green or clearly off the paving
      const y = ground(x, z) - 0.05;
      if (mode === 2) hedgeList.push({ x, y, z, yaw: Math.atan2(dx, dz) - Math.PI / 2, sx: 1.05, sy: 0.75, sz: 0.85, tint: new THREE.Color(0.95, 1, 0.95) });
      else if (mode === 3) { if (R() < 0.7) beds.push({ x, y, z, yaw: R() * 6.28, s: 0.9 + R() * 0.5 }); else shrubs[1].push({ x, y, z, yaw: R() * 6.28, s: 0.7 + R() * 0.3 }); }
      else shrubs[Math.floor(R() * 3)].push({ x, y, z, yaw: R() * 6.28, s: 0.7 + R() * 0.6, tint: new THREE.Color(0.82 + R() * 0.3, 0.9 + R() * 0.2, 0.8 + R() * 0.2) });
    }
  }
  shrubs.forEach((l, i) => instancedGLB(scene, models['shrub' + i], l, { maxDist: 260, chunk: 50, mapMat: (m) => foliageMat(m, models.leafAtlas), tint: ['Foliage'] }));
  instancedGLB(scene, models.flowers, beds, { cast: false, maxDist: 160, chunk: 50, mapMat: (m) => flowerMat(m, models.leafAtlas) });
  console.log('base planting: shrubs', shrubs.map(l => l.length), 'flower beds', beds.length);
}

// a fern: 7 arched fronds, each a tapering strip with saw-tooth leaflets, darker at the base
function fernGeo() {
  const pos = [], col = [], R = rng(31);
  for (let f = 0; f < 7; f++) {
    const a = f / 7 * Math.PI * 2 + R() * 0.4, L = 0.55 + R() * 0.25, lift = 0.55 + R() * 0.2, N = 7;
    const ca = Math.cos(a), sa = Math.sin(a);
    const P = (t, side) => { const r = t * L, y = Math.sin(t * Math.PI * 0.85) * lift * L * 0.9 - t * t * 0.12, w = (1 - t) * 0.09 * side; return [ca * r - sa * w, y, sa * r + ca * w]; };
    for (let i = 0; i < N; i++) {
      const t0 = i / N, t1 = (i + 1) / N, tm = (t0 + t1) / 2;
      for (const sd of [1, -1]) {
        const a0 = P(t0, 0), a1 = P(t1, 0), tip = P(tm, sd * 2.6);
        pos.push(...a0, ...tip, ...a1);
        const g0 = 0.55 + 0.45 * t0, g1 = 0.55 + 0.45 * t1;
        col.push(0.2 * g0, 0.42 * g0, 0.12 * g0, 0.3, 0.58, 0.18, 0.2 * g1, 0.42 * g1, 0.12 * g1);
      }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals();
  // normals up-ish so the fronds light softly from the sky
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) { n.setXYZ(i, n.getX(i) * 0.3, 1, n.getZ(i) * 0.3); } n.needsUpdate = true; g.normalizeNormals?.();
  return g;
}
// a fallen log: bark cylinder with pale cut ends and a stub branch
function logGeo() {
  const body = paint(new THREE.CylinderGeometry(0.2, 0.24, 3.2, 9, 1, true).rotateZ(Math.PI / 2), 0x5a4634);
  const e1 = paint(new THREE.CircleGeometry(0.2, 9).rotateY(Math.PI / 2).translate(1.6, 0, 0), 0xb89a72);
  const e2 = paint(new THREE.CircleGeometry(0.24, 9).rotateY(-Math.PI / 2).translate(-1.6, 0, 0), 0xa88a62);
  const st = paint(new THREE.CylinderGeometry(0.04, 0.07, 0.6, 5).rotateZ(-0.9).translate(0.4, 0.3, 0.05), 0x4d3c2c);
  const moss = paint(new THREE.CylinderGeometry(0.205, 0.23, 1.4, 9, 1, true, -0.6, 1.9).rotateZ(Math.PI / 2).translate(-0.4, 0.012, 0), 0x55702e);
  return mergeGeometries([body, e1, e2, st, moss].map(g => { g.deleteAttribute('uv'); return g.index ? g.toNonIndexed() : g; }));
}
